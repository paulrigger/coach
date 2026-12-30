import { useEffect, useMemo, useRef, useState } from 'react';
import type { Bootstrap, Exercise, Workout } from '../../../src/shared/types.ts';
import { emomSteps, flatSteps, guidedSteps, roundSteps, targetText, timedSteps, type Step } from '../../../src/shared/format.ts';
import { addEntry, discardRec, finishRec, flushSync, lastEntriesFor, saveRec, type SessionRecord, type Progress } from '../lib/sessions.ts';
import { sessions as store } from '../lib/idb.ts';
import { audioPrefs, beep, keepAwake, prefetchClips, setTrainingAudio, speak, unlockAudio } from '../lib/device.ts';
import { cuesFor, currentPhase, dueCues, prefetchTexts, START_ANNOUNCE } from '../../../src/shared/voice.ts';
import { clock, CAT_LABEL, FORMAT_LABEL, INTENSITY_LABEL } from '../lib/util.ts';
import { CueSheet } from './CueSheet.tsx';
import { FinishPanel } from './FinishPanel.tsx';
import { WorkoutEditor } from './WorkoutEditor.tsx';
import { applyEdit, isEditable, type WorkoutEdit } from '../../../src/shared/edit.ts';
import { api } from '../lib/api.ts';
import { listenForNext, recognitionCtor, voiceInputPref, type ListenState } from '../lib/listen.ts';

interface Props {
  uuid: string;
  boot: Bootstrap;
  onExit: () => void;
  /** Nach „Training beenden“: zu Heute (Erledigt-Ansicht). */
  onFinished?: () => void;
  onExercisesChanged: () => void;
}

const nameMap = (boot: Bootstrap) => new Map(boot.exercises.map((e) => [e.id, e.name]));

function stepsFor(w: Workout, names: Map<number, string>): Step[] {
  if (w.format === 'guided') return guidedSteps(w, names);
  if (w.format === 'emom') return emomSteps(w, names);
  if (w.format === 'flow' || w.format === 'circuit') return roundSteps(w, names);
  return flatSteps(w, names);
}

/** Zeitgesteuerte Vorgänge (Pausenende, Schrittende): rein aus Zeitstempeln, damit sie nach Standby stimmen. */
export function automate(r: SessionRecord, t: number): number {
  const p = r.progress;
  let beeps = 0;
  if (p.restEndMs !== null && t >= p.restEndMs && (r.workout_snapshot.format === 'flow' || r.workout_snapshot.format === 'circuit')) {
    addEntry(r, { item_position: null, round_or_set: p.round, kind: 'rest', reps: null, weight_kg: null, duration_s: (p.restEndMs - (p.restStartMs ?? p.restEndMs)) / 1000, at: p.restEndMs });
    p.restStartMs = null;
    p.restEndMs = null;
    p.stepStartMs = t;
    beeps++;
  }
  if (p.setRestEndMs !== null && t >= p.setRestEndMs) {
    p.setRestEndMs = null;
    beeps++;
  }
  if (r.workout_snapshot.format === 'guided' || r.workout_snapshot.format === 'emom') {
    const steps = timedSteps(r.workout_snapshot, new Map());
    while (p.index < steps.length && p.runningSince !== null) {
      const s = steps[p.index];
      if (s.durationS === null) break;
      const endAt = p.runningSince + (s.durationS - p.elapsedS) * 1000;
      if (t < endAt) break;
      // EMOM: Intervall vorbei = Übung gemacht (Vorgabe-Wdh.); Runde als round_or_set
      addEntry(r, { item_position: s.position, round_or_set: s.emom ? s.round : s.set, kind: s.rest ? 'rest' : 'step', reps: s.emom ? s.reps : null, weight_kg: null, duration_s: s.durationS, at: endAt });
      p.index++;
      p.elapsedS = 0;
      p.runningSince = endAt;
      beeps++;
    }
  }
  return beeps;
}

export function Runner({ uuid, boot, onExit, onFinished, onExercisesChanged }: Props) {
  const [rec, setRec] = useState<SessionRecord | null>(null);
  const recRef = useRef<SessionRecord | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [cueEx, setCueEx] = useState<Exercise | { name: string; cues: string[]; common_mistakes: string[]; video_url: string | null } | null>(null);
  const [kbOpen, setKbOpen] = useState(false);
  const [muted, setMuted] = useState(audioPrefs.muted);
  const toggleMute = () => { audioPrefs.set('mute', !muted); setMuted(!muted); };
  const [finishOpen, setFinishOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [watchHintOff, setWatchHintOff] = useState(false);
  // Spracheingabe: „weiter“ / „nächste Übung“ / „geschafft“ statt Tippen (src/web/lib/listen.ts)
  const [voiceOn, setVoiceOn] = useState(() => voiceInputPref.on && !!recognitionCtor());
  const [listenState, setListenState] = useState<ListenState>('off');
  const [heard, setHeard] = useState<{ text: string; ok: boolean } | null>(null);
  const voiceAction = useRef<() => boolean>(() => false);
  const toggleVoice = () => { const on = !voiceOn; voiceInputPref.set(on); setVoiceOn(on); if (on) unlockAudio(); };
  const [lastEntries, setLastEntries] = useState<Awaited<ReturnType<typeof lastEntriesFor>>>([]);
  const names = useMemo(() => nameMap(boot), [boot]);

  useEffect(() => {
    let alive = true;
    store.get(uuid).then((r) => {
      if (!alive || !r) return;
      recRef.current = r;
      setRec(r);
      void lastEntriesFor(r.workout_id).then((e) => alive && setLastEntries(e));
    });
    return () => { alive = false; };
  }, [uuid]);

  useEffect(() => keepAwake(), []);
  // Training: Ansagen auch bei stummem Handy (Audio-Session 'playback'); danach zurück auf 'transient'.
  useEffect(() => { setTrainingAudio(true); return () => setTrainingAudio(false); }, []);

  // Nach Neuladen/Fortsetzen ist Audio gesperrt: der erste Tipp im Training entsperrt Ton und Sprache wieder.
  useEffect(() => {
    const once = () => unlockAudio();
    window.addEventListener('pointerdown', once, { once: true });
    return () => window.removeEventListener('pointerdown', once);
  }, []);

  // Beim Start kurz fragen, ob die Uhr mitläuft: ohne Garmin-Aufzeichnung zählt die Belastung dort nicht.
  useEffect(() => {
    if (!rec || rec.entries.length > 0 || Date.now() - Date.parse(rec.started_at) > 60_000) return;
    const key = `coach.watchAsk.${rec.uuid}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
    speak(START_ANNOUNCE);
  }, [rec?.uuid]);

  // Spracheingabe: läuft, solange sie an ist und weder Abschluss noch Anpassen offen ist.
  const listening = voiceOn && !!rec && rec.finished_at === null && !finishOpen && !editOpen;
  useEffect(() => {
    if (!listening) return;
    let flash: ReturnType<typeof setTimeout> | undefined;
    const stop = listenForNext((text) => {
      const ok = voiceAction.current();
      if (ok) beep(1, 'tick');
      setHeard({ text, ok });
      clearTimeout(flash);
      flash = setTimeout(() => setHeard(null), 1800);
    }, setListenState);
    return () => { clearTimeout(flash); stop(); };
  }, [listening]);

  // Ansagen vorab laden (Audio statt Systemstimme), damit sie zum Zeitpunkt sofort kommen.
  useEffect(() => {
    if (!rec || rec.finished_at !== null) return;
    const wo = rec.workout_snapshot;
    prefetchClips(prefetchTexts(wo.format, wo.rounds ?? 1, stepsFor(wo, names), wo.rest_between_rounds_s ?? 0));
  }, [rec?.uuid, names]);

  // Sprachansagen: laufende Zeitphase bestimmen, fällige Ansagen genau einmal sprechen (src/shared/voice.ts).
  const fired = useRef(new Set<string>());
  useEffect(() => {
    const r = recRef.current;
    if (!r || r.finished_at !== null) return;
    const wo = r.workout_snapshot;
    const ph = currentPhase(wo.format, wo.rounds ?? 1, r.progress, stepsFor(wo, names), r.entries.length);
    if (!ph) return;
    for (const c of dueCues(cuesFor(ph), fired.current, now)) {
      fired.current.add(c.id);
      if (c.kind === 'beep') beep(1, 'tick');
      else speak(c.text, c.kind === 'ten');
    }
  }, [now, rec, names]);

  const commit = (fn: (r: SessionRecord) => void) => {
    const cur = recRef.current;
    if (!cur) return;
    const next = structuredClone(cur);
    fn(next);
    recRef.current = next;
    setRec(next);
    void saveRec(next);
  };

  // Ticker: Anzeige aktualisieren und zeitgesteuerte Übergänge auslösen.
  const active = !!rec && rec.finished_at === null;
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      const cur = recRef.current;
      if (!cur) return;
      const next = structuredClone(cur);
      if (automate(next, t) > 0) {
        recRef.current = next;
        setRec(next);
        void saveRec(next);
        beep(2);
      }
    }, 250);
    return () => clearInterval(id);
  }, [active]);

  if (!rec) return <div className="screen pad"><p className="mono dim">LADE TRAINING …</p></div>;

  const w = rec.workout_snapshot;
  const p = rec.progress;
  const steps = stepsFor(w, names);
  const elapsed = (now - Date.parse(rec.started_at)) / 1000;
  const kbWeights = boot.equipment.find((e) => e.name === 'Kettlebells')?.weights_kg ?? [];
  const cueFor = (position: number) => {
    const item = w.items.find((i) => i.position === position);
    if (!item) return null;
    if (item.exercise_id !== null) return boot.exercises.find((e) => e.id === item.exercise_id) ?? null;
    return { name: item.label ?? 'Übung', cues: [], common_mistakes: [], video_url: null };
  };
  const openCue = (position: number) => {
    const ex = cueFor(position);
    if (ex) setCueEx(ex);
  };

  const actions = {
    flowRoundDone: () => commit((r) => {
      const pr = r.progress;
      const R = r.workout_snapshot.rounds ?? 1;
      const t = Date.now();
      addEntry(r, { item_position: null, round_or_set: pr.round, kind: 'round', reps: null, weight_kg: pr.kbWeight, duration_s: (t - pr.stepStartMs) / 1000, at: t });
      if (pr.round < R) {
        pr.round += 1;
        const rest = r.workout_snapshot.rest_between_rounds_s ?? 0;
        if (rest > 0) {
          pr.restStartMs = t;
          pr.restEndMs = t + rest * 1000;
        } else {
          pr.stepStartMs = t;
        }
      }
    }),
    restSkip: () => commit((r) => {
      const pr = r.progress;
      const t = Date.now();
      if (pr.restEndMs !== null) {
        addEntry(r, { item_position: null, round_or_set: pr.round, kind: 'rest', reps: null, weight_kg: null, duration_s: (t - (pr.restStartMs ?? t)) / 1000, at: t });
      }
      pr.restStartMs = null;
      pr.restEndMs = null;
      pr.stepStartMs = t;
    }),
    restAdjust: (d: number) => commit((r) => {
      if (r.progress.restEndMs !== null) r.progress.restEndMs = Math.max(Date.now() + 3000, r.progress.restEndMs + d * 1000);
    }),
    stationDone: () => commit((r) => {
      const pr = r.progress;
      const list = roundSteps(r.workout_snapshot, names);
      const s = list[pr.index];
      if (!s) return;
      const t = Date.now();
      addEntry(r, { item_position: s.position, round_or_set: s.round, kind: 'station', reps: s.reps, weight_kg: pr.kbWeight, duration_s: (t - pr.stepStartMs) / 1000, at: t });
      pr.index += 1;
      pr.stepStartMs = t;
      const n = r.workout_snapshot.items.length;
      const rest = r.workout_snapshot.rest_between_rounds_s ?? 0;
      if (pr.index < list.length) pr.round = list[pr.index].round;
      if (pr.index % n === 0 && pr.index < list.length && rest > 0) {
        pr.restStartMs = t;
        pr.restEndMs = t + rest * 1000;
      }
    }),
    stationUndo: () => commit((r) => {
      const pr = r.progress;
      if (pr.restEndMs !== null) {
        pr.restStartMs = null;
        pr.restEndMs = null;
        return;
      }
      const last = r.entries[r.entries.length - 1];
      if (!last || last.kind !== 'station') return;
      r.entries.pop();
      pr.index = Math.max(0, pr.index - 1);
      const list = roundSteps(r.workout_snapshot, names);
      pr.round = list[pr.index]?.round ?? pr.round;
      const prev = r.entries[r.entries.length - 1];
      pr.stepStartMs = prev ? Date.parse(prev.completed_at) : Date.parse(r.started_at);
    }),
    guidedDone: () => commit((r) => {
      const pr = r.progress;
      const s = steps[pr.index];
      if (!s) return;
      const t = Date.now();
      addEntry(r, { item_position: s.position, round_or_set: s.emom ? s.round : s.set, kind: s.rest ? 'rest' : 'step', reps: s.reps, weight_kg: null, duration_s: null, at: t });
      pr.index += 1;
      pr.elapsedS = 0;
      if (pr.runningSince !== null) pr.runningSince = t;
    }),
    guidedSkip: () => commit((r) => {
      const pr = r.progress;
      pr.index += 1;
      pr.elapsedS = 0;
      if (pr.runningSince !== null) pr.runningSince = Date.now();
    }),
    guidedBack: () => commit((r) => {
      const pr = r.progress;
      if (pr.index === 0) return;
      const last = r.entries[r.entries.length - 1];
      if (last && (last.kind === 'step' || last.kind === 'rest')) r.entries.pop();
      pr.index -= 1;
      pr.elapsedS = 0;
      if (pr.runningSince !== null) pr.runningSince = Date.now();
    }),
    guidedPause: () => commit((r) => {
      const pr = r.progress;
      const t = Date.now();
      if (pr.runningSince !== null) {
        pr.elapsedS += (t - pr.runningSince) / 1000;
        pr.runningSince = null;
      } else {
        pr.runningSince = t;
      }
    }),
    setToggle: (position: number, set: number, reps: number | null, weight: number | null, restS: number | null) => commit((r) => {
      const i = r.entries.findIndex((e) => e.kind === 'set' && e.item_position === position && e.round_or_set === set);
      if (i >= 0) {
        r.entries.splice(i, 1);
        return;
      }
      const t = Date.now();
      addEntry(r, { item_position: position, round_or_set: set, kind: 'set', reps, weight_kg: weight, duration_s: null, at: t });
      if (restS) r.progress.setRestEndMs = t + restS * 1000;
    }),
    setKb: (wgt: number) => commit((r) => { r.progress.kbWeight = wgt; }),
    setRestAdjust: (d: number) => commit((r) => {
      if (r.progress.setRestEndMs !== null) r.progress.setRestEndMs = Math.max(Date.now() + 3000, r.progress.setRestEndMs + d * 1000);
    }),
    /** Anpassen im Training: gilt sofort für diese Einheit; Fortschritt bleibt gültig (Runde/Schritt begrenzt, laufende Pause angepasst). */
    applyEdit: async (e: WorkoutEdit, alsoWorkout: boolean): Promise<string | null> => {
      let warn: string | null = null;
      if (alsoWorkout) {
        try { await api.saveWorkoutContent(w.id, e); onExercisesChanged(); } catch (err) {
          warn = `Für diese Einheit übernommen. Im Workout nicht gespeichert: ${err instanceof Error ? err.message : 'keine Verbindung'}`;
        }
      }
      commit((r) => {
        const old = r.workout_snapshot;
        r.workout_snapshot = { ...applyEdit(old, e), name: old.name };
        const pr = r.progress;
        const R = r.workout_snapshot.rounds ?? 1;
        if (pr.round > R) pr.round = R;
        const list = stepsFor(r.workout_snapshot, names);
        if (pr.index > list.length) pr.index = list.length;
        // Laufende Rundenpause auf die neue Länge setzen (mindestens 3 s Rest)
        if (pr.restEndMs !== null && pr.restStartMs !== null && old.rest_between_rounds_s !== r.workout_snapshot.rest_between_rounds_s) {
          pr.restEndMs = Math.max(Date.now() + 3000, pr.restStartMs + (r.workout_snapshot.rest_between_rounds_s ?? 0) * 1000);
        }
      });
      if (!warn) setEditOpen(false);
      return warn;
    },
    finish: async (fin: { rpe: number | null; rating: 'up' | 'down' | null; stars: number | null; note: string | null }) => {
      const cur = recRef.current;
      if (!cur) return;
      await finishRec(cur, fin);
      // Erst übertragen, dann zurück: Heute zeigt so gleich „erledigt“ und neue Vorschläge (offline: gleich zurück).
      await Promise.race([flushSync(), new Promise((r) => setTimeout(r, 4000))]);
      (onFinished ?? onExit)();
    },
    discard: async () => {
      if (!window.confirm('Training verwerfen? Die Einträge dieses Trainings gehen verloren.')) return;
      await discardRec(uuid);
      onExit();
    },
  };

  /** „Weiter“ per Sprache: dasselbe wie der Fertig-Knopf des aktuellen Schritts; in einer Pause überspringen.
   *  Nicht bei Schritten auf Zeit (laufen von selbst) und nicht im Kraftformat (Sätze mit Gewicht/Wdh abhaken). */
  voiceAction.current = () => {
    const r = recRef.current;
    if (!r || r.finished_at !== null) return false;
    const wo = r.workout_snapshot;
    const pr = r.progress;
    if (wo.format === 'flow') {
      if (pr.restEndMs !== null) { actions.restSkip(); return true; }
      if (r.entries.filter((e) => e.kind === 'round').length >= (wo.rounds ?? 1)) return false;
      actions.flowRoundDone();
      return true;
    }
    if (wo.format === 'circuit') {
      if (pr.restEndMs !== null) { actions.restSkip(); return true; }
      if (pr.index >= roundSteps(wo, names).length) return false;
      actions.stationDone();
      return true;
    }
    if (wo.format === 'guided') {
      const st = stepsFor(wo, names)[pr.index];
      if (!st || (st.durationS !== null && !st.rest)) return false;
      actions.guidedDone();
      return true;
    }
    return false;
  };

  const done =
    w.format === 'flow' ? rec.entries.filter((e) => e.kind === 'round').length >= (w.rounds ?? 1)
    : w.format === 'strength' ? false
    : p.index >= steps.length;

  return (
    <div className="screen runner">
      <header className="run-head">
        <button className="link mono" onClick={onExit} aria-label="Zurück">← ZURÜCK</button>
        <span className="run-head-right">
          <span className="mono dim">{clock(elapsed)}</span>
          {recognitionCtor() && (
            <button className={`mute-btn mic-btn ${voiceOn ? 'on' : ''} ${listenState === 'listening' && voiceOn ? 'live' : ''}`} onClick={toggleVoice}
              aria-pressed={voiceOn} aria-label={voiceOn ? 'Spracheingabe aus' : 'Spracheingabe an'} title="Spracheingabe „weiter“">
              <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="square">
                <rect x="9" y="3" width="6" height="11" />
                <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" />
                {!voiceOn && <path d="M4 4l16 16" />}
              </svg>
            </button>
          )}
          {isEditable(w) && <button className="link mono small adjust-btn" onClick={() => setEditOpen(true)}>ANPASSEN</button>}
          <button className={`mute-btn ${muted ? 'on' : ''}`} onClick={toggleMute} aria-pressed={muted}
            aria-label={muted ? 'Ton an' : 'Stumm'} title={muted ? 'Ton an' : 'Stumm'}>
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="square">
              <path d="M4 9h4l5-4v14l-5-4H4z" />
              {muted ? <path d="M16 9l5 6M21 9l-5 6" /> : <><path d="M16 9a4 4 0 0 1 0 6" /><path d="M18.5 6.5a7.5 7.5 0 0 1 0 11" /></>}
            </svg>
          </button>
        </span>
      </header>
      <div className="run-title">
        <div className="mono label">
          {[...new Set([FORMAT_LABEL[w.format], CAT_LABEL[w.category]])].join(' · ')} · {INTENSITY_LABEL[w.intensity]}
        </div>
        <h1 className="display title">{w.name}</h1>
      </div>

      {!watchHintOff && rec.entries.length === 0 && elapsed < 180 && (
        <div className="watch-hint mono small" role="status">
          <span><b>UHR GESTARTET?</b> Ohne Garmin-Aufzeichnung zählt die Belastung dort nicht. Coach zählt das Training trotzdem.</span>
          <button className="link mono" onClick={() => setWatchHintOff(true)} aria-label="Hinweis schließen">✕</button>
        </div>
      )}

      {voiceOn && (
        <div className={`voice-line mono small ${heard ? (heard.ok ? 'hit' : 'miss') : ''}`} role="status" aria-live="polite">
          {heard ? (heard.ok ? `ERKANNT: WEITER · „${heard.text}“` : `„${heard.text}“ · HIER NUR PER TIPP`)
            : listenState === 'denied' ? 'MIKROFON NICHT ERLAUBT · IN DEN IPHONE-EINSTELLUNGEN FREIGEBEN'
            : listenState === 'listening' ? 'HÖRT ZU · „WEITER“, „NÄCHSTE ÜBUNG“, „GESCHAFFT“'
            : 'MIKROFON STARTET …'}
        </div>
      )}

      <div className="run-body">
        {w.format === 'flow' && (
          <FlowView
            w={w} names={names} rec={rec} now={now} onCue={openCue} onRoundDone={actions.flowRoundDone}
            onSkipRest={actions.restSkip} onAdjust={actions.restAdjust} onKb={() => setKbOpen(true)} kbWeights={kbWeights}
          />
        )}
        {w.format === 'circuit' && (
          <CircuitView w={w} names={names} rec={rec} now={now} onCue={openCue} onDone={actions.stationDone} onUndo={actions.stationUndo}
            onSkipRest={actions.restSkip} onAdjust={actions.restAdjust} />
        )}
        {(w.format === 'guided' || w.format === 'emom') && (
          <GuidedView emom={w.format === 'emom'} rounds={w.rounds ?? 1} steps={steps} rec={rec} now={now} onCue={openCue} onDone={actions.guidedDone} onSkip={actions.guidedSkip}
            onBack={actions.guidedBack} onPause={actions.guidedPause} />
        )}
        {w.format === 'strength' && (
          <StrengthView w={w} names={names} rec={rec} now={now} onCue={openCue} lastEntries={lastEntries} onToggle={actions.setToggle} onRestAdjust={actions.setRestAdjust} />
        )}
      </div>

      <footer className="run-foot">
        {done && <p className="mono label done-note">ALLE RUNDEN FERTIG</p>}
        <button className={done ? 'btn btn-paper' : 'btn btn-ghost'} onClick={() => setFinishOpen(true)}>
          {done ? 'TRAINING BEENDEN →' : 'TRAINING BEENDEN'}
        </button>
        <button className="link mono small" onClick={actions.discard}>VERWERFEN</button>
      </footer>

      {cueEx && <CueSheet ex={cueEx} equipment={boot.equipment} onClose={() => setCueEx(null)} onSaved={() => onExercisesChanged()} />}
      {kbOpen && (
        <div className="sheet-backdrop" onClick={() => setKbOpen(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head"><span className="mono label">KETTLEBELL (KG)</span><button className="link mono" onClick={() => setKbOpen(false)}>[X]</button></div>
            <div className="grid-4">
              {kbWeights.map((k) => (
                <button key={k} className={`chip mono ${p.kbWeight === k ? 'on' : ''}`} onClick={() => { actions.setKb(k); setKbOpen(false); }}>{k}</button>
              ))}
            </div>
          </div>
        </div>
      )}
      {editOpen && <WorkoutEditor w={w} exercises={boot.exercises} mode="session" online={navigator.onLine}
        onSave={actions.applyEdit} onCancel={() => setEditOpen(false)} />}
      {finishOpen && <FinishPanel onCancel={() => setFinishOpen(false)} onSave={actions.finish} />}
    </div>
  );
}

function FlowView({ w, names, rec, now, onCue, onRoundDone, onSkipRest, onAdjust, onKb, kbWeights }: any) {
  const p: Progress = rec.progress;
  const R = w.rounds ?? 1;
  const resting = p.restEndMs !== null;
  const left = resting ? Math.max(0, Math.ceil(((p.restEndMs ?? now) - now) / 1000)) : 0;
  const roundSec = Math.floor((now - p.stepStartMs) / 1000);
  const allDone = rec.entries.filter((e: any) => e.kind === 'round').length >= R;
  return (
    <div className="flow">
      <div className="row-between">
        <span className="mono big-num">RUNDE {String(p.round).padStart(2, '0')}/{String(R).padStart(2, '0')}</span>
        <button className="chip mono" onClick={onKb} disabled={kbWeights.length === 0}>KB {p.kbWeight ?? '–'} KG</button>
      </div>
      <div className="mono dim small">RUNDENZEIT {clock(roundSec)}</div>
      <ol className="flow-list">
        {w.items.map((it: any) => (
          <li key={it.position} className="flow-row">
            <button className="flow-name" onClick={() => onCue(it.position)}>
              <span className="mono dim">{String(it.position).padStart(2, '0')}</span>
              <span className="flow-label">{it.label ?? names.get(it.exercise_id) ?? 'Übung'}</span>
            </button>
            <span className="mono flow-reps">{targetText({ reps: it.reps, durationS: it.duration_s, distanceM: it.distance_m })}</span>
          </li>
        ))}
      </ol>
      <div className="run-action">
      {resting ? (
        <div className="rest-block">
          <div className="mono label">PAUSE · NÄCHSTE RUNDE {p.round}</div>
          <div className="mono rest-time">{clock(left)}</div>
          <div className="row-gap">
            <button className="btn btn-small" onClick={() => onAdjust(-15)}>−15 S</button>
            <button className="btn btn-small" onClick={() => onAdjust(15)}>+15 S</button>
            <button className="btn btn-small" onClick={onSkipRest}>ÜBERSPRINGEN →</button>
          </div>
        </div>
      ) : (
        !allDone && <button className="btn btn-paper btn-xl" onClick={onRoundDone}>RUNDE FERTIG →</button>
      )}
      </div>
    </div>
  );
}

function CircuitView({ w, names, rec, now, onCue, onDone, onUndo, onSkipRest, onAdjust }: any) {
  const p: Progress = rec.progress;
  const list: Step[] = roundSteps(w, names);
  const n = w.items.length;
  const R = w.rounds ?? 1;
  const resting = p.restEndMs !== null;
  const left = resting ? Math.max(0, Math.ceil(((p.restEndMs ?? now) - now) / 1000)) : 0;
  const finished = p.index >= list.length;
  const roundIdx = Math.floor(Math.min(p.index, list.length - 1) / n);
  const current = list[p.index];
  const roundItems = list.slice(roundIdx * n, roundIdx * n + n);
  const lastSplit = [...rec.entries].reverse().find((e: any) => e.kind === 'station');
  return (
    <div className="circuit">
      <div className="row-between">
        <span className="mono big-num">RUNDE {String(Math.min(p.round, R)).padStart(2, '0')}/{String(R).padStart(2, '0')}</span>
        <span className="mono dim small">STATION {Math.min(p.index + 1, list.length)}/{list.length}</span>
      </div>
      <ol className="flow-list">
        {roundItems.map((s: Step, i: number) => {
          const global = roundIdx * n + i;
          const state = global < p.index ? 'done' : global === p.index ? 'now' : 'todo';
          return (
            <li key={global} className={`flow-row ${state}`}>
              <button className="flow-name" onClick={() => onCue(s.position)}>
                <span className="mono dim">{String(i + 1).padStart(2, '0')}</span>
                <span className="flow-label">{s.name}</span>
              </button>
              <span className="mono flow-reps">{state === 'done' ? '✓' : targetText(s)}</span>
            </li>
          );
        })}
      </ol>
      {finished && <p className="mono label">ZIRKEL ABGESCHLOSSEN</p>}
      <div className="run-action">
      {resting ? (
        <div className="rest-block">
          <div className="mono label">PAUSE ZUR NÄCHSTEN RUNDE</div>
          <div className="mono rest-time">{clock(left)}</div>
          <div className="row-gap">
            <button className="btn btn-small" onClick={() => onAdjust(-15)}>−15 S</button>
            <button className="btn btn-small" onClick={() => onAdjust(15)}>+15 S</button>
            <button className="btn btn-small" onClick={onSkipRest}>ÜBERSPRINGEN →</button>
          </div>
        </div>
      ) : (
        !finished && current && (
          <>
            <div className="mono dim small">STATIONSZEIT {clock((now - p.stepStartMs) / 1000)}{lastSplit ? ` · LETZTE ${clock(lastSplit.duration_s ?? 0)}` : ''}</div>
            <button className="btn btn-paper btn-xl" onClick={onDone}>STATION FERTIG →</button>
            <button className="link mono small" onClick={onUndo} disabled={rec.entries.length === 0}>RÜCKGÄNGIG</button>
          </>
        )
      )}
      </div>
    </div>
  );
}

function GuidedView({ steps, rec, now, onCue, onDone, onSkip, onBack, onPause, emom, rounds }: any) {
  if (emom) return <EmomView steps={steps} rec={rec} now={now} onCue={onCue} onSkip={onSkip} onBack={onBack} onPause={onPause} rounds={rounds} />;
  const p: Progress = rec.progress;
  const s: Step | undefined = steps[p.index];
  const next: Step | undefined = steps[p.index + 1];
  const finished = p.index >= steps.length;
  const paused = p.runningSince === null;
  if (finished) return <div className="guided"><p className="mono label">ALLE SCHRITTE FERTIG</p></div>;
  const elapsedInStep = p.elapsedS + (paused ? 0 : (now - p.runningSince!) / 1000);
  const remaining = s?.durationS != null ? Math.max(0, s.durationS - elapsedInStep) : null;
  // Satzzähler: „SATZ 2/6“, in der Pause „PAUSE · DANACH SATZ 3/6“ (nur wenn die Übung mehrere Sätze hat).
  const satz = (st: Step | undefined) => {
    if (!st) return '';
    const total = (steps as Step[]).filter((x) => x.position === st.position && !x.rest).length;
    if (st.rest) return ` · PAUSE · DANACH SATZ ${st.set + 1}/${total}`;
    return total > 1 ? ` · SATZ ${st.set}/${total}` : '';
  };
  return (
    <div className="guided">
      <div className="mono dim small">SCHRITT {p.index + 1}/{steps.length}{satz(s)}{paused ? ' · PAUSIERT' : ''}</div>
      <button className="guided-name display" onClick={() => s && onCue(s.position)}>{s?.name}</button>
      {s?.targetZone && <div className="mono label">ZONE {s.targetZone}</div>}
      {remaining !== null ? (
        <div className="mono guided-time">{clock(Math.ceil(remaining))}</div>
      ) : (
        <>
          <div className="mono guided-time">{s?.reps ?? ''} {s?.reps ? 'WDH' : ''}</div>
          <button className="btn btn-paper btn-xl" onClick={onDone}>FERTIG →</button>
        </>
      )}
      {remaining !== null && <button className="btn btn-ghost" onClick={onPause}>{paused ? 'WEITER' : 'PAUSE'}</button>}
      <div className="row-gap">
        <button className="btn btn-ghost" onClick={onBack} disabled={p.index === 0}>ZURÜCK</button>
        <button className="btn btn-ghost" onClick={onSkip}>ÜBERSPRINGEN</button>
      </div>
      {next && <div className="next-line mono small">NÄCHSTER SCHRITT: {next.name}{next.durationS ? ` · ${targetText(next)}` : next.reps ? ` · ${next.reps}` : ''}</div>}
    </div>
  );
}

/** EMOM: Uhr des Intervalls groß, Vorgabe-Wdh., Rest des Intervalls ist Pause; läuft nach Uhr weiter. */
function EmomView({ steps, rec, now, onCue, onSkip, onBack, onPause, rounds }: any) {
  const p: Progress = rec.progress;
  const s: Step | undefined = steps[p.index];
  const next: Step | undefined = steps[p.index + 1];
  const paused = p.runningSince === null;
  if (!s) return <div className="guided"><p className="mono label">ALLE RUNDEN FERTIG</p></div>;
  const elapsed = p.elapsedS + (paused ? 0 : (now - p.runningSince!) / 1000);
  const remaining = Math.max(0, (s.durationS ?? 60) - elapsed);
  const perRound = steps.length / rounds;
  const inRound = (p.index % perRound) + 1;
  const total = (steps as Step[]).reduce((a, x) => a + (x.durationS ?? 60), 0);
  const done = (steps as Step[]).slice(0, p.index).reduce((a, x) => a + (x.durationS ?? 60), 0) + elapsed;
  const pct = Math.min(1, elapsed / (s.durationS ?? 60));
  return (
    <div className="guided emom">
      <div className="mono dim small">RUNDE {s.round}/{rounds} · ÜBUNG {inRound}/{perRound} · GESAMT {clock(Math.floor(done))} / {clock(total)}{paused ? ' · PAUSIERT' : ''}</div>
      <button className="guided-name display" onClick={() => onCue(s.position)}>{s.name}</button>
      <div className="emom-target display">{s.reps ? `${s.reps} WDH` : s.distanceM ? `${s.distanceM} M` : ''}</div>
      <div className="emom-clock">
        <div className="mono guided-time">{clock(Math.ceil(remaining))}</div>
        <div className="emom-bar" aria-hidden="true"><span style={{ width: `${pct * 100}%` }} /></div>
        <div className="mono small dim">FERTIG? REST DER MINUTE IST PAUSE</div>
      </div>
      <button className="btn btn-ghost" onClick={onPause}>{paused ? 'WEITER' : 'PAUSE'}</button>
      <div className="row-gap">
        <button className="btn btn-ghost" onClick={onBack} disabled={p.index === 0}>ZURÜCK</button>
        <button className="btn btn-ghost" onClick={onSkip}>ÜBERSPRINGEN</button>
      </div>
      {next && <div className="next-line mono small">DANACH: {next.name}{next.reps ? ` · ${next.reps} WDH` : ''}{next.round !== s.round ? ` · RUNDE ${next.round}` : ''}</div>}
    </div>
  );
}

function StrengthView({ w, names, rec, now, onCue, lastEntries, onToggle, onRestAdjust }: any) {
  const p: Progress = rec.progress;
  const resting = p.setRestEndMs !== null;
  const left = resting ? Math.max(0, Math.ceil(((p.setRestEndMs ?? now) - now) / 1000)) : 0;
  const steps = flatSteps(w, names);
  // Eingaben je Satz, vorausgefüllt mit dem letzten Mal. Abgehakte Sätze stehen in den Einträgen.
  const [draft, setDraft] = useState<Record<string, { w: number; r: number }>>({});
  const valueOf = (key: string, fallbackW: number, fallbackR: number) => draft[key] ?? { w: fallbackW, r: fallbackR };
  const update = (key: string, cur: { w: number; r: number }, patch: Partial<{ w: number; r: number }>) =>
    setDraft((d) => ({ ...d, [key]: { ...cur, ...patch } }));
  return (
    <div className="strength">
      {resting && (
        <div className="rest-bar mono">
          <span>PAUSE {clock(left)}</span>
          <span className="row-gap">
            <button className="btn btn-small" onClick={() => onRestAdjust(-15)}>−15 S</button>
            <button className="btn btn-small" onClick={() => onRestAdjust(15)}>+15 S</button>
          </span>
        </div>
      )}
      {steps.map((s: Step) => {
        const item = w.items.find((i: any) => i.position === s.position);
        const sets = item?.sets ?? 1;
        return (
          <section key={s.position} className="block">
            <button className="flow-name" onClick={() => onCue(s.position)}>
              <span className="mono dim">{String(s.position).padStart(2, '0')}</span>
              <span className="flow-label">{s.name}</span>
            </button>
            <div className="mono dim small">{targetText(s)}{item?.target_weight_kg ? ` · ${item.target_weight_kg} KG` : ''}</div>
            {Array.from({ length: sets }, (_, i) => {
              const set = i + 1;
              const key = `${s.position}:${set}`;
              const done = rec.entries.find((e: any) => e.kind === 'set' && e.item_position === s.position && e.round_or_set === set);
              const prev = lastEntries.find((e: any) => e.kind === 'set' && e.item_position === s.position && e.round_or_set === set);
              const cur = done
                ? { w: done.weight_kg ?? 0, r: done.reps ?? 0 }
                : valueOf(key, prev?.weight_kg ?? item?.target_weight_kg ?? 0, prev?.reps ?? item?.reps ?? 0);
              const step = cur.w >= 10 ? 2 : 1;
              return (
                <div key={set} className={`set-row ${done ? 'done' : ''}`}>
                  <span className="mono">{String(set).padStart(2, '0')}</span>
                  <div className="kg-stepper">
                    <button className="step" disabled={!!done} onClick={() => update(key, cur, { w: Math.max(0, cur.w - step) })} aria-label="Gewicht minus">−</button>
                    <input className="mono num" inputMode="decimal" disabled={!!done} value={cur.w || ''} aria-label="Gewicht in kg"
                      onChange={(e) => update(key, cur, { w: Number(e.target.value.replace(',', '.')) || 0 })} />
                    <button className="step" disabled={!!done} onClick={() => update(key, cur, { w: cur.w + step })} aria-label="Gewicht plus">+</button>
                  </div>
                  <div className="reps-field">
                    <input className="mono num" inputMode="numeric" disabled={!!done} value={cur.r || ''} aria-label="Wiederholungen"
                      onChange={(e) => update(key, cur, { r: Number(e.target.value) || 0 })} />
                    <span className="mono small dim">WDH</span>
                  </div>
                  <button className={`check ${done ? 'on' : ''}`} aria-label={`Satz ${set} erledigt`}
                    onClick={() => onToggle(s.position, set, cur.r || null, cur.w || null, item?.rest_s ?? null)}>
                    {done ? '■' : '□'}
                  </button>
                </div>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}


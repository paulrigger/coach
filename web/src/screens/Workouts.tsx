import { useState } from 'react';
import type { Bootstrap, Workout } from '../../../src/shared/types.ts';
import { api } from '../lib/api.ts';
import { newSession, saveRec } from '../lib/sessions.ts';
import { unlockAudio } from '../lib/device.ts';
import { CAT_LABEL, FORMAT_LABEL, INTENSITY_BARS, INTENSITY_LABEL } from '../lib/util.ts';
import { flatSteps, itemName } from '../../../src/shared/format.ts';
import { CueSheet } from './CueSheet.tsx';
import type { Exercise } from '../../../src/shared/types.ts';

interface ListProps { boot: Bootstrap & { cached: boolean }; open: (w: Workout) => void; onChanged: () => void }

export function WorkoutList({ boot, open, onChanged }: ListProps) {
  const eqName = (id: number) => boot.equipment.find((e) => e.id === id)?.name ?? '';
  const missing = (w: Workout) => w.equipment_ids.filter((id) => !boot.equipment.find((e) => e.id === id)?.active).map(eqName);
  const groups: { title: string; list: Workout[] }[] = [
    { title: 'AKTIV', list: boot.workouts.filter((w) => w.status === 'active') },
    { title: 'NEU · ENTWÜRFE', list: boot.workouts.filter((w) => w.status === 'draft') },
    { title: 'PAUSIERT', list: boot.workouts.filter((w) => w.status === 'paused') },
  ];
  const setStatus = async (w: Workout, status: 'active' | 'paused') => {
    try { await api.setWorkoutStatus(w.id, status); onChanged(); } catch { /* offline: bleibt wie er ist */ }
  };
  return (
    <div className="screen">
      {groups.map((g) => (
        <section key={g.title}>
          <div className="section-head mono label">{g.title} · {g.list.length}</div>
          {g.list.length === 0 && <p className="pad mono small dim">—</p>}
          {g.list.map((w) => {
            const miss = missing(w);
            return (
              <div key={w.id} className={`wrow ${miss.length ? 'dimmed' : ''}`}>
                <button className="wrow-main" onClick={() => open(w)}>
                  <span className="display wrow-title">{w.name}</span>
                  <span className="mono small dim">{CAT_LABEL[w.category]} · {FORMAT_LABEL[w.format]} · {w.est_minutes} MIN · {INTENSITY_BARS[w.intensity]} {INTENSITY_LABEL[w.intensity]}</span>
                  {miss.length > 0 && <span className="mono small warn">FEHLT: {miss.join(', ')}</span>}
                  {w.items.length === 0 && <span className="mono small dim">PLATZHALTER · OHNE ÜBUNGEN</span>}
                </button>
                {w.status === 'draft' && (
                  <div className="row-gap">
                    <button className="btn btn-small btn-paper" onClick={() => setStatus(w, 'active')}>ÜBERNEHMEN</button>
                    <button className="btn btn-small" onClick={() => setStatus(w, 'paused')}>ARCHIVIEREN</button>
                  </div>
                )}
                {w.status === 'paused' && <button className="btn btn-small" onClick={() => setStatus(w, 'active')}>REAKTIVIEREN</button>}
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}

interface DetailProps { boot: Bootstrap & { cached: boolean }; w: Workout; onBack: () => void; onRun: (uuid: string) => void }

export function WorkoutDetail({ boot, w, onBack, onRun }: DetailProps) {
  const names = new Map(boot.exercises.map((e) => [e.id, e.name]));
  const [cueEx, setCueEx] = useState<Exercise | null>(null);
  /** Übungshilfe aus der Plan-Liste: wie im Training, Übung über die Item-ID suchen. */
  const openItem = (position: number) => {
    const it = w.items.find((i) => i.position === position);
    const ex = it?.exercise_id != null ? boot.exercises.find((e) => e.id === it.exercise_id) : undefined;
    if (ex) setCueEx(ex);
  };
  const kbWeights = boot.equipment.find((e) => e.name === 'Kettlebells')?.weights_kg ?? [];
  const [kb, setKb] = useState<number | null>(() => {
    const last = Number(localStorage.getItem('coach.kb'));
    return kbWeights.includes(last) ? last : (kbWeights[0] ?? null);
  });
  const eqName = (id: number) => boot.equipment.find((e) => e.id === id)?.name ?? '';
  const missing = w.equipment_ids.filter((id) => !boot.equipment.find((e) => e.id === id)?.active).map(eqName);
  const steps = flatSteps(w, names);
  const [mwMsg, setMwMsg] = useState<string | null>(null);
  const [mwBusy, setMwBusy] = useState(false);
  const sendMyWhoosh = async () => {
    setMwBusy(true);
    setMwMsg(null);
    try {
      await api.mywhooshUpload(w.id);
      setMwMsg('An MyWhoosh gesendet. Im Workout-Builder unter „Meine Workouts“ prüfen.');
    } catch (e) {
      setMwMsg(e instanceof Error ? e.message : 'Senden fehlgeschlagen');
    } finally {
      setMwBusy(false);
    }
  };

  const start = async () => {
    unlockAudio();
    const rec = newSession(w, w.format === 'flow' ? kb : null);
    await saveRec(rec);
    if (kb) localStorage.setItem('coach.kb', String(kb));
    onRun(rec.uuid);
  };

  return (
    <div className="screen detail">
      <button className="link mono" onClick={onBack}>← ZURÜCK</button>
      <div className="mono label">{CAT_LABEL[w.category]} · {FORMAT_LABEL[w.format]}</div>
      <h1 className="display huge">{w.name}</h1>
      <p className="mono small">{INTENSITY_BARS[w.intensity]} {INTENSITY_LABEL[w.intensity]} · {w.est_minutes} MIN
        {w.rounds ? ` · ${w.rounds} RUNDEN` : ''}{w.rest_between_rounds_s ? ` · PAUSE ${w.rest_between_rounds_s} S` : ''}</p>
      <p className="mono small dim">GERÄTE: {w.equipment_ids.map(eqName).filter(Boolean).join(' · ') || 'EIGENGEWICHT'}</p>
      {missing.length > 0 && <p className="mono small warn">FEHLT GERADE: {missing.join(', ')} · STARTEN IST TROTZDEM MÖGLICH</p>}
      {w.format === 'flow' && kbWeights.length > 0 && (
        <div className="kb-pick">
          <div className="mono label">KETTLEBELL FÜR DIESES TRAINING</div>
          <div className="grid-4">
            {kbWeights.map((k) => (
              <button key={k} className={`chip mono ${kb === k ? 'on' : ''}`} onClick={() => setKb(k)}>{k}</button>
            ))}
          </div>
        </div>
      )}
      <ol className="plan">
        {w.items.length === 0 && <li className="dim">Noch keine Übungen eingetragen</li>}
        {steps.map((s, i) => (
          <li key={i}>
            <span className="mono dim">{String(i + 1).padStart(2, '0')}</span>
            <button className="plan-name" onClick={() => openItem(s.position)}>
              {itemName(w.items.find((it) => it.position === s.position)!, names)}
            </button>
            <span className="mono small">{[s.reps ? `${s.reps}` : '', s.durationS ? `${s.durationS} s` : '', s.distanceM ? `${s.distanceM} m` : ''].filter(Boolean).join(' ')}</span>
          </li>
        ))}
      </ol>
      <button className="btn btn-paper btn-xl" onClick={start} disabled={w.items.length === 0}>TRAINING STARTEN →</button>
      {w.category === 'cardio' && (
        <>
          <button className="btn btn-ghost" onClick={sendMyWhoosh} disabled={mwBusy || w.items.length === 0}>AN MYWHOOSH SENDEN</button>
          {mwMsg && <p className="mono small">{mwMsg}</p>}
        </>
      )}
      {cueEx && <CueSheet ex={cueEx} equipment={boot.equipment} onClose={() => setCueEx(null)} onSaved={() => setCueEx(null)} />}
    </div>
  );
}

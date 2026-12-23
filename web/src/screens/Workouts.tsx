import { useState } from 'react';
import type { Bootstrap, Workout } from '../../../src/shared/types.ts';
import { api } from '../lib/api.ts';
import { newSession, saveRec } from '../lib/sessions.ts';
import { unlockAudio } from '../lib/device.ts';
import { CAT_LABEL, FORMAT_LABEL, INTENSITY_BARS, INTENSITY_LABEL, RUNS_ON_LABEL } from '../lib/util.ts';
import { itemName } from '../../../src/shared/format.ts';
import { itemLine, roundPauseLine, structureLine, structureShort } from '../../../src/shared/structure.ts';
import { CueSheet } from './CueSheet.tsx';
import { exportToFile, ImportPanel, PlansSection } from './Transfer.tsx';
import { WorkoutEditor } from './WorkoutEditor.tsx';
import { isEditable, type WorkoutEdit } from '../../../src/shared/edit.ts';
import type { Exercise } from '../../../src/shared/types.ts';

interface ListProps { boot: Bootstrap & { cached: boolean }; open: (w: Workout) => void; onChanged: () => void }

type DurFilter = 'all' | 'short' | 'mid' | 'long';
const DUR_FILTER: Record<DurFilter, { label: string; ok: (min: number) => boolean }> = {
  all: { label: 'ALLE', ok: () => true },
  short: { label: 'BIS 20 MIN', ok: (m) => m <= 20 },
  mid: { label: '21–35 MIN', ok: (m) => m > 20 && m <= 35 },
  long: { label: 'ÜBER 35 MIN', ok: (m) => m > 35 },
};

export function WorkoutList({ boot, open, onChanged }: ListProps) {
  const eqName = (id: number) => boot.equipment.find((e) => e.id === id)?.name ?? '';
  const missing = (w: Workout) => w.equipment_ids.filter((id) => !boot.equipment.find((e) => e.id === id)?.active).map(eqName);
  const [cat, setCat] = useState<'all' | Workout['category']>('all');
  const [dur, setDur] = useState<DurFilter>('all');
  const [int, setInt] = useState<'all' | Workout['intensity']>('all');
  const pass = (w: Workout) =>
    (cat === 'all' || w.category === cat) && DUR_FILTER[dur].ok(w.est_minutes) && (int === 'all' || w.intensity === int);
  const cats = [...new Set(boot.workouts.map((w) => w.category))];
  const groups: { title: string; list: Workout[] }[] = [
    { title: 'AKTIV', list: boot.workouts.filter((w) => w.status === 'active' && pass(w)) },
    { title: 'NEU · ENTWÜRFE', list: boot.workouts.filter((w) => w.status === 'draft' && pass(w)) },
    { title: 'PAUSIERT', list: boot.workouts.filter((w) => w.status === 'paused' && pass(w)) },
  ];
  const [importOpen, setImportOpen] = useState(false);
  const [xMsg, setXMsg] = useState<string | null>(null);
  const [plansKey, setPlansKey] = useState(0);
  const changed = () => { setPlansKey((k) => k + 1); onChanged(); };
  const doExport = async () => {
    setXMsg(null);
    try { setXMsg(await exportToFile()); } catch { setXMsg('Export nur mit Verbindung'); }
  };
  const setStatus = async (w: Workout, status: 'active' | 'paused') => {
    try { await api.setWorkoutStatus(w.id, status); onChanged(); } catch { /* offline: bleibt wie er ist */ }
  };
  return (
    <div className="screen">
      <div className="transfer-bar row-gap pad-x">
        <button className="link mono" onClick={() => setImportOpen(!importOpen)} aria-expanded={importOpen}>↓ IMPORT</button>
        <button className="link mono" onClick={doExport}>↑ EXPORT</button>
        {xMsg && <span className="mono small dim">{xMsg}</span>}
      </div>
      {importOpen && <ImportPanel onDone={changed} onClose={() => setImportOpen(false)} />}
      <PlansSection refreshKey={plansKey} onChanged={onChanged} />
      <div className="wfilter">
        <div className="wfilter-row mono" role="group" aria-label="Art">
          <button className={`chip ${cat === 'all' ? 'on' : ''}`} onClick={() => setCat('all')}>ALLE ARTEN</button>
          {cats.map((c) => (
            <button key={c} className={`chip ${cat === c ? 'on' : ''}`} onClick={() => setCat(c)}>{CAT_LABEL[c]}</button>
          ))}
        </div>
        <div className="wfilter-row mono" role="group" aria-label="Dauer">
          {(Object.keys(DUR_FILTER) as DurFilter[]).map((k) => (
            <button key={k} className={`chip ${dur === k ? 'on' : ''}`} onClick={() => setDur(k)}>{DUR_FILTER[k].label}</button>
          ))}
        </div>
        <div className="wfilter-row mono" role="group" aria-label="Intensität">
          <button className={`chip ${int === 'all' ? 'on' : ''}`} onClick={() => setInt('all')}>ALLE</button>
          {(['easy', 'moderate', 'hard'] as const).map((i) => (
            <button key={i} className={`chip ${int === i ? 'on' : ''}`} onClick={() => setInt(i)}>{INTENSITY_BARS[i]} {INTENSITY_LABEL[i]}</button>
          ))}
        </div>
      </div>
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
                  <span className="mono small dim">{CAT_LABEL[w.category]} · {structureShort(w).toUpperCase() || FORMAT_LABEL[w.format]} · {w.est_minutes} MIN · {INTENSITY_BARS[w.intensity]} {INTENSITY_LABEL[w.intensity]}</span>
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

interface DetailProps { boot: Bootstrap & { cached: boolean }; w: Workout; onBack: () => void; onRun: (uuid: string) => void; onDeleted: () => void; onChanged: () => void }

export function WorkoutDetail({ boot, w: given, onBack, onRun, onDeleted, onChanged }: DetailProps) {
  // Nach dem Bearbeiten: aktuellen Stand aus dem neu geladenen Bootstrap zeigen.
  const w = boot.workouts.find((x) => x.id === given.id) ?? given;
  const [delMsg, setDelMsg] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const saveEdit = async (e: WorkoutEdit) => {
    await api.saveWorkoutContent(w.id, e);
    onChanged();
    setEditing(false);
    return null;
  };
  const remove = async () => {
    if (!window.confirm(`„${w.name}“ löschen?\n\nEs verschwindet aus Workouts, Vorschlägen und Plänen. Dein Verlauf bleibt erhalten.`)) return;
    try { await api.deleteWorkout(w.id); onDeleted(); } catch { setDelMsg('Löschen nur mit Verbindung möglich'); }
  };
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
      <p className="mono small">{w.runs_on === 'garmin' ? 'PACE UND DAUER: GARMIN' : w.runs_on === 'free' ? 'AUSFAHRT · OHNE VORGABEN' : `${INTENSITY_BARS[w.intensity]} ${INTENSITY_LABEL[w.intensity]} · ${w.est_minutes} MIN`}
      </p>
      <p className="rounds mono"><span className="dim">ABLAUF · </span>{structureLine(w).toUpperCase()}</p>
      {w.hint && <p className="mono small hint">{w.runs_on ? `${RUNS_ON_LABEL[w.runs_on]} · ` : ''}{w.hint}</p>}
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
        {[...w.items].sort((a, b) => a.position - b.position).map((it, i) => (
          <li key={it.position}>
            <span className="mono dim">{String(i + 1).padStart(2, '0')}</span>
            <span className="plan-text">
              <button className="plan-name" onClick={() => openItem(it.position)}>
                {itemName(it, names)}
              </button>
              <span className="mono small plan-target">{itemLine(w, it)}</span>
            </span>
          </li>
        ))}
        {w.items.length > 0 && roundPauseLine(w) && (
          <li className="plan-pause">
            <span className="mono dim">↻</span>
            <span className="mono small">{roundPauseLine(w)!.toUpperCase()}</span>
          </li>
        )}
      </ol>
      <button className="btn btn-paper btn-xl" onClick={start} disabled={w.items.length === 0}>TRAINING STARTEN →</button>
      {isEditable(w) ? (
        <button className="btn btn-ghost" onClick={() => setEditing(true)}>BEARBEITEN</button>
      ) : (
        <p className="mono small dim">LÄUFT AUF DEM GERÄT · DORT ANPASSEN</p>
      )}
      {w.category === 'cardio' && w.runs_on !== 'garmin' && w.runs_on !== 'free'
        && w.equipment_ids.some((id) => boot.equipment.find((e) => e.id === id)?.category === 'bike') && (
        <>
          <button className="btn btn-ghost" onClick={sendMyWhoosh} disabled={mwBusy || w.items.length === 0}>AN MYWHOOSH SENDEN</button>
          {mwMsg && <p className="mono small">{mwMsg}</p>}
        </>
      )}
      <button className="link mono small danger-link" onClick={remove} disabled={boot.cached}>TRAINING LÖSCHEN</button>
      {delMsg && <p className="mono small warn">{delMsg}</p>}
      {cueEx && <CueSheet ex={cueEx} equipment={boot.equipment} onClose={() => setCueEx(null)} onSaved={() => setCueEx(null)} />}
      {editing && <WorkoutEditor w={w} exercises={boot.exercises} mode="workout" online={!boot.cached} onSave={saveEdit} onCancel={() => setEditing(false)} />}
    </div>
  );
}

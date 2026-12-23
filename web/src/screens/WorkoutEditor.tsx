// Workout anpassen am Handy. Zwei Modi:
// - 'workout': dauerhaft (Workouts › Detail › BEARBEITEN): Name, Runden, Pausen, Zahlen, Notizen, Übungen hinzufügen/entfernen/verschieben.
// - 'session': im laufenden Training (ANPASSEN): nur Zahlen und Notizen; Reihenfolge bleibt, damit der Fortschritt stimmt.
//   Optional „auch im Workout speichern“.
import { useMemo, useState } from 'react';
import type { Exercise, Workout } from '../../../src/shared/types.ts';
import { editOf, validateEdit, type ItemEdit, type WorkoutEdit } from '../../../src/shared/edit.ts';
import { estimateMinutes } from '../../../src/shared/structure.ts';
import { applyEdit } from '../../../src/shared/edit.ts';
import { clock } from '../lib/util.ts';

interface Props {
  w: Workout;
  exercises: Exercise[];
  mode: 'workout' | 'session';
  /** Speichern im Workout möglich (online). Im Modus 'session' Bedingung für „auch im Workout“. */
  online: boolean;
  onSave: (e: WorkoutEdit, alsoWorkout: boolean) => Promise<string | null> | string | null | void;
  onCancel: () => void;
}

type Kind = 'reps' | 'time' | 'dist';
const kindOf = (it: ItemEdit): Kind => (it.distance_m !== null ? 'dist' : it.duration_s !== null ? 'time' : 'reps');

/** Zahl mit − / + und direkter Eingabe. Leeres Feld = null (nur wo erlaubt). */
function Stepper({ label, value, step, min, max, onChange, fmt, unit, allowEmpty = false }: {
  label: string; value: number | null; step: number; min: number; max: number; onChange: (v: number | null) => void;
  fmt?: (v: number) => string; unit?: string; allowEmpty?: boolean;
}) {
  const v = value ?? 0;
  const set = (x: number) => onChange(Math.min(max, Math.max(min, Math.round(x * 10) / 10)));
  return (
    <label className="ed-field">
      <span className="mono small ed-label">{label}</span>
      <span className="ed-stepper">
        <button type="button" className="step" onClick={() => set(v - step)} aria-label={`${label} weniger`} disabled={value !== null && v <= min}>−</button>
        {fmt ? (
          <span className="mono num ed-val" aria-live="polite">{value === null ? '—' : fmt(v)}</span>
        ) : (
          <input className="mono num ed-val" inputMode="decimal" value={value ?? ''} aria-label={label}
            onChange={(e) => {
              const t = e.target.value.replace(',', '.').trim();
              if (t === '' && allowEmpty) onChange(null);
              else if (!Number.isNaN(Number(t))) onChange(Number(t));
            }} />
        )}
        <button type="button" className="step" onClick={() => set(v + step)} aria-label={`${label} mehr`} disabled={value !== null && v >= max}>+</button>
      </span>
      {unit && <span className="mono small ed-unit">{unit}</span>}
    </label>
  );
}

const mmss = (s: number) => clock(s);

export function WorkoutEditor({ w, exercises, mode, online, onSave, onCancel }: Props) {
  const [e, setE] = useState<WorkoutEdit>(() => editOf(w));
  const [also, setAlso] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState('');
  const names = useMemo(() => new Map(exercises.map((x) => [x.id, x.name])), [exercises]);
  const errors = validateEdit(e, w);
  const emom = w.format === 'emom';
  const roundsFormat = w.format === 'flow' || w.format === 'circuit' || emom;
  const est = estimateMinutes(applyEdit(w, e));
  const session = mode === 'session';

  const patch = (i: number, p: Partial<ItemEdit>) => setE((x) => ({ ...x, items: x.items.map((it, j) => (j === i ? { ...it, ...p } : it)) }));
  const move = (i: number, d: -1 | 1) => setE((x) => {
    const items = [...x.items];
    const j = i + d;
    if (j < 0 || j >= items.length) return x;
    [items[i], items[j]] = [items[j], items[i]];
    return { ...x, items };
  });
  const remove = (i: number) => setE((x) => ({ ...x, items: x.items.filter((_, j) => j !== i) }));
  const add = (ex: Exercise) => {
    setE((x) => ({ ...x, items: [...x.items, { exercise_id: ex.id, label: null, block: 'A', sets: w.format === 'strength' || w.format === 'guided' ? 3 : null,
      reps: 10, duration_s: null, distance_m: null, target_weight_kg: null, target_zone: null, rest_s: w.format === 'strength' ? 90 : null, note: null }] }));
    setAdding(false);
    setQ('');
  };
  const setKind = (i: number, k: Kind) => patch(i, {
    reps: k === 'reps' ? (e.items[i].reps ?? 10) : null,
    duration_s: k === 'time' ? (e.items[i].duration_s ?? 45) : null,
    distance_m: k === 'dist' ? (e.items[i].distance_m ?? 500) : null,
  });

  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await onSave(e, also);
      if (typeof r === 'string') setMsg(r);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Speichern fehlgeschlagen');
    } finally {
      setBusy(false);
    }
  };

  const found = q.trim().length > 0
    ? exercises.filter((x) => x.name.toLocaleLowerCase('de').includes(q.trim().toLocaleLowerCase('de'))).slice(0, 12)
    : exercises.slice(0, 12);

  return (
    <div className="sheet-backdrop" onClick={onCancel}>
      <div className="sheet editor" onClick={(ev) => ev.stopPropagation()} role="dialog" aria-label={session ? 'Training anpassen' : 'Workout bearbeiten'}>
        <div className="sheet-head">
          <span className="mono label">{session ? 'TRAINING ANPASSEN · NUR DIESE EINHEIT' : 'WORKOUT BEARBEITEN'}</span>
          <button className="link mono" onClick={onCancel}>[X]</button>
        </div>

        {session ? <h2 className="display sheet-title">{e.name}</h2> : (
          <label className="ed-name">
            <span className="mono small ed-label">NAME</span>
            <input className="ed-text display" value={e.name} onChange={(ev) => setE({ ...e, name: ev.target.value })} />
          </label>
        )}

        <div className="ed-top">
          {roundsFormat && <Stepper label="RUNDEN" value={e.rounds} step={1} min={1} max={20} onChange={(v) => setE({ ...e, rounds: v ?? 1 })} />}
          {roundsFormat && !emom && (
            <Stepper label="PAUSE NACH JEDER RUNDE" value={e.rest_between_rounds_s ?? 0} step={15} min={0} max={900} fmt={mmss}
              onChange={(v) => setE({ ...e, rest_between_rounds_s: v ? v : null })} />
          )}
          <span className="mono small ed-est">≈ {est} MIN</span>
        </div>

        <ol className="ed-items">
          {e.items.map((it, i) => {
            const k = kindOf(it);
            const name = it.label ?? (it.exercise_id !== null ? names.get(it.exercise_id) : null) ?? 'Übung';
            const showSets = it.sets !== null || w.format === 'strength' || w.format === 'guided';
            const showRest = it.rest_s !== null || w.format === 'strength' || w.format === 'guided';
            return (
              <li key={i} className="ed-item">
                <div className="ed-item-head">
                  <span className="mono small">{String(i + 1).padStart(2, '0')}</span>
                  <span className="display ed-item-name">{name}</span>
                  {!session && (
                    <span className="ed-item-tools">
                      <button className="step" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`${name} nach oben`}>↑</button>
                      <button className="step" onClick={() => move(i, 1)} disabled={i === e.items.length - 1} aria-label={`${name} nach unten`}>↓</button>
                      <button className="step" onClick={() => remove(i)} aria-label={`${name} entfernen`}>✕</button>
                    </span>
                  )}
                </div>
                {emom ? (
                  <div className="ed-grid">
                    <Stepper label="WDH" value={it.reps} step={1} min={1} max={200} onChange={(v) => patch(i, { reps: v })} />
                    <Stepper label="INTERVALL" value={it.duration_s ?? 60} step={15} min={15} max={600} fmt={mmss} onChange={(v) => patch(i, { duration_s: v === 60 ? null : v })} />
                  </div>
                ) : (<>
                <div className="ed-kind" role="group" aria-label="Vorgabe">
                  {(['reps', 'time', 'dist'] as const).map((x) => (
                    <button key={x} className={`chip ${k === x ? 'on' : ''}`} aria-pressed={k === x} onClick={() => setKind(i, x)}>
                      {x === 'reps' ? 'WDH' : x === 'time' ? 'ZEIT' : 'STRECKE'}
                    </button>
                  ))}
                </div>
                <div className="ed-grid">
                  {showSets && <Stepper label="SÄTZE" value={it.sets ?? 1} step={1} min={1} max={20} onChange={(v) => patch(i, { sets: v ?? 1 })} />}
                  {k === 'reps' && <Stepper label="WDH" value={it.reps} step={1} min={1} max={200} onChange={(v) => patch(i, { reps: v })} />}
                  {k === 'time' && <Stepper label="DAUER" value={it.duration_s} step={15} min={5} max={10800} fmt={mmss} onChange={(v) => patch(i, { duration_s: v })} />}
                  {k === 'dist' && <Stepper label="STRECKE" value={it.distance_m} step={50} min={10} max={50000} unit="M" onChange={(v) => patch(i, { distance_m: v })} />}
                  {(it.target_weight_kg !== null || w.format === 'strength') && (
                    <Stepper label="GEWICHT" value={it.target_weight_kg} step={it.target_weight_kg !== null && it.target_weight_kg >= 10 ? 2 : 1} min={0} max={400} unit="KG" allowEmpty
                      onChange={(v) => patch(i, { target_weight_kg: v || null })} />
                  )}
                  {showRest && (
                    <Stepper label={w.format === 'strength' ? 'PAUSE NACH JEDEM SATZ' : 'PAUSE DANACH'} value={it.rest_s ?? 0} step={15} min={0} max={900} fmt={mmss}
                      onChange={(v) => patch(i, { rest_s: v ? v : null })} />
                  )}
                </div>
                </>)}
                <input className="ed-note mono small" placeholder="Notiz (optional)" value={it.note ?? ''} maxLength={160}
                  onChange={(ev) => patch(i, { note: ev.target.value || null })} aria-label={`Notiz ${name}`} />
              </li>
            );
          })}
        </ol>

        {!session && (adding ? (
          <div className="ed-add">
            <input className="ed-text" autoFocus placeholder="Übung suchen" value={q} onChange={(ev) => setQ(ev.target.value)} aria-label="Übung suchen" />
            <div className="ed-found">
              {found.map((x) => <button key={x.id} className="chip" onClick={() => add(x)}>{x.name}</button>)}
              {found.length === 0 && <span className="mono small">Keine Übung gefunden. Neue Übungen kommen über Import oder Claude.</span>}
            </div>
            <button className="link mono small" onClick={() => { setAdding(false); setQ(''); }}>ABBRECHEN</button>
          </div>
        ) : <button className="btn btn-ghost" onClick={() => setAdding(true)}>+ ÜBUNG HINZUFÜGEN</button>)}

        {errors.length > 0 && <ul className="ed-errors mono small">{errors.map((x) => <li key={x}>{x}</li>)}</ul>}
        {msg && <p className="mono small ed-msg">{msg}</p>}

        {session && (
          <label className="ed-also mono small">
            <input type="checkbox" checked={also} disabled={!online} onChange={(ev) => setAlso(ev.target.checked)} />
            <span>AUCH IM WORKOUT SPEICHERN{!online ? ' · NUR MIT VERBINDUNG' : ''}</span>
          </label>
        )}
        <button className="btn btn-paper btn-xl" onClick={save} disabled={busy || errors.length > 0 || (!session && !online)}>
          {session ? (also ? 'ÜBERNEHMEN UND SPEICHERN' : 'FÜR DIESE EINHEIT ÜBERNEHMEN') : online ? 'SPEICHERN' : 'SPEICHERN NUR MIT VERBINDUNG'}
        </button>
      </div>
    </div>
  );
}

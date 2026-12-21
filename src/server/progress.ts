// Fortschritt je Übung (für den Monatsplan in Claude): Sätze, Wiederholungen, Gewicht und Zeit aus dem Verlauf.
// Reine Rechnung in summarizeProgress (getestet); die Abfrage liest nur.
import type { Db } from './db.ts';

export interface ProgressRow {
  sessionId: number;
  startedAt: string;
  exercise: string;
  kind: string;
  reps: number | null;
  weight_kg: number | null;
  duration_s: number | null;
}

export interface SessionProgress {
  date: string;
  sets: number;
  bestReps: number | null;
  totalReps: number | null;
  maxWeightKg: number | null;
  totalDurationS: number | null;
}

export interface ExerciseProgress {
  exercise: string;
  sessions: SessionProgress[];
  first: SessionProgress | null;
  last: SessionProgress | null;
}

/** Nur Arbeitssätze zählen, keine Pausen und Runden-Marker. */
const WORK_KINDS = new Set(['set', 'station', 'step']);

export function summarizeProgress(rows: ProgressRow[]): ExerciseProgress[] {
  const byEx = new Map<string, Map<number, { startedAt: string; rows: ProgressRow[] }>>();
  for (const r of rows) {
    if (!WORK_KINDS.has(r.kind)) continue;
    let sessions = byEx.get(r.exercise);
    if (!sessions) byEx.set(r.exercise, (sessions = new Map()));
    let s = sessions.get(r.sessionId);
    if (!s) sessions.set(r.sessionId, (s = { startedAt: r.startedAt, rows: [] }));
    s.rows.push(r);
  }
  const out: ExerciseProgress[] = [];
  for (const [exercise, sessions] of byEx) {
    const list: SessionProgress[] = [...sessions.values()]
      .sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1))
      .map(({ startedAt, rows: rs }) => {
        const reps = rs.map((r) => r.reps).filter((x): x is number => x != null);
        const weights = rs.map((r) => r.weight_kg).filter((x): x is number => x != null);
        const durs = rs.map((r) => r.duration_s).filter((x): x is number => x != null);
        return {
          date: startedAt.slice(0, 10),
          sets: rs.length,
          bestReps: reps.length ? Math.max(...reps) : null,
          totalReps: reps.length ? reps.reduce((a, b) => a + b, 0) : null,
          maxWeightKg: weights.length ? Math.max(...weights) : null,
          totalDurationS: durs.length ? Math.round(durs.reduce((a, b) => a + b, 0)) : null,
        };
      });
    out.push({ exercise, sessions: list, first: list[0] ?? null, last: list[list.length - 1] ?? null });
  }
  return out.sort((a, b) => a.exercise.localeCompare(b.exercise, 'de'));
}

/** Verlauf aus der Datenbank: Sitzungen seit `sinceIso`, Übungsname aus dem Workout-Snapshot (Label oder verknüpfte Übung). */
export function progressRows(db: Db, sinceIso: string): ProgressRow[] {
  const exNames = new Map((db.prepare('SELECT id, name FROM exercises').all() as { id: number; name: string }[]).map((e) => [e.id, e.name]));
  const rows = db.prepare(`SELECT s.id AS sessionId, s.started_at AS startedAt, s.workout_snapshot AS snap,
      e.item_position AS pos, e.kind, e.reps, e.weight_kg, e.duration_s
    FROM session_entries e JOIN sessions s ON s.id = e.session_id
    WHERE s.finished_at IS NOT NULL AND s.started_at >= ? AND e.item_position IS NOT NULL
    ORDER BY s.started_at`).all(sinceIso) as any[];
  const out: ProgressRow[] = [];
  for (const r of rows) {
    let items: { position: number; label: string | null; exercise_id: number | null }[] = [];
    try { items = JSON.parse(r.snap)?.items ?? []; } catch { /* kaputter Snapshot: Zeile übergehen */ }
    const item = items.find((i) => i.position === r.pos);
    const exercise = item ? (item.label ?? (item.exercise_id != null ? exNames.get(item.exercise_id) : undefined)) : undefined;
    if (!exercise) continue;
    out.push({ sessionId: r.sessionId, startedAt: r.startedAt, exercise, kind: r.kind, reps: r.reps, weight_kg: r.weight_kg, duration_s: r.duration_s });
  }
  return out;
}

// Import/Export im Austauschformat (src/shared/transfer.ts) und Pläne.
// Import legt alles als Entwurf an (Workouts draft, Pläne draft). Pläne werden nach Datum aktiv bzw. pausiert (applyPlanDates); nichts wird überschrieben oder gelöscht.
import type { Db } from './db.ts';
import { loadBootstrap } from './service.ts';
import { TRANSFER_VERSION, validateTransfer, type TransferPayload, type TransferResult } from '../shared/transfer.ts';
import type { Source } from '../shared/types.ts';

const key = (s: string) => s.trim().toLocaleLowerCase('de');
const names = (db: Db, table: 'exercises' | 'equipment' | 'workouts' | 'plans') =>
  (db.prepare(`SELECT name FROM ${table}${table === 'workouts' ? ' WHERE deleted_at IS NULL' : ''}`).all() as { name: string }[]).map((r) => r.name);

export function checkTransfer(db: Db, raw: unknown): TransferResult {
  return validateTransfer(raw, { exercises: names(db, 'exercises'), equipment: names(db, 'equipment'), workouts: names(db, 'workouts'), plans: names(db, 'plans') });
}

export function importTransfer(db: Db, raw: unknown, source: Source): TransferResult & { created?: { exercises: number; workouts: number; plans: number } } {
  const r = checkTransfer(db, raw);
  if (!r.ok) return r;
  const { exercises, workouts, plans } = r.payload;
  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    const eqId = new Map((db.prepare('SELECT id, name FROM equipment').all() as { id: number; name: string }[]).map((e) => [key(e.name), e.id]));
    const insEx = db.prepare('INSERT INTO exercises (name, location, is_unilateral, cues, common_mistakes, summary) VALUES (?, ?, ?, ?, ?, ?)');
    const link = db.prepare('INSERT OR IGNORE INTO exercise_equipment (exercise_id, equipment_id) VALUES (?, ?)');
    for (const x of exercises) {
      const id = Number(insEx.run(x.name, x.location, x.unilateral ? 1 : 0, JSON.stringify(x.cues ?? []), JSON.stringify(x.mistakes ?? []), x.summary ?? null).lastInsertRowid);
      for (const e of x.equipment ?? []) link.run(id, eqId.get(key(e))!);
    }
    const exId = new Map((db.prepare('SELECT id, name FROM exercises').all() as { id: number; name: string }[]).map((e) => [key(e.name), e.id]));
    const insW = db.prepare(`INSERT INTO workouts (name, category, format, location, intensity, est_minutes, rounds, rest_between_rounds_s, status, source, created_at, hint, runs_on)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?)`);
    const insI = db.prepare(`INSERT INTO workout_items (workout_id, position, block, exercise_id, label, sets, reps, duration_s, distance_m, target_weight_kg, target_zone, rest_s, note)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const w of workouts) {
      const wid = Number(insW.run(w.name, w.category, w.format, w.location, w.intensity, w.est_minutes, w.rounds ?? null, w.rest_between_rounds_s ?? null,
        source, now, w.hint ?? null, w.runs_on ?? null).lastInsertRowid);
      w.items.forEach((it, i) => insI.run(wid, i + 1, it.block ?? 'A', it.exercise ? exId.get(key(it.exercise))! : null, it.label ?? null,
        it.sets ?? null, it.reps ?? null, it.duration_s ?? null, it.distance_m ?? null, it.target_weight_kg ?? null, it.target_zone ?? null, it.rest_s ?? null, it.note ?? null));
    }
    const wId = new Map((db.prepare('SELECT id, name FROM workouts WHERE deleted_at IS NULL').all() as { id: number; name: string }[]).map((w) => [key(w.name), w.id]));
    const insP = db.prepare("INSERT INTO plans (name, valid_from, valid_to, status) VALUES (?, ?, ?, 'draft')");
    const insPW = db.prepare('INSERT OR IGNORE INTO plan_workouts (plan_id, workout_id) VALUES (?, ?)');
    for (const p of plans) {
      const pid = Number(insP.run(p.name, p.valid_from ?? null, p.valid_to ?? null).lastInsertRowid);
      for (const n of p.workouts) insPW.run(pid, wId.get(key(n))!);
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return { ...r, created: { exercises: exercises.length, workouts: workouts.length, plans: plans.length } };
}

/** Alles im Austauschformat: Übungen (mit Gerätenamen), Workouts (mit Status), Pläne. Re-Import ergibt dieselben Workouts. */
export function exportTransfer(db: Db): TransferPayload & { exported_at: string; status: Record<string, string> } {
  const b = loadBootstrap(db);
  const eqName = new Map(b.equipment.map((e) => [e.id, e.name]));
  const exName = new Map(b.exercises.map((e) => [e.id, e.name]));
  return {
    version: TRANSFER_VERSION,
    exported_at: new Date().toISOString(),
    exercises: b.exercises.map((x) => ({
      name: x.name, location: x.location, summary: x.summary, cues: x.cues, mistakes: x.common_mistakes,
      equipment: x.equipment_ids.map((id) => eqName.get(id)!).filter(Boolean), unilateral: x.is_unilateral,
    })),
    workouts: b.workouts.map((w) => ({
      name: w.name, category: w.category, format: w.format, location: w.location, intensity: w.intensity, est_minutes: w.est_minutes,
      rounds: w.rounds, rest_between_rounds_s: w.rest_between_rounds_s, hint: w.hint, runs_on: w.runs_on,
      items: w.items.map((it) => ({
        exercise: it.exercise_id != null ? exName.get(it.exercise_id) ?? null : null, label: it.label, block: it.block,
        sets: it.sets, reps: it.reps, duration_s: it.duration_s, distance_m: it.distance_m, target_weight_kg: it.target_weight_kg,
        target_zone: it.target_zone, rest_s: it.rest_s, note: it.note,
      })),
    })),
    plans: listPlans(db).map((p) => ({ name: p.name, valid_from: p.valid_from, valid_to: p.valid_to, workouts: p.workouts.map((w) => w.name) })),
    status: Object.fromEntries(b.workouts.map((w) => [w.name, w.status])),
  };
}

export interface PlanItemView {
  position: number; block: string; exercise: string | null; label: string | null; sets: number | null; reps: number | null;
  duration_s: number | null; distance_m: number | null; rest_s: number | null; target_zone: string | null;
}
export interface PlanView { id: number; name: string; valid_from: string | null; valid_to: string | null; status: string;
  workouts: { id: number; name: string; status: string; items: PlanItemView[] }[] }

export function listPlans(db: Db): PlanView[] {
  const plans = db.prepare('SELECT * FROM plans ORDER BY COALESCE(valid_from, \'9999\') DESC, id DESC').all() as any[];
  const pw = db.prepare('SELECT w.id, w.name, w.status FROM plan_workouts pw JOIN workouts w ON w.id = pw.workout_id WHERE pw.plan_id = ? AND w.deleted_at IS NULL ORDER BY w.name');
  const items = db.prepare(`SELECT wi.position, wi.block, e.name AS exercise, wi.label, wi.sets, wi.reps, wi.duration_s, wi.distance_m, wi.rest_s, wi.target_zone
    FROM workout_items wi LEFT JOIN exercises e ON e.id = wi.exercise_id WHERE wi.workout_id = ? ORDER BY wi.position`);
  return plans.map((p) => ({
    id: p.id, name: p.name, valid_from: p.valid_from, valid_to: p.valid_to, status: p.status,
    workouts: (pw.all(p.id) as any[]).map((w) => ({ ...w, items: items.all(w.id) as unknown as PlanItemView[] })),
  }));
}

/**
 * Pläne nach Datum: Entwurf mit Beginn heute oder früher wird aktiv (mit seinen Workouts), aktiver Plan mit Ende vor heute
 * wird pausiert. Von Hand pausierte Pläne bleiben, wie sie sind. Idempotent; läuft bei jedem Laden der App.
 * Gibt die Anzahl der Änderungen zurück.
 */
export function applyPlanDates(db: Db, today: string): number {
  const due = db.prepare("SELECT id FROM plans WHERE status = 'draft' AND valid_from IS NOT NULL AND valid_from <= ? AND (valid_to IS NULL OR valid_to >= ?)").all(today, today) as { id: number }[];
  const ended = db.prepare("SELECT id FROM plans WHERE status = 'active' AND valid_to IS NOT NULL AND valid_to < ?").all(today) as { id: number }[];
  for (const p of due) setPlanStatus(db, p.id, 'active');
  for (const p of ended) setPlanStatus(db, p.id, 'paused');
  return due.length + ended.length;
}

/** Plan aktivieren: Plan und seine Workouts werden aktiv. Pausieren: nur der Plan, die Workouts bleiben, wie sie sind. */
export function setPlanStatus(db: Db, id: number, status: 'active' | 'paused'): boolean {
  db.exec('BEGIN');
  try {
    const r = db.prepare('UPDATE plans SET status = ? WHERE id = ?').run(status, id);
    if (r.changes === 0) { db.exec('ROLLBACK'); return false; }
    if (status === 'active') {
      db.prepare("UPDATE workouts SET status = 'active' WHERE id IN (SELECT workout_id FROM plan_workouts WHERE plan_id = ?)").run(id);
    }
    db.exec('COMMIT');
    return true;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

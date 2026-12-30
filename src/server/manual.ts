// Manuell erfasste Einheiten: anlegen, ändern, löschen (App und Coach-Chat über den MCP).
import type { Db } from './db.ts';
import { validateManual, type ManualInput, type ManualKind } from '../shared/manual.ts';

export interface ManualRow extends ManualInput { id: number; created_at: string; updated_at: string }

export function listManual(db: Db, days = 60, now = new Date()): ManualRow[] {
  const since = new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);
  return db.prepare('SELECT id, date, kind, minutes, rpe, note, created_at, updated_at FROM manual_activities WHERE date >= ? ORDER BY date DESC, id DESC')
    .all(since) as unknown as ManualRow[];
}

export function getManual(db: Db, id: number): ManualRow | null {
  return (db.prepare('SELECT id, date, kind, minutes, rpe, note, created_at, updated_at FROM manual_activities WHERE id = ?').get(id) as unknown as ManualRow) ?? null;
}

/** Neue Einheit. Fehler → Liste; sonst die ID. */
export function createManual(db: Db, input: Partial<ManualInput>, now = new Date()): { ok: true; id: number } | { ok: false; errors: string[] } {
  const errors = validateManual(input, false);
  if (errors.length) return { ok: false, errors };
  const ts = now.toISOString();
  const r = db.prepare('INSERT INTO manual_activities (date, kind, minutes, rpe, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(input.date!, input.kind as ManualKind, input.minutes!, input.rpe ?? null, input.note?.trim() || null, ts, ts);
  return { ok: true, id: Number(r.lastInsertRowid) };
}

/** Teil-Update: nur gesetzte Felder ändern. rpe: null löscht die Anstrengung. */
export function updateManual(db: Db, id: number, patch: Partial<ManualInput>, now = new Date()): { ok: true } | { ok: false; errors: string[]; notFound?: boolean } {
  const cur = getManual(db, id);
  if (!cur) return { ok: false, errors: ['Keine manuelle Einheit mit dieser ID.'], notFound: true };
  const errors = validateManual(patch, true);
  if (errors.length) return { ok: false, errors };
  const next = { ...cur, ...patch, note: patch.note === undefined ? cur.note : (patch.note?.trim() || null) };
  db.prepare('UPDATE manual_activities SET date = ?, kind = ?, minutes = ?, rpe = ?, note = ?, updated_at = ? WHERE id = ?')
    .run(next.date, next.kind, next.minutes, next.rpe ?? null, next.note, now.toISOString(), id);
  return { ok: true };
}

export function deleteManual(db: Db, id: number): boolean {
  return db.prepare('DELETE FROM manual_activities WHERE id = ?').run(id).changes > 0;
}


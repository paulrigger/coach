// Trainingsdaten auf dem Gerät. Jeder Eintrag wird zuerst lokal gespeichert, danach idempotent synchronisiert.
import type { SessionEntry, SessionPayload, Workout } from '../../../src/shared/types.ts';
import { api } from './api.ts';
import { sessions as store } from './idb.ts';
import { uuid } from './util.ts';

export interface Progress {
  /** Circuit/Geführt: aktueller Index in der Schrittliste. */
  index: number;
  /** Flow/Zirkel: aktuelle Runde (1-basiert). */
  round: number;
  /** Beginn der aktuellen Runde bzw. Station (ms). */
  stepStartMs: number;
  /** Geführt: bereits gelaufene Zeit im aktuellen Schritt (s). */
  elapsedS: number;
  /** Geführt: Zeitpunkt, seit dem der Schritt läuft; null = pausiert. */
  runningSince: number | null;
  /** Pause zwischen Runden/Stationen. */
  restStartMs: number | null;
  restEndMs: number | null;
  /** Strength: Pause nach einem Satz. */
  setRestEndMs: number | null;
  kbWeight: number | null;
}

export interface SessionRecord extends SessionPayload {
  synced: boolean;
  progress: Progress;
}

export function newSession(w: Workout, kbWeight: number | null, now = Date.now()): SessionRecord {
  return {
    uuid: uuid(),
    workout_id: w.id,
    workout_snapshot: w,
    started_at: new Date(now).toISOString(),
    finished_at: null,
    rpe: null,
    rating: null,
    stars: null,
    note: null,
    entries: [],
    synced: false,
    progress: {
      index: 0, round: 1, stepStartMs: now, elapsedS: 0, runningSince: now,
      restStartMs: null, restEndMs: null, setRestEndMs: null, kbWeight,
    },
  };
}

export function addEntry(rec: SessionRecord, e: Omit<SessionEntry, 'uuid' | 'completed_at'> & { at?: number }): SessionEntry {
  const entry: SessionEntry = {
    uuid: uuid(),
    item_position: e.item_position,
    round_or_set: e.round_or_set,
    kind: e.kind,
    reps: e.reps,
    weight_kg: e.weight_kg,
    duration_s: e.duration_s,
    completed_at: new Date(e.at ?? Date.now()).toISOString(),
  };
  rec.entries.push(entry);
  return entry;
}

export const saveRec = (rec: SessionRecord) => store.put(rec);

export async function activeSessions(): Promise<SessionRecord[]> {
  return (await store.all()).filter((s) => s.finished_at === null);
}

export async function finishRec(rec: SessionRecord, fin: { rpe: number | null; rating: 'up' | 'down' | null; stars: number | null; note: string | null }) {
  rec.finished_at = new Date().toISOString();
  rec.rpe = fin.rpe;
  rec.rating = fin.rating;
  rec.stars = fin.stars;
  rec.note = fin.note?.trim() ? fin.note.trim() : null;
  rec.synced = false;
  await store.put(rec);
}

export const discardRec = (uuid: string) => store.delete(uuid);

/** Sendet alle beendeten, noch nicht übertragenen Einheiten. Wiederholen ist gefahrlos (uuid-Schlüssel). */
export async function flushSync(): Promise<number> {
  const pending = (await store.all()).filter((s) => s.finished_at !== null && !s.synced);
  if (pending.length === 0) return 0;
  const payload: SessionPayload[] = pending.map(({ synced: _s, progress: _p, ...rest }) => rest);
  try {
    await api.syncSessions(payload);
  } catch {
    return 0;
  }
  for (const s of pending) await store.put({ ...s, synced: true });
  return pending.length;
}

/** Letzte abgeschlossene Einheit dieses Workouts auf dem Gerät: Werte für Vorausfüllen. */
export async function lastEntriesFor(workoutId: number): Promise<SessionEntry[]> {
  const done = (await store.all())
    .filter((s) => s.workout_id === workoutId && s.finished_at !== null)
    .sort((a, b) => (a.finished_at! < b.finished_at! ? 1 : -1));
  return done[0]?.entries ?? [];
}

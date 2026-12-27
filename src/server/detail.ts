// Detailansicht einer Einheit aus der Datenbank: Einträge, Workout-Snapshot und die verknüpfte Uhr-Aktivität.
import type { Db } from './db.ts';
import { groupRounds, totalsOf, type DetailEntry, type SessionDetail, type GarminInfo } from '../shared/detail.ts';
import { targetText } from '../shared/format.ts';

const parseJson = <T>(s: string, fallback: T): T => { try { return JSON.parse(s) as T; } catch { return fallback; } };

export function loadSessionDetail(db: Db, uuid: string): SessionDetail | null {
  const s = db.prepare(`SELECT s.id, s.uuid, s.workout_snapshot, s.started_at, s.finished_at, s.rpe, s.stars, s.note, s.garmin_activity_id
    FROM sessions s WHERE s.uuid = ?`).get(uuid) as any;
  if (!s) return null;
  const snap = parseJson<any>(s.workout_snapshot, {});
  const exNames = new Map<number, string>(
    (db.prepare('SELECT id, name FROM exercises').all() as { id: number; name: string }[]).map((r) => [r.id, r.name]),
  );
  const items = new Map<number, { name: string; target: string | null }>();
  for (const it of (snap.items ?? []) as { position: number; label: string | null; exercise_id: number | null; reps: number | null; duration_s: number | null; distance_m: number | null }[]) {
    const name = it.label ?? (it.exercise_id != null ? exNames.get(it.exercise_id) ?? 'Übung' : 'Übung');
    items.set(it.position, { name, target: targetText({ reps: it.reps, durationS: it.duration_s, distanceM: it.distance_m }) || null });
  }
  const entries = db.prepare(`SELECT item_position, round_or_set, kind, reps, weight_kg, duration_s, completed_at
    FROM session_entries WHERE session_id = ? ORDER BY id`).all(s.id) as unknown as DetailEntry[];
  const rounds = groupRounds(entries, (pos) => (pos != null ? items.get(pos) ?? { name: 'Übung', target: null } : { name: 'Übung', target: null }));

  let garmin: GarminInfo | null = null;
  if (s.garmin_activity_id) {
    const g = db.prepare('SELECT id, type, name, start, duration_s, avg_hr, max_hr, raw_json FROM garmin_activities WHERE id = ?')
      .get(s.garmin_activity_id) as any;
    if (g) {
      const raw = parseJson<any>(g.raw_json, {});
      garmin = {
        name: g.name ?? null, type: g.type ?? null, start: g.start,
        durationS: g.duration_s ?? null, avgHr: g.avg_hr ?? null, maxHr: g.max_hr ?? null,
        calories: raw.calories ?? null, steps: raw.steps ?? null, distanceM: raw.distance_meters ?? null,
      };
    }
  }

  return {
    uuid: s.uuid,
    name: snap.name ?? 'Training',
    category: snap.category ?? '',
    format: snap.format ?? '',
    started_at: s.started_at,
    finished_at: s.finished_at,
    rpe: s.rpe ?? null,
    stars: s.stars ?? null,
    note: s.note ?? null,
    totals: totalsOf(rounds, s.started_at, s.finished_at),
    rounds,
    garmin,
  };
}

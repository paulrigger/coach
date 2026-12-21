import type { Db } from './db.ts';
import { outdoorCheck, type WeatherNow } from '../shared/weather.ts';
import { dailyLimit, isHardSession, reasonSentence, type DayInputs, type DayLimit } from '../shared/rules.ts';
import { pickCards, type Card, type Candidate } from '../shared/pick.ts';
import { carryKey, isOutdoor, usableEquipment, workoutFits } from '../shared/place.ts';
import type { Bootstrap, DayLocation, Equipment, Exercise, LoadFocus, SessionPayload, Workout, WorkoutItem } from '../shared/types.ts';

const parseJson = <T>(s: string, fallback: T): T => { try { return JSON.parse(s) as T; } catch { return fallback; } };

export function loadBootstrap(db: Db): Bootstrap {
  const equipment: Equipment[] = (db.prepare('SELECT * FROM equipment ORDER BY id').all() as any[]).map((r) => ({
    id: r.id, name: r.name, category: r.category, location: r.location,
    weights_kg: parseJson<number[]>(r.weights_kg, []), active: r.active === 1, portable: r.portable === null || r.portable === undefined ? null : r.portable === 1,
  }));
  const exEq = new Map<number, number[]>();
  for (const r of db.prepare('SELECT exercise_id, equipment_id FROM exercise_equipment').all() as any[]) {
    exEq.set(r.exercise_id, [...(exEq.get(r.exercise_id) ?? []), r.equipment_id]);
  }
  const exercises: Exercise[] = (db.prepare('SELECT * FROM exercises ORDER BY id').all() as any[]).map((r) => ({
    id: r.id, name: r.name, location: r.location, is_unilateral: r.is_unilateral === 1,
    cues: parseJson(r.cues, []), common_mistakes: parseJson(r.common_mistakes, []),
    video_url: r.video_url, video_checked_at: r.video_checked_at, summary: r.summary ?? null, equipment_ids: exEq.get(r.id) ?? [],
  }));
  const exById = new Map(exercises.map((e) => [e.id, e]));

  const itemsByWorkout = new Map<number, WorkoutItem[]>();
  for (const r of db.prepare('SELECT * FROM workout_items ORDER BY workout_id, position').all() as any[]) {
    const list = itemsByWorkout.get(r.workout_id) ?? [];
    list.push({
      id: r.id, position: r.position, block: r.block, exercise_id: r.exercise_id, label: r.label,
      sets: r.sets, reps: r.reps, duration_s: r.duration_s, distance_m: r.distance_m,
      target_weight_kg: r.target_weight_kg, target_zone: r.target_zone, rest_s: r.rest_s, note: r.note,
    });
    itemsByWorkout.set(r.workout_id, list);
  }
  const workouts: Workout[] = (db.prepare('SELECT * FROM workouts WHERE deleted_at IS NULL ORDER BY id').all() as any[]).map((r) => {
    const items = itemsByWorkout.get(r.id) ?? [];
    const eq = new Set<number>();
    for (const it of items) if (it.exercise_id !== null) for (const e of exById.get(it.exercise_id)?.equipment_ids ?? []) eq.add(e);
    return {
      id: r.id, name: r.name, category: r.category, format: r.format, location: r.location, intensity: r.intensity,
      est_minutes: r.est_minutes, rounds: r.rounds, rest_between_rounds_s: r.rest_between_rounds_s,
      status: r.status, source: r.source, hint: r.hint ?? null, runs_on: r.runs_on ?? null, created_at: r.created_at, items, equipment_ids: [...eq].sort((a, b) => a - b),
    };
  });
  return { equipment, exercises, workouts };
}

export function vienna(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Vienna', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}


export interface SuggestionResponse {
  date: string;
  location: DayLocation;
  level: DayLimit['maxLevel'];
  reason: string;
  garmin: { available: boolean; ageH: number | null; stale: boolean; readiness: number | null; sleepScore: number | null; recoveryTimeH: number | null; load: LoadFocus[] | null };
  flags: string[];
  cards: (Card & { workout: Workout | null })[];
  cached: boolean;
}

export function suggestions(db: Db, opts: { location: DayLocation; carry?: number[]; reroll?: boolean; now?: Date; rng?: () => number; weather?: WeatherNow | null }): SuggestionResponse {
  const now = opts.now ?? new Date();
  const date = vienna(now);
  const { location } = opts;
  // Draußen: Ort „unterwegs“ braucht passendes Wetter und Tageslicht für die Dauer der Einheit.
  const outdoorFor = (minutes: number) => outdoorCheck(opts.weather ?? null, now.getTime(), minutes).ok;
  const weatherOk = outdoorFor(30);
  const boot = loadBootstrap(db);
  // Zuhause ist alles da, unterwegs nur das Mitgebrachte (Dabei-Auswahl).
  const carry = opts.carry ?? [];
  const usable = usableEquipment(boot.equipment, location, carry);
  const carried = carryKey(location, carry);

  const inputs = dayInputs(db, now);
  const limit = dailyLimit(inputs);
  const reason = reasonSentence(limit);
  const garmin = {
    available: inputs.garminAgeH !== null, ageH: inputs.garminAgeH, stale: limit.flags.includes('stale'),
    readiness: inputs.readiness, sleepScore: inputs.sleepScore, recoveryTimeH: inputs.recoveryTimeH, load: inputs.loadBalance ?? null,
  };

  // Vorschlag bleibt über den Tag stabil, außer „Andere Vorschläge“.
  const existing = db.prepare('SELECT * FROM daily_suggestions WHERE date = ? AND location = ? ORDER BY rank').all(date, location) as any[];
  const byId = new Map(boot.workouts.map((w) => [w.id, w]));
  // Stabil über den Tag, außer Level oder Garmin-Verfügbarkeit ändern sich (dann neu wählen, Begründung immer aktuell).
  const stored = existing.length > 0 ? parseJson<any>(existing[0].inputs_json, {}) : null;
  const stale = stored === null || stored.level !== limit.maxLevel || (stored.garminAgeH == null) !== (inputs.garminAgeH == null)
    || Boolean(stored.focus) !== limit.focusHighAerobic || Boolean(stored.weatherOk) !== weatherOk
    || (stored.carry ?? '') !== carried;
  if (existing.length > 0 && !opts.reroll && !stale) {
    const cards = existing.map((r) => ({
      ...candidateOf(byId.get(r.workout_id)!, lastDoneMap(db)),
      highlighted: r.is_highlighted === 1,
      tooHard: !allowedLevel(byId.get(r.workout_id)!.intensity, limit.maxLevel),
      workout: byId.get(r.workout_id) ?? null,
    }));
    return { date, location, level: limit.maxLevel, reason, garmin, flags: limit.flags, cards, cached: true };
  }

  const lastDone = lastDoneMap(db);
  const lastSessionWorkout = (db.prepare('SELECT workout_id FROM sessions WHERE finished_at IS NOT NULL ORDER BY finished_at DESC LIMIT 1').get() as any)?.workout_id ?? null;
  const shown = new Set(existing.map((r) => r.workout_id));
  const pool: Candidate[] = boot.workouts
    .filter((w) => w.status === 'active' && workoutFits(w, location, usable) && (!isOutdoor(w) || outdoorFor(w.est_minutes)))
    .map((w) => candidateOf(w, lastDone));
  // Beim Würfeln die bisherigen Karten meiden, solange genug übrig bleibt.
  const fresh = pool.filter((c) => !shown.has(c.id));
  const usePool = opts.reroll && fresh.length >= 3 ? fresh : pool;

  const { cards: picked, highlightId } = pickCards(usePool, limit.maxLevel, {
    focusHighAerobic: limit.focusHighAerobic,
    excludeId: lastSessionWorkout, rng: opts.rng,
  });

  const createdAt = now.toISOString();
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM daily_suggestions WHERE date = ? AND location = ?').run(date, location);
    const ins = db.prepare('INSERT INTO daily_suggestions (date, location, workout_id, rank, is_highlighted, reason, inputs_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    picked.forEach((c, i) => ins.run(date, location, c.id, i + 1, c.highlighted ? 1 : 0, reason, JSON.stringify({ ...inputs, level: limit.maxLevel, focus: limit.focusHighAerobic, weatherOk, carry: carried }), createdAt));
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }

  return {
    date, location, level: limit.maxLevel, reason, garmin, flags: limit.flags, cached: false,
    cards: picked.map((c) => ({ ...c, workout: byId.get(c.id) ?? null })),
  };
}

function allowedLevel(i: Workout['intensity'], max: DayLimit['maxLevel']) {
  const order = ['pause', 'easy', 'moderate', 'hard'];
  return order.indexOf(i) <= order.indexOf(max);
}

function candidateOf(w: Workout, lastDone: Map<number, number>): Candidate {
  return { id: w.id, category: w.category, intensity: w.intensity, lastDoneMs: lastDone.get(w.id) ?? null };
}

function lastDoneMap(db: Db): Map<number, number> {
  const m = new Map<number, number>();
  for (const r of db.prepare('SELECT workout_id, MAX(finished_at) AS t FROM sessions WHERE finished_at IS NOT NULL GROUP BY workout_id').all() as any[]) {
    m.set(r.workout_id, Date.parse(r.t));
  }
  return m;
}

/** Tagesdaten für die Regeln. Garmin-Tabellen sind ab Phase 2 gefüllt; bis dahin fehlen sie. */
export function dayInputs(db: Db, now: Date): DayInputs {
  const g = db.prepare('SELECT * FROM garmin_daily ORDER BY date DESC LIMIT 1').get() as any;
  const garminAgeH = g ? (now.getTime() - Date.parse(g.fetched_at)) / 3600_000 : null;
  const hard = db.prepare('SELECT finished_at, rpe FROM sessions WHERE finished_at IS NOT NULL ORDER BY finished_at DESC LIMIT 20').all() as any[];
  const lastHard = hard.find((s) => isHardSession({ rpe: s.rpe }));
  const lastHardHoursAgo = lastHard ? (now.getTime() - Date.parse(lastHard.finished_at)) / 3600_000 : null;
  return {
    readiness: g?.readiness ?? null,
    sleepScore: g?.sleep_score ?? null,
    recoveryTimeH: g?.recovery_time_h ?? null,
    garminAgeH,
    lastHardHoursAgo,
    loadBalance: g?.load_json ? parseJson<LoadFocus[] | null>(g.load_json, null) : null,
  };
}

/** Idempotenter Upsert: wiederholtes Senden erzeugt keine Duplikate (uuid als Schlüssel). */
export function syncSessions(db: Db, sessions: SessionPayload[]): { sessions: number; entries: number } {
  let entries = 0;
  db.exec('BEGIN');
  try {
    const upsert = db.prepare(`INSERT INTO sessions (uuid, workout_id, workout_snapshot, started_at, finished_at, rpe, rating, note)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(uuid) DO UPDATE SET finished_at = excluded.finished_at, rpe = excluded.rpe, rating = excluded.rating, note = excluded.note`);
    const sid = db.prepare('SELECT id FROM sessions WHERE uuid = ?');
    const insE = db.prepare(`INSERT OR IGNORE INTO session_entries (uuid, session_id, item_position, round_or_set, kind, reps, weight_kg, duration_s, completed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const s of sessions) {
      upsert.run(s.uuid, s.workout_id, JSON.stringify(s.workout_snapshot), s.started_at, s.finished_at, s.rpe, s.rating, s.note);
      const id = (sid.get(s.uuid) as any).id as number;
      for (const e of s.entries) {
        const r = insE.run(e.uuid, id, e.item_position, e.round_or_set, e.kind, e.reps, e.weight_kg, e.duration_s, e.completed_at);
        entries += Number(r.changes);
      }
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return { sessions: sessions.length, entries };
}

export function listSessions(db: Db, limit = 100) {
  return db.prepare(`SELECT s.uuid, s.workout_id, s.workout_snapshot, s.started_at, s.finished_at, s.rpe, s.rating, s.note,
      (SELECT COUNT(*) FROM session_entries e WHERE e.session_id = s.id) AS entry_count
    FROM sessions s ORDER BY s.started_at DESC LIMIT ?`).all(limit).map((r: any) => ({ ...r, workout_snapshot: parseJson(r.workout_snapshot, null) }));
}

/** Einträge der letzten abgeschlossenen Einheit eines Workouts (für vorausgefüllte Werte). */
export function lastEntries(db: Db, workoutId: number) {
  const s = db.prepare('SELECT id FROM sessions WHERE workout_id = ? AND finished_at IS NOT NULL ORDER BY finished_at DESC LIMIT 1').get(workoutId) as any;
  if (!s) return [];
  return db.prepare('SELECT item_position, round_or_set, kind, reps, weight_kg, duration_s FROM session_entries WHERE session_id = ?').all(s.id);
}

/** Workout löschen: verschwindet aus Workouts, Vorschlägen, Plänen, Export und MCP. Die Zeile bleibt unsichtbar erhalten,
 *  damit Verlauf und noch nicht synchronisierte Trainings vom iPhone weiter darauf verweisen können. false = nicht gefunden. */
export function deleteWorkout(db: Db, id: number, now = new Date()): boolean {
  db.exec('BEGIN');
  try {
    const r = db.prepare("UPDATE workouts SET deleted_at = ?, status = 'paused' WHERE id = ? AND deleted_at IS NULL").run(now.toISOString(), id);
    if (r.changes === 0) { db.exec('ROLLBACK'); return false; }
    db.prepare('DELETE FROM plan_workouts WHERE workout_id = ?').run(id);
    // Tagesvorschläge, in denen es vorkommt, neu würfeln lassen
    db.prepare('DELETE FROM daily_suggestions WHERE (date, location) IN (SELECT date, location FROM daily_suggestions WHERE workout_id = ?)').run(id);
    db.exec('COMMIT');
    return true;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

import type { Db } from './db.ts';
import { outdoorCheck, type WeatherNow } from '../shared/weather.ts';
import { dailyLimit, isHardSession, reasonSentence, type DayInputs, type DayLimit } from '../shared/rules.ts';
import { pickCards, type Card, type Candidate } from '../shared/pick.ts';
import { carryKey, isOutdoor, usableEquipment, workoutFits } from '../shared/place.ts';
import { activityLabel, garminStartMs, hoursSinceLastHard, rotationKey, type HardEvent } from '../shared/activity.ts';
import { isEditable, validateEdit, type WorkoutEdit } from '../shared/edit.ts';
import { estimateMinutes } from '../shared/structure.ts';
import type { Bootstrap, DayLocation, Equipment, Exercise, LoadFocus, SessionPayload, Workout, WorkoutItem } from '../shared/types.ts';
import { MANUAL_CAT, MANUAL_LABEL, type ManualKind } from '../shared/manual.ts';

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
  /** Heute schon erledigt (Coach-Trainings). Danach nur noch kleinere Vorschläge: nach hart höchstens locker, sonst höchstens mittel. */
  done: DoneToday[];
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
  const done = doneToday(db, now);
  const limit = afterDone(dailyLimit(inputs), done);
  const reason = done.length ? `Heute schon trainiert: ${done.map((d) => d.name).join(', ')}. Jetzt nur noch ${done.some((d) => d.hard) ? 'locker' : 'höchstens mittel'}` : reasonSentence(limit);
  const garmin = {
    available: inputs.garminAgeH !== null, ageH: inputs.garminAgeH, stale: limit.flags.includes('stale'),
    readiness: inputs.readiness, sleepScore: inputs.sleepScore, recoveryTimeH: inputs.recoveryTimeH, load: inputs.loadBalance ?? null,
  };

  const doneKey = done.map((d) => d.uuid).join(',');
  // Vorschlag bleibt über den Tag stabil, außer „Andere Vorschläge“ oder ein neues Training ist erledigt.
  const existing = db.prepare('SELECT * FROM daily_suggestions WHERE date = ? AND location = ? ORDER BY rank').all(date, location) as any[];
  const byId = new Map(boot.workouts.map((w) => [w.id, w]));
  // Stabil über den Tag, außer Level oder Garmin-Verfügbarkeit ändern sich (dann neu wählen, Begründung immer aktuell).
  const stored = existing.length > 0 ? parseJson<any>(existing[0].inputs_json, {}) : null;
  const stale = stored === null || stored.level !== limit.maxLevel || (stored.garminAgeH == null) !== (inputs.garminAgeH == null)
    || Boolean(stored.focus) !== limit.focusHighAerobic || Boolean(stored.weatherOk) !== weatherOk
    || (stored.carry ?? '') !== carried || (stored.done ?? '') !== doneKey;
  if (existing.length > 0 && !opts.reroll && !stale) {
    const cards = existing.map((r) => ({
      ...candidateOf(byId.get(r.workout_id)!, lastDoneMap(db)),
      highlighted: r.is_highlighted === 1,
      tooHard: !allowedLevel(byId.get(r.workout_id)!.intensity, limit.maxLevel),
      workout: byId.get(r.workout_id) ?? null,
    }));
    return { date, location, level: limit.maxLevel, reason, garmin, flags: limit.flags, cards, cached: true, done };
  }

  const lastDone = lastDoneMap(db);
  const lastSessionWorkout = (db.prepare('SELECT workout_id FROM sessions WHERE finished_at IS NOT NULL ORDER BY finished_at DESC LIMIT 1').get() as any)?.workout_id ?? null;
  const shown = new Set(existing.map((r) => r.workout_id));
  const doneIds = new Set(done.map((d) => d.workout_id));
  const pool: Candidate[] = boot.workouts
    .filter((w) => w.status === 'active' && !doneIds.has(w.id) && workoutFits(w, location, usable) && (!isOutdoor(w) || outdoorFor(w.est_minutes)))
    .map((w) => candidateOf(w, lastDone));
  // Beim Würfeln die bisherigen Karten meiden, solange genug übrig bleibt.
  const fresh = pool.filter((c) => !shown.has(c.id));
  const usePool = opts.reroll && fresh.length >= 3 ? fresh : pool;

  // Nach einem Training heute: nur noch Passendes (keine „zu harten“ Karten zum Auffüllen), höchstens drei.
  const finalPool = done.length ? usePool.filter((c) => allowedLevel(c.intensity, limit.maxLevel)) : usePool;
  const { cards: picked, highlightId } = pickCards(finalPool, limit.maxLevel, {
    count: done.length ? 3 : undefined,
    focusHighAerobic: limit.focusHighAerobic,
    excludeId: lastSessionWorkout, rng: opts.rng,
  });

  const createdAt = now.toISOString();
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM daily_suggestions WHERE date = ? AND location = ?').run(date, location);
    const ins = db.prepare('INSERT INTO daily_suggestions (date, location, workout_id, rank, is_highlighted, reason, inputs_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    picked.forEach((c, i) => ins.run(date, location, c.id, i + 1, c.highlighted ? 1 : 0, reason, JSON.stringify({ ...inputs, level: limit.maxLevel, focus: limit.focusHighAerobic, weatherOk, carry: carried, done: doneKey }), createdAt));
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }

  return {
    date, location, level: limit.maxLevel, reason, garmin, flags: limit.flags, cached: false, done,
    cards: picked.map((c) => ({ ...c, workout: byId.get(c.id) ?? null })),
  };
}

/** Nach einem Training heute: Obergrenze senken (hart → locker, sonst → mittel). Garmin sieht Trainings ohne Uhr nicht, Coach schon. */
export function afterDone(limit: DayLimit, done: DoneToday[]): DayLimit {
  if (done.length === 0) return limit;
  const cap: DayLimit['maxLevel'] = done.some((d) => d.hard) ? 'easy' : 'moderate';
  const order = ['pause', 'easy', 'moderate', 'hard'] as const;
  const maxLevel = order[Math.min(order.indexOf(limit.maxLevel), order.indexOf(cap))];
  return { ...limit, maxLevel, focusHighAerobic: false, flags: [...limit.flags, 'done-today'] };
}

function allowedLevel(i: Workout['intensity'], max: DayLimit['maxLevel']) {
  const order = ['pause', 'easy', 'moderate', 'hard'];
  return order.indexOf(i) <= order.indexOf(max);
}

function candidateOf(w: Workout, lastDone: Map<number, number>): Candidate {
  return { id: w.id, category: w.category, intensity: w.intensity, lastDoneMs: lastDone.get(w.id) ?? null };
}

/** Uhr-Aktivitäten ohne Coach-Training (nicht einer Session zugeordnet), neueste zuerst. */
function garminOnly(db: Db, sinceMs: number) {
  return (db.prepare(`SELECT id, type, name, start, duration_s, avg_hr, max_hr FROM garmin_activities
      WHERE start IS NOT NULL AND id NOT IN (SELECT garmin_activity_id FROM sessions WHERE garmin_activity_id IS NOT NULL)`).all() as any[])
    .map((a) => ({ ...a, startMs: garminStartMs(a.start) }))
    .filter((a) => a.startMs >= sinceMs)
    .sort((a, b) => b.startMs - a.startMs);
}

/** Verlauf: Uhr-Aktivitäten ohne Coach-Training der letzten `days` Tage. */
export function listGarminOnly(db: Db, days = 60, now = new Date()) {
  return garminOnly(db, now.getTime() - days * 86_400_000).map((a) => ({
    id: a.id, type: a.type, label: activityLabel(a.type, a.name), name: a.name,
    started_at: new Date(a.startMs).toISOString(), duration_s: a.duration_s, avg_hr: a.avg_hr,
    hard: a.avg_hr != null && isHardSession({ rpe: null, avgHr: a.avg_hr }),
  }));
}

export function lastDoneMap(db: Db): Map<number, number> {
  const m = new Map<number, number>();
  for (const r of db.prepare('SELECT workout_id, MAX(finished_at) AS t FROM sessions WHERE finished_at IS NOT NULL GROUP BY workout_id').all() as any[]) {
    m.set(r.workout_id, Date.parse(r.t));
  }
  // Uhr-Aktivitäten zählen für Laufen und Ausfahrten (Rennrad/Gravel/MTB) als „erledigt“. Alltags-„cycling“ nicht.
  const targets = db.prepare(`SELECT DISTINCT w.id, w.runs_on, e.category FROM workouts w
      LEFT JOIN workout_items i ON i.workout_id = w.id LEFT JOIN exercise_equipment ee ON ee.exercise_id = i.exercise_id
      LEFT JOIN equipment e ON e.id = ee.equipment_id
      WHERE w.deleted_at IS NULL AND w.runs_on IN ('garmin', 'free')`).all() as { id: number; runs_on: string; category: string | null }[];
  const byKey = new Map<string, number[]>();
  for (const t of targets) {
    const k = t.runs_on === 'garmin' ? 'run' : t.category;
    if (k) byKey.set(k, [...(byKey.get(k) ?? []), t.id]);
  }
  for (const a of garminOnly(db, 0)) {
    const k = rotationKey(a.type);
    if (!k) continue;
    const end = a.startMs + (a.duration_s ?? 0) * 1000;
    for (const id of byKey.get(k) ?? []) if (!m.has(id) || m.get(id)! < end) m.set(id, end);
  }
  return m;
}

/** Tagesdaten für die Regeln. Garmin-Tabellen sind ab Phase 2 gefüllt; bis dahin fehlen sie. */
export function dayInputs(db: Db, now: Date): DayInputs {
  const g = db.prepare('SELECT * FROM garmin_daily ORDER BY date DESC LIMIT 1').get() as any;
  const garminAgeH = g ? (now.getTime() - Date.parse(g.fetched_at)) / 3600_000 : null;
  // Harte Einheit: Coach-Trainings (RPE, Ø-Puls der zugeordneten Garmin-Aktivität) und Uhr-Aktivitäten ohne Coach (Ø-Puls).
  const since = now.getTime() - 7 * 86_400_000;
  const coach = (db.prepare(`SELECT s.finished_at, s.rpe, g.avg_hr FROM sessions s LEFT JOIN garmin_activities g ON g.id = s.garmin_activity_id
      WHERE s.finished_at IS NOT NULL ORDER BY s.finished_at DESC LIMIT 50`).all() as any[])
    .map((s): HardEvent => ({ endMs: Date.parse(s.finished_at), rpe: s.rpe, avgHr: s.avg_hr ?? null }));
  const watch = garminOnly(db, since).map((a): HardEvent => ({ endMs: a.startMs + (a.duration_s ?? 0) * 1000, rpe: null, avgHr: a.avg_hr ?? null }));
  // Manuell eingetragene Einheiten zählen mit (Datum = Wiener Tag, Ende gegen Mittag angesetzt).
  const manual = (db.prepare('SELECT date, rpe FROM manual_activities WHERE date >= ?').all(vienna(new Date(since))) as any[])
    .map((m): HardEvent => ({ endMs: Date.parse(`${m.date}T12:00:00Z`), rpe: m.rpe ?? null, avgHr: null }));
  const lastHardHoursAgo = hoursSinceLastHard([...coach, ...watch, ...manual], now.getTime());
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
    const upsert = db.prepare(`INSERT INTO sessions (uuid, workout_id, workout_snapshot, started_at, finished_at, rpe, rating, stars, note)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(uuid) DO UPDATE SET finished_at = excluded.finished_at, rpe = excluded.rpe, rating = excluded.rating, stars = excluded.stars, note = excluded.note`);
    const sid = db.prepare('SELECT id FROM sessions WHERE uuid = ?');
    const insE = db.prepare(`INSERT OR IGNORE INTO session_entries (uuid, session_id, item_position, round_or_set, kind, reps, weight_kg, duration_s, completed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const s of sessions) {
      upsert.run(s.uuid, s.workout_id, JSON.stringify(s.workout_snapshot), s.started_at, s.finished_at, s.rpe, s.rating, s.stars ?? null, s.note);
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

/** Einheit aus dem Verlauf löschen (inkl. Satz-Einträge). false = nicht gefunden. Nur in der App, kein MCP-Werkzeug. */
export function deleteSession(db: Db, uuid: string): boolean {
  return db.prepare('DELETE FROM sessions WHERE uuid = ?').run(uuid).changes > 0;
}

export function listSessions(db: Db, limit = 100) {
  return db.prepare(`SELECT s.uuid, s.workout_id, s.workout_snapshot, s.started_at, s.finished_at, s.rpe, s.rating, s.stars, s.note,
      s.note_handled_at, s.note_result,
      (SELECT COUNT(*) FROM session_entries e WHERE e.session_id = s.id) AS entry_count,
      (SELECT avg_hr FROM garmin_activities g WHERE g.id = s.garmin_activity_id) AS avg_hr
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

/** Workout in der App ändern (Editor). Prüft mit validateEdit, ersetzt die Übungen, rechnet die Minuten neu.
 *  Verlauf bleibt unberührt (Einheiten haben ihre eigene Kopie). Fehler als Liste, leer = gespeichert. */
export function updateWorkoutContent(db: Db, id: number, e: WorkoutEdit, now = new Date()): { ok: boolean; errors: string[]; notFound?: boolean } {
  const w = loadBootstrap(db).workouts.find((x) => x.id === id);
  if (!w) return { ok: false, errors: ['nicht gefunden'], notFound: true };
  if (!e || typeof e.name !== 'string' || !Array.isArray(e.items)) return { ok: false, errors: ['Ungültige Daten'] };
  const errors = validateEdit(e, w);
  const exIds = new Set((db.prepare('SELECT id FROM exercises').all() as { id: number }[]).map((r) => r.id));
  e.items.forEach((it, i) => { if (it.exercise_id !== null && !exIds.has(it.exercise_id)) errors.push(`Übung ${i + 1}: unbekannte Übung`); });
  if (errors.length) return { ok: false, errors };
  const items = e.items.map((it, i) => ({ ...it, id: 0, position: i + 1, label: it.label?.trim() || null, note: it.note?.trim() || null, block: it.block || 'A' }));
  const roundsFormat = w.format === 'flow' || w.format === 'circuit' || w.format === 'emom';
  const rounds = roundsFormat ? e.rounds : w.rounds;
  const est = estimateMinutes({ format: w.format, rounds, rest_between_rounds_s: e.rest_between_rounds_s, items });
  db.exec('BEGIN');
  try {
    db.prepare('UPDATE workouts SET name = ?, rounds = ?, rest_between_rounds_s = ?, est_minutes = ?, edited_at = ? WHERE id = ?')
      .run(e.name.trim(), rounds, e.rest_between_rounds_s, est, now.toISOString(), id);
    db.prepare('DELETE FROM workout_items WHERE workout_id = ?').run(id);
    const ins = db.prepare(`INSERT INTO workout_items (workout_id, position, block, exercise_id, label, sets, reps, duration_s, distance_m,
      target_weight_kg, target_zone, rest_s, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const it of items) {
      ins.run(id, it.position, it.block, it.exercise_id, it.label, it.sets, it.reps, it.duration_s, it.distance_m,
        it.target_weight_kg, it.target_zone, it.rest_s, it.note);
    }
    db.exec('COMMIT');
  } catch (err) { db.exec('ROLLBACK'); throw err; }
  return { ok: true, errors: [] };
}

export { isEditable };

/** Heute abgeschlossene Coach-Trainings (Wiener Tag), neueste zuerst. withWatch: einer Garmin-Aktivität zugeordnet. */
export interface DoneToday {
  uuid: string; workout_id: number; name: string; category: string; intensity: string;
  started_at: string; finished_at: string; minutes: number; rpe: number | null; stars: number | null;
  withWatch: boolean; avg_hr: number | null; hard: boolean;
  /** linked: Uhr-Aktivität zugeordnet · pending: noch nicht synchronisiert (bis WATCH_PENDING_H) · none: ohne Uhr · manual: manuell eingetragen. */
  watch: 'linked' | 'pending' | 'none' | 'manual';
}
/** So lange gilt eine Einheit ohne Uhr-Verknüpfung als „Uhr ausstehend“ (Uhr beenden, synchronisieren, Garmin-Abruf). */
export const WATCH_PENDING_H = 6;
/** Heute erledigt: Coach-Trainings plus Uhr-Aktivitäten von heute ohne Coach-Einheit (z. B. Krafttraining im Studio). */
export function doneToday(db: Db, now = new Date()): DoneToday[] {
  const today = vienna(now);
  const coach = (db.prepare(`SELECT s.uuid, s.workout_id, s.workout_snapshot, s.started_at, s.finished_at, s.rpe, s.stars, s.garmin_activity_id, g.avg_hr
      FROM sessions s LEFT JOIN garmin_activities g ON g.id = s.garmin_activity_id
      WHERE s.finished_at IS NOT NULL ORDER BY s.finished_at DESC LIMIT 20`).all() as any[])
    .filter((r) => vienna(new Date(r.finished_at)) === today)
    .map((r): DoneToday => {
      const w = parseJson<Partial<Workout>>(r.workout_snapshot, {});
      const hard = isHardSession({ rpe: r.rpe, avgHr: r.avg_hr ?? null }) || (r.rpe === null && w.intensity === 'hard');
      return {
        uuid: r.uuid, workout_id: r.workout_id, name: w.name ?? 'Training', category: w.category ?? '', intensity: w.intensity ?? 'moderate',
        started_at: r.started_at, finished_at: r.finished_at,
        minutes: Math.max(1, Math.round((Date.parse(r.finished_at) - Date.parse(r.started_at)) / 60_000)),
        rpe: r.rpe, stars: r.stars ?? null, withWatch: r.garmin_activity_id != null, avg_hr: r.avg_hr ?? null, hard,
        watch: r.garmin_activity_id != null ? 'linked'
          : now.getTime() - Date.parse(r.finished_at) < WATCH_PENDING_H * 3_600_000 ? 'pending' : 'none',
      };
    });
  const manual = (db.prepare('SELECT id, date, kind, minutes, rpe, note FROM manual_activities WHERE date = ? ORDER BY id').all(today) as any[])
    .map((m): DoneToday => {
      const kind: ManualKind = m.kind in MANUAL_LABEL ? (m.kind as ManualKind) : 'other';
      const startMs = Date.parse(`${today}T12:00:00Z`);
      return {
        uuid: `manual-${m.id}`, workout_id: 0, name: MANUAL_LABEL[kind], category: MANUAL_CAT[kind], intensity: 'moderate',
        started_at: new Date(startMs).toISOString(), finished_at: new Date(startMs + m.minutes * 60_000).toISOString(),
        minutes: m.minutes, rpe: m.rpe ?? null, stars: null, withWatch: false, watch: 'manual', avg_hr: null,
        hard: isHardSession({ rpe: m.rpe ?? null, avgHr: null }),
      };
    });
  const watchOnly = (db.prepare(`SELECT g.id, g.type, g.name, g.start, g.duration_s, g.avg_hr FROM garmin_activities g
      WHERE g.id NOT IN (SELECT garmin_activity_id FROM sessions WHERE garmin_activity_id IS NOT NULL)
      ORDER BY g.start DESC LIMIT 30`).all() as any[])
    .filter((g) => g.start && vienna(new Date(garminStartMs(g.start))) === today)
    .map((g): DoneToday => {
      const startMs = garminStartMs(g.start);
      const dur = Math.max(1, Math.round((g.duration_s ?? 0) / 60));
      return {
        uuid: `garmin-${g.id}`, workout_id: 0, name: activityLabel(g.type, g.name), category: '', intensity: 'moderate',
        started_at: new Date(startMs).toISOString(), finished_at: new Date(startMs + dur * 60_000).toISOString(),
        minutes: dur, rpe: null, stars: null, withWatch: true, watch: 'linked', avg_hr: g.avg_hr ?? null,
        hard: isHardSession({ rpe: null, avgHr: g.avg_hr ?? null }),
      };
    });
  return [...coach, ...watchOnly, ...manual];
}

/** Notizen-Job: Notiz einer Einheit als bearbeitet markieren, mit kurzem Ergebnis für Paul. false = keine Einheit mit Notiz. */
export function markNoteHandled(db: Db, uuid: string, result: string, now = new Date()): boolean {
  return db.prepare('UPDATE sessions SET note_handled_at = ?, note_result = ? WHERE uuid = ? AND note IS NOT NULL')
    .run(now.toISOString(), result.trim().slice(0, 300), uuid).changes > 0;
}

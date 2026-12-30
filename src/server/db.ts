import { DatabaseSync } from 'node:sqlite';
import { estimateMinutes } from '../shared/structure.ts';
import { EMOM_EXERCISES, EMOM_RUECKEN, NEW_EXERCISES, REMOVED_WORKOUTS, REVISED_WORKOUTS, STRUCTURE_FIXES, PAUSED_ROWING, RETIRED_RIDES, RETIRED_ROWING, RETIRED_RUNS, SEED_RIDES, SEED_EQUIPMENT, SEED_EXERCISES, SEED_ROWING, SEED_RUNNING, SEED_SUMMARY, SEED_WORKOUTS, type WorkoutSeed } from '../shared/seed.ts';

export type Db = DatabaseSync;

export function openDb(path: string): Db {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  migrate(db);
  migrateColumns(db);
  // Frische Datenbank: Seed enthält schon den bereinigten Inhalt, die Bereinigungs-Migrationen gelten als erledigt.
  if (seedIfEmpty(db)) for (const k of ['structure-v1', 'content-v1']) markDone(db, k);
  seedOnce(db, 'rowing-v1', SEED_ROWING);
  seedRunning(db);
  runningV2(db);
  rowingV2(db);
  ridesV1(db);
  structureV1(db);
  contentV1(db);
  leonidasRestV1(db);
  emomRueckenV1(db);
  // Tageslicht-Puffer für den Garmin-Lauf: mindestens 60 min (Garmin kann länger vorschlagen). Idempotent, läuft bei jedem Start.
  db.prepare("UPDATE workouts SET est_minutes = 60 WHERE name = 'Laufen' AND runs_on = 'garmin' AND source = 'seed' AND est_minutes < 60").run();
  return db;
}

function migrate(db: Db) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS equipment (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    category TEXT NOT NULL,
    location TEXT NOT NULL,
    weights_kg TEXT NOT NULL DEFAULT '[]',
    active INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS exercises (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    location TEXT NOT NULL,
    is_unilateral INTEGER NOT NULL DEFAULT 0,
    cues TEXT NOT NULL DEFAULT '[]',
    common_mistakes TEXT NOT NULL DEFAULT '[]',
    video_url TEXT,
    video_checked_at TEXT
  );
  CREATE TABLE IF NOT EXISTS exercise_equipment (
    exercise_id INTEGER NOT NULL REFERENCES exercises(id) ON DELETE CASCADE,
    equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
    PRIMARY KEY (exercise_id, equipment_id)
  );
  CREATE TABLE IF NOT EXISTS workouts (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    format TEXT NOT NULL,
    location TEXT NOT NULL,
    intensity TEXT NOT NULL,
    est_minutes INTEGER NOT NULL,
    rounds INTEGER,
    rest_between_rounds_s INTEGER,
    status TEXT NOT NULL DEFAULT 'draft',
    source TEXT NOT NULL DEFAULT 'seed',
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS workout_items (
    id INTEGER PRIMARY KEY,
    workout_id INTEGER NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    block TEXT NOT NULL DEFAULT 'A',
    exercise_id INTEGER REFERENCES exercises(id),
    label TEXT,
    sets INTEGER,
    reps INTEGER,
    duration_s INTEGER,
    distance_m INTEGER,
    target_weight_kg REAL,
    target_zone TEXT,
    rest_s INTEGER,
    note TEXT
  );
  CREATE TABLE IF NOT EXISTS daily_suggestions (
    id INTEGER PRIMARY KEY,
    date TEXT NOT NULL,
    location TEXT NOT NULL,
    workout_id INTEGER NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
    rank INTEGER NOT NULL,
    is_highlighted INTEGER NOT NULL DEFAULT 0,
    reason TEXT NOT NULL,
    inputs_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS daily_suggestions_day ON daily_suggestions(date, location);
  CREATE TABLE IF NOT EXISTS plans (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    valid_from TEXT,
    valid_to TEXT,
    status TEXT NOT NULL DEFAULT 'draft'
  );
  CREATE TABLE IF NOT EXISTS plan_workouts (
    plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
    workout_id INTEGER NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
    PRIMARY KEY (plan_id, workout_id)
  );
  CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY,
    uuid TEXT NOT NULL UNIQUE,
    workout_id INTEGER NOT NULL REFERENCES workouts(id),
    workout_snapshot TEXT NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    rpe INTEGER,
    rating TEXT,
    note TEXT,
    garmin_activity_id TEXT
  );
  CREATE TABLE IF NOT EXISTS session_entries (
    id INTEGER PRIMARY KEY,
    uuid TEXT NOT NULL UNIQUE,
    session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    item_position INTEGER,
    round_or_set INTEGER,
    kind TEXT NOT NULL,
    reps INTEGER,
    weight_kg REAL,
    duration_s REAL,
    completed_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS garmin_daily (
    date TEXT PRIMARY KEY,
    readiness INTEGER,
    sleep_score INTEGER,
    hrv_weekly_avg REAL,
    recovery_time_h REAL,
    acute_load REAL,
    raw_json TEXT,
    fetched_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS manual_activities (
    id INTEGER PRIMARY KEY,
    date TEXT NOT NULL,
    kind TEXT NOT NULL,
    minutes INTEGER NOT NULL,
    rpe INTEGER,
    note TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS garmin_activities (
    id TEXT PRIMARY KEY,
    type TEXT,
    name TEXT,
    start TEXT,
    duration_s REAL,
    avg_hr REAL,
    max_hr REAL,
    raw_json TEXT
  );
  `);
}

/** Spalten, die nach dem ersten Start dazukamen (CREATE TABLE IF NOT EXISTS ändert bestehende Tabellen nicht). */
function migrateColumns(db: Db) {
  const cols = (t: string) => (db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
  if (!cols('garmin_daily').includes('load_json')) db.exec('ALTER TABLE garmin_daily ADD COLUMN load_json TEXT');
  if (!cols('workouts').includes('hint')) {
    db.exec('ALTER TABLE workouts ADD COLUMN hint TEXT');
    // Bestehende Rudereinheiten (Pi) bekommen den SmartRow-Hinweis aus dem Seed.
    const upd = db.prepare('UPDATE workouts SET hint = ? WHERE name = ? AND hint IS NULL');
    for (const w of SEED_ROWING) if (w.hint) upd.run(w.hint, w.name);
  }
  if (!cols('sessions').includes('stars')) db.exec('ALTER TABLE sessions ADD COLUMN stars INTEGER');
  // Notizen-Job (Claude, täglich): Notiz bearbeitet am, und was daraus wurde (kurz, für Paul im Verlauf).
  if (!cols('sessions').includes('note_handled_at')) db.exec('ALTER TABLE sessions ADD COLUMN note_handled_at TEXT');
  if (!cols('sessions').includes('note_result')) db.exec('ALTER TABLE sessions ADD COLUMN note_result TEXT');
  if (!cols('equipment').includes('portable')) db.exec('ALTER TABLE equipment ADD COLUMN portable INTEGER');
  // Gelöschte Workouts: ausgeblendet, Zeile bleibt (Verlauf und spätere Syncs verweisen darauf).
  if (!cols('workouts').includes('deleted_at')) db.exec('ALTER TABLE workouts ADD COLUMN deleted_at TEXT');
  // Von Paul in der App geändert: spätere Seed-Migrationen fassen solche Workouts nicht mehr an.
  if (!cols('workouts').includes('edited_at')) db.exec('ALTER TABLE workouts ADD COLUMN edited_at TEXT');
  if (!cols('workouts').includes('runs_on')) {
    db.exec('ALTER TABLE workouts ADD COLUMN runs_on TEXT');
    // Bestehende Rudereinheiten mit SmartRow-Hinweis laufen in SmartRow.
    db.exec("UPDATE workouts SET runs_on = 'smartrow' WHERE category = 'rowing' AND hint IS NOT NULL");
  }
  if (!cols('exercises').includes('summary')) {
    db.exec('ALTER TABLE exercises ADD COLUMN summary TEXT');
    // Bestehende Übungen (Pi) bekommen die Startbeschreibung aus dem Seed, wenn noch keine da ist.
    const upd = db.prepare('UPDATE exercises SET summary = ? WHERE name = ? AND summary IS NULL');
    for (const [name, text] of Object.entries(SEED_SUMMARY)) upd.run(text, name);
  }
}

function markDone(db: Db, key: string) {
  db.exec('CREATE TABLE IF NOT EXISTS seed_marks (key TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  db.prepare('INSERT OR IGNORE INTO seed_marks (key, applied_at) VALUES (?, ?)').run(key, new Date().toISOString());
}

/** Workouts unter 10 min: überarbeitet (neuer Inhalt, Status bleibt) oder entfernt; neue Übungen;
 *  danach die Minuten aller Seed-Workouts aus dem Inhalt neu berechnet (estimateMinutes). */
function contentV1(db: Db) {
  const KEY = 'content-v1';
  db.exec('CREATE TABLE IF NOT EXISTS seed_marks (key TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  if (db.prepare('SELECT 1 FROM seed_marks WHERE key = ?').get(KEY)) return;
  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    const eqId = new Map((db.prepare('SELECT id, name FROM equipment').all() as { id: number; name: string }[]).map((e) => [e.name, e.id]));
    const insEx = db.prepare('INSERT OR IGNORE INTO exercises (name, location, is_unilateral, cues, common_mistakes, summary) VALUES (?, ?, ?, ?, ?, ?)');
    for (const x of NEW_EXERCISES) {
      insEx.run(x.name, x.location, x.unilateral ? 1 : 0, JSON.stringify(x.cues), JSON.stringify(x.mistakes), x.summary);
      const id = (db.prepare('SELECT id FROM exercises WHERE name = ?').get(x.name) as { id: number }).id;
      for (const e of x.equip) if (eqId.has(e)) db.prepare('INSERT OR IGNORE INTO exercise_equipment (exercise_id, equipment_id) VALUES (?, ?)').run(id, eqId.get(e)!);
    }
    const exId = new Map((db.prepare('SELECT id, name FROM exercises').all() as { id: number; name: string }[]).map((e) => [e.name, e.id]));
    const insI = db.prepare(`INSERT INTO workout_items (workout_id, position, block, exercise_id, label, sets, reps, duration_s, distance_m, target_zone, rest_s, note)
      VALUES (?, ?, 'A', ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const w of REVISED_WORKOUTS) {
      const cur = db.prepare("SELECT id FROM workouts WHERE name = ? AND source = 'seed'").get(w.name) as { id: number } | undefined;
      if (!cur) { insertWorkouts(db, [w], exId, now); continue; }
      db.prepare('UPDATE workouts SET format = ?, intensity = ?, rounds = ?, rest_between_rounds_s = ?, est_minutes = ? WHERE id = ?')
        .run(w.format, w.intensity, w.rounds ?? null, w.rest ?? null, w.est, cur.id);
      db.prepare('DELETE FROM workout_items WHERE workout_id = ?').run(cur.id);
      w.items.forEach((it, i) => insI.run(cur.id, i + 1, it.ex ? exId.get(it.ex)! : null, it.label ?? null, it.sets ?? null, it.reps ?? null,
        it.duration_s ?? null, it.distance_m ?? null, it.zone ?? null, it.rest_s ?? null, it.note ?? null));
    }
    for (const name of REMOVED_WORKOUTS) {
      for (const w of db.prepare("SELECT id FROM workouts WHERE name = ? AND source = 'seed'").all(name) as { id: number }[]) {
        const used = db.prepare('SELECT 1 FROM sessions WHERE workout_id = ? LIMIT 1').get(w.id);
        if (used) db.prepare("UPDATE workouts SET status = 'paused' WHERE id = ?").run(w.id);
        else db.prepare('DELETE FROM workouts WHERE id = ?').run(w.id);
      }
    }
    // Minuten aller Seed-Workouts aus dem Inhalt (Garmin-Lauf und Ausfahrten ausgenommen: dort gilt die Tageslicht-Schätzung)
    const ws = db.prepare("SELECT id, format, rounds, rest_between_rounds_s FROM workouts WHERE source = 'seed' AND (runs_on IS NULL OR runs_on NOT IN ('garmin', 'free'))").all() as any[];
    const items = db.prepare('SELECT sets, reps, duration_s, distance_m, rest_s, note FROM workout_items WHERE workout_id = ?');
    for (const w of ws) {
      const its = items.all(w.id) as any[];
      if (its.length) db.prepare('UPDATE workouts SET est_minutes = ? WHERE id = ?').run(estimateMinutes({ ...w, items: its }), w.id);
    }
    db.prepare('INSERT INTO seed_marks (key, applied_at) VALUES (?, ?)').run(KEY, now);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

/** true = Datenbank war leer und wurde befüllt. */
function seedIfEmpty(db: Db): boolean {
  const n = (db.prepare('SELECT COUNT(*) AS n FROM equipment').get() as { n: number }).n;
  if (n > 0) return false;
  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    const insEq = db.prepare('INSERT INTO equipment (name, category, location, weights_kg, active) VALUES (?, ?, ?, ?, ?)');
    for (const e of SEED_EQUIPMENT) insEq.run(e.name, e.category, e.location, JSON.stringify(e.weights_kg), e.active ? 1 : 0);
    const eqId = new Map<string, number>();
    for (const r of db.prepare('SELECT id, name FROM equipment').all() as { id: number; name: string }[]) eqId.set(r.name, r.id);

    const insEx = db.prepare('INSERT INTO exercises (name, location, is_unilateral, cues, common_mistakes, summary) VALUES (?, ?, ?, ?, ?, ?)');
    const insExEq = db.prepare('INSERT INTO exercise_equipment (exercise_id, equipment_id) VALUES (?, ?)');
    const exId = new Map<string, number>();
    for (const x of SEED_EXERCISES) {
      const r = insEx.run(x.name, x.location, x.unilateral ? 1 : 0, JSON.stringify(x.cues), JSON.stringify(x.mistakes), x.summary);
      const id = Number(r.lastInsertRowid);
      exId.set(x.name, id);
      for (const eq of x.equip) insExEq.run(id, eqId.get(eq)!);
    }

    insertWorkouts(db, SEED_WORKOUTS, exId, now);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return true;
}

/** Trägt eine Seed-Gruppe einmal nach (Marke in seed_marks), damit bestehende Datenbanken sie bekommen. */
function seedOnce(db: Db, key: string, list: WorkoutSeed[]) {
  db.exec('CREATE TABLE IF NOT EXISTS seed_marks (key TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  if (db.prepare('SELECT 1 FROM seed_marks WHERE key = ?').get(key)) return;
  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    const exId = new Map<string, number>();
    for (const r of db.prepare('SELECT id, name FROM exercises').all() as { id: number; name: string }[]) exId.set(r.name, r.id);
    insertWorkouts(db, list, exId, now);
    db.prepare('INSERT INTO seed_marks (key, applied_at) VALUES (?, ?)').run(key, now);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

/** Laufschuhe, Laufübungen und -einheiten einmal nachtragen. Vorhandenes (gleicher Name) bleibt unangetastet. */
function seedRunning(db: Db) {
  const KEY = 'running-v1';
  db.exec('CREATE TABLE IF NOT EXISTS seed_marks (key TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  if (db.prepare('SELECT 1 FROM seed_marks WHERE key = ?').get(KEY)) return;
  const now = new Date().toISOString();
  const R = SEED_RUNNING;
  db.exec('BEGIN');
  try {
    db.prepare("INSERT OR IGNORE INTO equipment (name, category, location, weights_kg, active) VALUES (?, ?, ?, '[]', 1)")
      .run(R.equipment.name, R.equipment.category, R.equipment.location);
    const shoes = (db.prepare('SELECT id FROM equipment WHERE name = ?').get(R.equipment.name) as { id: number }).id;
    const insEx = db.prepare('INSERT OR IGNORE INTO exercises (name, location, is_unilateral, cues, common_mistakes, summary) VALUES (?, ?, 0, ?, ?, ?)');
    for (const x of R.exercises) {
      insEx.run(x.name, x.location, JSON.stringify(x.cues), JSON.stringify(x.mistakes), x.summary);
      const id = (db.prepare('SELECT id FROM exercises WHERE name = ?').get(x.name) as { id: number }).id;
      db.prepare('INSERT OR IGNORE INTO exercise_equipment (exercise_id, equipment_id) VALUES (?, ?)').run(id, shoes);
    }
    const exId = new Map<string, number>();
    for (const r of db.prepare('SELECT id, name FROM exercises').all() as { id: number; name: string }[]) exId.set(r.name, r.id);
    const have = new Set((db.prepare('SELECT name FROM workouts').all() as { name: string }[]).map((r) => r.name));
    insertWorkouts(db, R.workouts.filter((w) => !have.has(w.name)), exId, now);
    db.prepare('INSERT INTO seed_marks (key, applied_at) VALUES (?, ?)').run(KEY, now);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

/** Grundidee: keine konkreten Lauf-Vorgaben aus Coach. Die Läufe mit fester Pace/Intervallen (running-v1) gehen,
 *  der Garmin-Tagesvorschlag kommt. Läufe mit Verlauf werden nur pausiert (Sessions verweisen darauf), sonst gelöscht. */
function runningV2(db: Db) {
  const KEY = 'running-v2';
  if (db.prepare('SELECT 1 FROM seed_marks WHERE key = ?').get(KEY)) return;
  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    for (const name of RETIRED_RUNS) {
      for (const w of db.prepare("SELECT id FROM workouts WHERE name = ? AND source = 'seed'").all(name) as { id: number }[]) {
        const used = db.prepare('SELECT 1 FROM sessions WHERE workout_id = ? LIMIT 1').get(w.id);
        if (used) db.prepare("UPDATE workouts SET status = 'paused' WHERE id = ?").run(w.id);
        else db.prepare('DELETE FROM workouts WHERE id = ?').run(w.id);
      }
    }
    const shoes = (db.prepare("SELECT id FROM equipment WHERE name = 'Laufschuhe'").get() as { id: number } | undefined)?.id;
    const insEx = db.prepare('INSERT OR IGNORE INTO exercises (name, location, is_unilateral, cues, common_mistakes, summary) VALUES (?, ?, 0, ?, ?, ?)');
    for (const x of SEED_RUNNING.exercises) {
      insEx.run(x.name, x.location, JSON.stringify(x.cues), JSON.stringify(x.mistakes), x.summary);
      const id = (db.prepare('SELECT id FROM exercises WHERE name = ?').get(x.name) as { id: number }).id;
      if (shoes) db.prepare('INSERT OR IGNORE INTO exercise_equipment (exercise_id, equipment_id) VALUES (?, ?)').run(id, shoes);
    }
    const exId = new Map<string, number>();
    for (const r of db.prepare('SELECT id, name FROM exercises').all() as { id: number; name: string }[]) exId.set(r.name, r.id);
    const have = new Set((db.prepare('SELECT name FROM workouts').all() as { name: string }[]).map((r) => r.name));
    insertWorkouts(db, SEED_RUNNING.workouts.filter((w) => !have.has(w.name)), exId, now);
    db.prepare('INSERT INTO seed_marks (key, applied_at) VALUES (?, ?)').run(KEY, now);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

/** Ausfahrten ohne Vorgaben je Rad. Ein vorhandenes Gerät mit „Rennrad“ im Namen wird übernommen (Art custom → road),
 *  sonst angelegt. Gravel/MTB über ihre Art. Die alte Gravel-Einheit mit Vorgabe geht (mit Verlauf: pausiert). */
function ridesV1(db: Db) {
  const KEY = 'rides-v1';
  if (db.prepare('SELECT 1 FROM seed_marks WHERE key = ?').get(KEY)) return;
  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    let road = db.prepare("SELECT id, category FROM equipment WHERE category = 'road' OR lower(name) LIKE '%rennrad%' ORDER BY (category = 'road') DESC, id LIMIT 1").get() as { id: number; category: string } | undefined;
    if (road && road.category === 'custom') db.prepare("UPDATE equipment SET category = 'road' WHERE id = ?").run(road.id);
    if (!road) {
      const r = db.prepare("INSERT OR IGNORE INTO equipment (name, category, location, weights_kg, active) VALUES ('Rennrad', 'road', 'home', '[]', 1)").run();
      road = { id: Number(r.lastInsertRowid), category: 'road' };
    }
    const bikeId = (cat: string) => cat === 'road' ? road!.id
      : (db.prepare('SELECT id FROM equipment WHERE category = ? ORDER BY id LIMIT 1').get(cat) as { id: number } | undefined)?.id;
    for (const name of RETIRED_RIDES) {
      for (const w of db.prepare("SELECT id FROM workouts WHERE name = ? AND source = 'seed'").all(name) as { id: number }[]) {
        const used = db.prepare('SELECT 1 FROM sessions WHERE workout_id = ? LIMIT 1').get(w.id);
        if (used) db.prepare("UPDATE workouts SET status = 'paused' WHERE id = ?").run(w.id);
        else db.prepare('DELETE FROM workouts WHERE id = ?').run(w.id);
      }
    }
    const insEx = db.prepare("INSERT OR IGNORE INTO exercises (name, location, is_unilateral, cues, common_mistakes, summary) VALUES (?, 'both', 0, '[]', '[]', ?)");
    const have = new Set((db.prepare('SELECT name FROM workouts').all() as { name: string }[]).map((r) => r.name));
    for (const r of SEED_RIDES) {
      const eq = bikeId(r.bike);
      if (eq === undefined) continue; // Rad gibt es nicht: keine Ausfahrt
      insEx.run(r.exercise, 'Ausfahrt ohne Vorgaben, Länge nach Lust und Tageslicht.');
      const exId = (db.prepare('SELECT id FROM exercises WHERE name = ?').get(r.exercise) as { id: number }).id;
      db.prepare('INSERT OR IGNORE INTO exercise_equipment (exercise_id, equipment_id) VALUES (?, ?)').run(exId, eq);
      if (!have.has(r.workout.name)) insertWorkouts(db, [r.workout], new Map([[r.exercise, exId]]), now);
    }
    db.prepare('INSERT INTO seed_marks (key, applied_at) VALUES (?, ?)').run(KEY, now);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

/** Klarheit Sätze/Pausen: fehlende Pausen zwischen Sätzen und „je Seite“ in den Seed-Workouts nachtragen. */
function structureV1(db: Db) {
  const KEY = 'structure-v1';
  if (db.prepare('SELECT 1 FROM seed_marks WHERE key = ?').get(KEY)) return;
  db.exec('BEGIN');
  try {
    const upd = db.prepare(`UPDATE workout_items SET rest_s = ?, note = ?
      WHERE position = ? AND workout_id IN (SELECT id FROM workouts WHERE name = ? AND source = 'seed')`);
    for (const [name, pos, rest, note] of STRUCTURE_FIXES) upd.run(rest, note, pos, name);
    db.prepare('INSERT INTO seed_marks (key, applied_at) VALUES (?, ?)').run(KEY, new Date().toISOString());
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

/** Grundidee: nur Rudereinheiten, die es in SmartRow exakt als Preset gibt. Ohne Preset: ersetzt durch das nächste Preset
 *  (Schwelle → 5 × 2:00, 4 × 500 m → 6 × 500 m) oder pausiert (Pyramide). Alte mit Verlauf werden pausiert, sonst gelöscht. */
function rowingV2(db: Db) {
  const KEY = 'rowing-v2';
  if (db.prepare('SELECT 1 FROM seed_marks WHERE key = ?').get(KEY)) return;
  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    for (const name of RETIRED_ROWING) {
      for (const w of db.prepare("SELECT id FROM workouts WHERE name = ? AND source = 'seed'").all(name) as { id: number }[]) {
        const used = db.prepare('SELECT 1 FROM sessions WHERE workout_id = ? LIMIT 1').get(w.id);
        if (used) db.prepare("UPDATE workouts SET status = 'paused' WHERE id = ?").run(w.id);
        else db.prepare('DELETE FROM workouts WHERE id = ?').run(w.id);
      }
    }
    const pyr = SEED_ROWING.find((w) => PAUSED_ROWING.includes(w.name));
    for (const name of PAUSED_ROWING) {
      db.prepare("UPDATE workouts SET status = 'paused', hint = ? WHERE name = ? AND source = 'seed'").run(pyr?.hint ?? null, name);
    }
    const exId = new Map<string, number>();
    for (const r of db.prepare('SELECT id, name FROM exercises').all() as { id: number; name: string }[]) exId.set(r.name, r.id);
    const have = new Set((db.prepare('SELECT name FROM workouts').all() as { name: string }[]).map((r) => r.name));
    insertWorkouts(db, SEED_ROWING.filter((w) => !have.has(w.name) && !PAUSED_ROWING.includes(w.name)), exId, now);
    db.prepare('INSERT INTO seed_marks (key, applied_at) VALUES (?, ?)').run(KEY, now);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

function insertWorkouts(db: Db, list: WorkoutSeed[], exId: Map<string, number>, now: string) {
  const insW = db.prepare(`INSERT INTO workouts (name, category, format, location, intensity, est_minutes, rounds, rest_between_rounds_s, status, source, created_at, hint, runs_on)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'seed', ?, ?, ?)`);
  const insI = db.prepare(`INSERT INTO workout_items (workout_id, position, block, exercise_id, label, sets, reps, duration_s, distance_m, target_weight_kg, target_zone, rest_s, note)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`);
  for (const w of list) {
    // Minuten aus dem Inhalt (wie der Runner abläuft); Garmin-Lauf und Ausfahrten behalten die Tageslicht-Schätzung.
    const est = w.runsOn === 'garmin' || w.runsOn === 'free' || w.items.length === 0 ? w.est
      : estimateMinutes({ format: w.format, rounds: w.rounds ?? null, rest_between_rounds_s: w.rest ?? null,
        items: w.items.map((it) => ({ sets: it.sets ?? null, reps: it.reps ?? null, duration_s: it.duration_s ?? null, distance_m: it.distance_m ?? null, rest_s: it.rest_s ?? null, note: it.note ?? null })) as any });
    const r = insW.run(w.name, w.category, w.format, w.location, w.intensity, est, w.rounds ?? null, w.rest ?? null, w.status, now, w.hint ?? null, w.runsOn ?? null);
    const wid = Number(r.lastInsertRowid);
    w.items.forEach((it, i) => {
      const ex = it.ex ? exId.get(it.ex) : undefined;
      if (it.ex && ex === undefined) throw new Error(`seed: unknown exercise ${it.ex}`);
      insI.run(wid, i + 1, 'A', ex ?? null, it.label ?? null, it.sets ?? null, it.reps ?? null, it.duration_s ?? null,
        it.distance_m ?? null, it.zone ?? null, it.rest_s ?? null, it.note ?? null);
    });
  }
}

/** King Leonidas: Pause zwischen den Runden 2:30 → 2:00 (Pauls Wunsch, 23.12.2026). Einmal (Marke leonidas-rest-v1);
 *  nur wenn noch 150 s eingetragen sind, damit eine spätere eigene Änderung nicht überschrieben wird. Minuten neu berechnet. */
function leonidasRestV1(db: Db) {
  const KEY = 'leonidas-rest-v1';
  db.exec('CREATE TABLE IF NOT EXISTS seed_marks (key TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  if (db.prepare('SELECT 1 FROM seed_marks WHERE key = ?').get(KEY)) return;
  db.exec('BEGIN');
  try {
    const ws = db.prepare("SELECT id, format, rounds, rest_between_rounds_s FROM workouts WHERE name = 'King Leonidas' AND rest_between_rounds_s = 150").all() as any[];
    const items = db.prepare('SELECT sets, reps, duration_s, distance_m, rest_s, note FROM workout_items WHERE workout_id = ?');
    for (const w of ws) {
      const its = items.all(w.id) as any[];
      const est = its.length ? estimateMinutes({ ...w, rest_between_rounds_s: 120, items: its }) : null;
      db.prepare('UPDATE workouts SET rest_between_rounds_s = 120, est_minutes = COALESCE(?, est_minutes) WHERE id = ?').run(est, w.id);
    }
    db.prepare('INSERT INTO seed_marks (key, applied_at) VALUES (?, ?)').run(KEY, new Date().toISOString());
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

/** Neues Format EMOM mit erstem Workout „Rücken EMOM“ (Gorilla Rows, Pullover im Knien, Swings, Halos; 5 Runden à 4 min).
 *  Einmal (Marke emom-ruecken-v1), aktiv, weil Paul es selbst gewünscht hat. Fehlende Übungen werden angelegt. */
function emomRueckenV1(db: Db) {
  const KEY = 'emom-ruecken-v1';
  db.exec('CREATE TABLE IF NOT EXISTS seed_marks (key TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  if (db.prepare('SELECT 1 FROM seed_marks WHERE key = ?').get(KEY)) return;
  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    const eqId = new Map((db.prepare('SELECT id, name FROM equipment').all() as { id: number; name: string }[]).map((e) => [e.name, e.id]));
    const insEx = db.prepare('INSERT OR IGNORE INTO exercises (name, location, is_unilateral, cues, common_mistakes, summary) VALUES (?, ?, ?, ?, ?, ?)');
    for (const x of EMOM_EXERCISES) {
      insEx.run(x.name, x.location, x.unilateral ? 1 : 0, JSON.stringify(x.cues), JSON.stringify(x.mistakes), x.summary);
      const id = (db.prepare('SELECT id FROM exercises WHERE name = ?').get(x.name) as { id: number }).id;
      for (const e of x.equip) if (eqId.has(e)) db.prepare('INSERT OR IGNORE INTO exercise_equipment (exercise_id, equipment_id) VALUES (?, ?)').run(id, eqId.get(e)!);
    }
    if (!db.prepare('SELECT 1 FROM workouts WHERE name = ? AND deleted_at IS NULL').get(EMOM_RUECKEN.name)) {
      const exId = new Map((db.prepare('SELECT id, name FROM exercises').all() as { id: number; name: string }[]).map((e) => [e.name, e.id]));
      insertWorkouts(db, [EMOM_RUECKEN], exId, now);
    }
    db.prepare('INSERT INTO seed_marks (key, applied_at) VALUES (?, ?)').run(KEY, now);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

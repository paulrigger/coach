import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { openDb, type Db } from './db.ts';
import { buildApp } from './app.ts';
import { sign } from './auth.ts';
import type { SessionPayload, Workout } from '../shared/types.ts';

// Tests laufen ohne Heimnetz: kein Garmin-Abruf.
process.env.GARMIN = '0';
process.env.WEATHER = '0';

let db: Db;
let app: FastifyInstance;
let dir: string;
const SECRET = Buffer.from('test-secret');

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'coach-test-'));
  db = openDb(join(dir, 'test.db'));
  app = buildApp(db, { auth: { password: 'pw', secret: SECRET, everywhere: false } });
  await app.ready();
});
after(async () => {
  await app.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const cookie = () => `coach_session=${encodeURIComponent(sign(SECRET, Math.floor(Date.now() / 1000) + 3600))}`;

async function boot() {
  const r = await app.inject({ method: 'GET', url: '/api/bootstrap', headers: { cookie: cookie(), 'x-forwarded-for': '1.2.3.4' } });
  return r.json() as { equipment: any[]; exercises: any[]; workouts: Workout[] };
}

test('seed: King Leonidas is active and needs Kettlebells only', async () => {
  const b = await boot();
  const kl = b.workouts.find((w) => w.name === 'King Leonidas')!;
  assert.equal(kl.status, 'active');
  assert.equal(kl.items.length, 9);
  const kbId = b.equipment.find((e) => e.name === 'Kettlebells')!.id;
  assert.deepEqual(kl.equipment_ids, [kbId]);
});

test('external requests without login are rejected, the app shell is not', async () => {
  const r = await app.inject({ method: 'GET', url: '/api/bootstrap', headers: { 'x-forwarded-for': '1.2.3.4' } });
  assert.equal(r.statusCode, 401);
  const ok = await app.inject({ method: 'GET', url: '/api/health', headers: { 'x-forwarded-for': '1.2.3.4' } });
  assert.equal(ok.statusCode, 200);
});

test('deactivating a device hides workouts that need it, and reactivating brings them back', async () => {
  const b = await boot();
  const kbId = b.equipment.find((e) => e.name === 'Kettlebells')!.id;
  const hdr = { cookie: cookie(), 'x-forwarded-for': '1.2.3.4' };
  const count = async () => (await app.inject({ method: 'GET', url: '/api/suggestions?location=home&reroll=1', headers: hdr })).json().cards.length;
  assert.ok((await count()) >= 1);
  await app.inject({ method: 'PUT', url: `/api/equipment/${kbId}`, headers: hdr, payload: { active: false } });
  const withoutKb = await app.inject({ method: 'GET', url: '/api/suggestions?location=home&reroll=1', headers: hdr });
  assert.ok(!withoutKb.json().cards.some((c: any) => c.workout?.name === 'King Leonidas'));
  await app.inject({ method: 'PUT', url: `/api/equipment/${kbId}`, headers: hdr, payload: { active: true } });
  const back = await app.inject({ method: 'GET', url: '/api/suggestions?location=home&reroll=1', headers: hdr });
  assert.ok(back.json().cards.some((c: any) => c.workout?.name === 'King Leonidas'));
});

test('sync is idempotent: sending the same session twice creates it and its entries once', async () => {
  const b = await boot();
  const kl = b.workouts.find((w) => w.name === 'King Leonidas')!;
  const end = Date.now() - 60 * 60_000; // vor einer Stunde beendet
  const iso = (t: number) => new Date(t).toISOString();
  const payload: SessionPayload = {
    uuid: 'sess-1', workout_id: kl.id, workout_snapshot: kl, started_at: iso(end - 35 * 60_000),
    finished_at: iso(end), rpe: 8, rating: 'up', stars: 4, note: null,
    entries: [1, 2, 3].map((n) => ({ uuid: `e-${n}`, item_position: 1, round_or_set: n, kind: 'round' as const, reps: 5, weight_kg: 16, duration_s: 60, completed_at: iso(end - 1000) })),
  };
  const hdr = { cookie: cookie(), 'x-forwarded-for': '1.2.3.4', 'content-type': 'application/json' };
  for (let i = 0; i < 2; i++) {
    const r = await app.inject({ method: 'POST', url: '/api/sessions/sync', headers: hdr, payload: { sessions: [payload] } });
    assert.equal(r.statusCode, 200);
  }
  const sessions = db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE uuid = ?').get('sess-1') as any;
  const entries = db.prepare('SELECT COUNT(*) AS n FROM session_entries').get() as any;
  assert.equal(sessions.n, 1);
  assert.equal(entries.n, 3);
});

test('a finished session counts as hard when RPE >= 8 and blocks hard suggestions (same day: only easy)', async () => {
  const hdr = { cookie: cookie(), 'x-forwarded-for': '1.2.3.4' };
  const r = await app.inject({ method: 'GET', url: '/api/suggestions?location=home&reroll=1', headers: hdr });
  const body = r.json();
  // Die harte Einheit liegt am selben Tag: danach nur noch locker (ab morgen gilt wieder die 24-h-Regel: mittel).
  assert.equal(body.level, 'easy');
  assert.ok(body.cards.every((c: any) => !(c.highlighted && c.workout?.intensity === 'hard')));
});

test('where: private network or no proxy counts as home, a foreign public IP does not', async () => {
  const lan = await app.inject({ method: 'GET', url: '/api/where', headers: { cookie: cookie(), 'x-forwarded-for': '10.0.0.17' } });
  assert.equal(lan.json().home, true);
  const mobile = await app.inject({ method: 'GET', url: '/api/where', headers: { cookie: cookie(), 'x-forwarded-for': '1.2.3.4' } });
  assert.equal(mobile.json().home, false);
  process.env.HOME_IPS = '1.2.3.4';
  const same = await app.inject({ method: 'GET', url: '/api/where', headers: { cookie: cookie(), 'x-forwarded-for': '1.2.3.4' } });
  assert.equal(same.json().home, true);
  delete process.env.HOME_IPS;
});

test('weather place: Lustenau by default, changeable in settings, bad input rejected', async () => {
  const hdr = { cookie: cookie(), 'x-forwarded-for': '1.2.3.4' };
  const d = (await app.inject({ method: 'GET', url: '/api/settings', headers: hdr })).json();
  assert.equal(d.weatherPlace.name, 'Lustenau');
  assert.equal(d.weatherPlace.source, 'default');
  const bad = await app.inject({ method: 'PUT', url: '/api/settings/weather-place', headers: hdr, payload: { name: 'X', lat: 123, lon: 9 } });
  assert.equal(bad.statusCode, 400);
  const ok = await app.inject({ method: 'PUT', url: '/api/settings/weather-place', headers: hdr, payload: { name: 'Dornbirn', lat: 47.41427, lon: 9.74196 } });
  assert.deepEqual(ok.json().weatherPlace, { name: 'Dornbirn', lat: 47.4143, lon: 9.742, source: 'setting' });
  const w = (await app.inject({ method: 'GET', url: '/api/weather', headers: hdr })).json();
  assert.equal(w.place.name, 'Dornbirn');
});

test('running: one Garmin day-suggestion run, no fixed pace or intervals from Coach', async () => {
  const b = await boot();
  const shoes = b.equipment.find((e) => e.name === 'Laufschuhe')!;
  assert.equal(shoes.location, 'away');
  const runs = b.workouts.filter((w) => w.equipment_ids.includes(shoes.id));
  assert.deepEqual(runs.map((w) => w.name), ['Laufen']);
  const run = runs[0];
  assert.equal(run.runs_on, 'garmin');
  assert.equal(run.est_minutes, 60); // Tageslicht-Puffer
  assert.equal(run.status, 'active');
  assert.ok(run.items.every((it) => it.duration_s === null && it.distance_m === null && it.target_zone === null && it.sets === null));
  // Rudern läuft in SmartRow
  assert.ok(b.workouts.filter((w) => w.category === 'rowing').every((w) => w.runs_on === 'smartrow'));
});

test('migration running-v2 removes old pace runs on an existing database, keeps those with history paused', async () => {
  const d2 = mkdtempSync(join(tmpdir(), 'coach-mig-'));
  const path = join(d2, 'm.db');
  const db2 = openDb(path);
  // Zustand wie auf dem Pi nach running-v1: zwei alte Läufe, einer davon schon gelaufen.
  db2.exec("DELETE FROM seed_marks WHERE key = 'running-v2'");
  db2.exec("DELETE FROM workouts WHERE name = 'Laufen'");
  const now = new Date().toISOString();
  const ins = db2.prepare("INSERT INTO workouts (name, category, format, location, intensity, est_minutes, status, source, created_at) VALUES (?, 'cardio', 'guided', 'away', 'easy', 30, 'active', 'seed', ?)");
  const a = Number(ins.run('Lauf locker 30 min', now).lastInsertRowid);
  ins.run('Lauf Fahrtspiel 6 × 1 min', now);
  db2.prepare("INSERT INTO sessions (uuid, workout_id, workout_snapshot, started_at) VALUES ('s-old', ?, '{}', ?)").run(a, now);
  db2.close();
  const db3 = openDb(path);
  const rows = db3.prepare("SELECT name, status FROM workouts WHERE name LIKE 'Lauf%' ORDER BY name").all() as any[];
  db3.close();
  rmSync(d2, { recursive: true, force: true });
  assert.deepEqual(rows.map((r) => [r.name, r.status]), [['Lauf locker 30 min', 'paused'], ['Laufen', 'active']]);
});

test('away: only workouts for what I carry; home equipment like the rower never shows', async () => {
  const b = await boot();
  const kb = b.equipment.find((e) => e.name === 'Kettlebells')!.id;
  const hdr = { cookie: cookie(), 'x-forwarded-for': '1.2.3.4' };
  const get = async (carry: number[]) => (await app.inject({ method: 'GET', url: `/api/suggestions?location=away&reroll=1&carry=${carry.join(',')}`, headers: hdr })).json();
  // Ohne „heute schon trainiert“ (frühere Tests haben eine harte Einheit von heute angelegt): Sessions kurz auf vorgestern.
  const shift = (d: number) => db.prepare(`UPDATE sessions SET started_at = strftime('%Y-%m-%dT%H:%M:%fZ', started_at, '${d} days'), finished_at = strftime('%Y-%m-%dT%H:%M:%fZ', finished_at, '${d} days')`).run();
  shift(-3);
  try {
  const none = await get([]);
  assert.ok(none.cards.every((c: any) => c.workout.equipment_ids.length === 0));
  const basis = b.workouts.find((w) => w.name === 'KB Basis')!.id;
  await app.inject({ method: 'PUT', url: `/api/workouts/${basis}`, headers: hdr, payload: { status: 'active' } });
  const withKb = await get([kb]);
  assert.ok(withKb.cards.some((c: any) => c.workout.equipment_ids.includes(kb)));
  assert.ok(withKb.cards.every((c: any) => c.workout.equipment_ids.every((id: number) => id === kb)));
  // Laufschuhe dabei, aber kein Wetter (WEATHER=0): der Draußen-Lauf kommt nicht.
  const shoes = b.equipment.find((e) => e.name === 'Laufschuhe')!.id;
  const run = await get([shoes]);
  assert.ok(run.cards.every((c: any) => c.workout.runs_on !== 'garmin'));
  const bad = await app.inject({ method: 'GET', url: '/api/suggestions?location=away&carry=abc', headers: hdr });
  assert.equal(bad.statusCode, 400);
  } finally { shift(3); }
});

test('equipment edit: location and portable change, bad values rejected', async () => {
  const b = await boot();
  const kb = b.equipment.find((e) => e.name === 'Kettlebells')!;
  const hdr = { cookie: cookie(), 'x-forwarded-for': '1.2.3.4' };
  const put = (payload: object) => app.inject({ method: 'PUT', url: `/api/equipment/${kb.id}`, headers: hdr, payload });
  assert.equal((await put({ location: 'away', portable: false })).statusCode, 200);
  let e = (await boot()).equipment.find((x) => x.id === kb.id)!;
  assert.equal(e.location, 'away');
  assert.equal(e.portable, false);
  assert.equal((await put({ portable: null, location: 'home' })).statusCode, 200);
  e = (await boot()).equipment.find((x) => x.id === kb.id)!;
  assert.equal(e.portable, null);
  assert.equal((await put({ location: 'mars' })).statusCode, 400);
  assert.equal((await put({ name: '  ' })).statusCode, 400);
  assert.equal((await put({ portable: 'ja' })).statusCode, 400);
});

test('rowing: only exact SmartRow presets are active; migration rowing-v2 replaces the rest', async () => {
  const d2 = mkdtempSync(join(tmpdir(), 'coach-row-'));
  const path = join(d2, 'r.db');
  const db2 = openDb(path);
  // Zustand wie auf dem Pi vor rowing-v2: alte Einheiten aktiv, neue fehlen, eine alte schon gerudert.
  db2.exec("DELETE FROM seed_marks WHERE key = 'rowing-v2'");
  db2.exec("DELETE FROM workouts WHERE name IN ('Rudern 5 × 2:00', 'Rudern 6 × 500 m')");
  db2.exec("UPDATE workouts SET status = 'active' WHERE name = 'Rudern Pyramide 1–4–1 min'");
  const now = new Date().toISOString();
  const ins = db2.prepare("INSERT INTO workouts (name, category, format, location, intensity, est_minutes, status, source, created_at, runs_on) VALUES (?, 'rowing', 'guided', 'home', 'hard', 30, 'active', 'seed', ?, 'smartrow')");
  const old = Number(ins.run('Rudern Schwelle 4 × 4 min', now).lastInsertRowid);
  ins.run('Rudern 4 × 500 m', now);
  db2.prepare("INSERT INTO sessions (uuid, workout_id, workout_snapshot, started_at) VALUES ('s-row', ?, '{}', ?)").run(old, now);
  db2.close();
  const db3 = openDb(path);
  const rows = db3.prepare("SELECT name, status FROM workouts WHERE category = 'rowing' ORDER BY name").all() as any[];
  db3.close();
  rmSync(d2, { recursive: true, force: true });
  const st = Object.fromEntries(rows.map((r) => [r.name, r.status]));
  assert.equal(st['Rudern Schwelle 4 × 4 min'], 'paused'); // mit Verlauf: bleibt, pausiert
  assert.equal(st['Rudern 4 × 500 m'], undefined); // ohne Verlauf: weg
  assert.equal(st['Rudern Pyramide 1–4–1 min'], 'paused');
  assert.equal(st['Rudern 5 × 2:00'], 'active');
  assert.equal(st['Rudern 6 × 500 m'], 'active');
  const active = rows.filter((r) => r.status === 'active').map((r) => r.name).sort();
  assert.deepEqual(active, ['Rudern 5 × 2:00', 'Rudern 6 × 500 m', 'Rudern Grundlage 40 min', 'Rudern Hoch Aerob 6 × 2:30', 'Rudern locker 20 min']);
});

test('rides: one free ride per bike, no targets, never sent to MyWhoosh', async () => {
  const b = await boot();
  const rides = b.workouts.filter((w) => w.runs_on === 'free').map((w) => w.name).sort();
  assert.deepEqual(rides, ['Ausfahrt Gravel', 'Ausfahrt MTB', 'Ausfahrt Rennrad']);
  assert.ok(!b.workouts.some((w) => w.name === 'Gravel locker unterwegs'));
  const road = b.workouts.find((w) => w.name === 'Ausfahrt Rennrad')!;
  assert.equal(road.status, 'active');
  assert.ok(road.items.every((it) => it.duration_s === null && it.target_zone === null && it.sets === null));
  const roadEq = b.equipment.find((e) => road.equipment_ids.includes(e.id))!;
  assert.equal(roadEq.category, 'road');
  const hdr = { cookie: cookie(), 'x-forwarded-for': '1.2.3.4' };
  const mw = (await app.inject({ method: 'GET', url: `/api/workouts/${road.id}/mywhoosh`, headers: hdr })).json();
  assert.equal(mw.translatable, false);
  const bad = await app.inject({ method: 'PUT', url: `/api/equipment/${roadEq.id}`, headers: hdr, payload: { category: 'raumschiff' } });
  assert.equal(bad.statusCode, 400);
});

test('migration rides-v1 adopts a self-made "Rennrad" (custom → road) and drops the old gravel unit', async () => {
  const d2 = mkdtempSync(join(tmpdir(), 'coach-ride-'));
  const path = join(d2, 'r.db');
  const db2 = openDb(path);
  // Zustand wie auf dem Pi: Rennrad von Hand angelegt (Art custom), alte Gravel-Einheit da, Ausfahrten fehlen.
  db2.exec("DELETE FROM seed_marks WHERE key = 'rides-v1'");
  db2.exec("DELETE FROM workouts WHERE name LIKE 'Ausfahrt %'");
  db2.exec("DELETE FROM equipment WHERE category = 'road'");
  const mine = Number(db2.prepare("INSERT INTO equipment (name, category, location, weights_kg, active) VALUES ('Rennrad', 'custom', 'home', '[]', 1)").run().lastInsertRowid);
  db2.prepare("INSERT INTO workouts (name, category, format, location, intensity, est_minutes, status, source, created_at) VALUES ('Gravel locker unterwegs', 'cardio', 'guided', 'away', 'easy', 40, 'draft', 'seed', ?)").run(new Date().toISOString());
  db2.close();
  const db3 = openDb(path);
  const eq = db3.prepare('SELECT id, category FROM equipment WHERE id = ?').get(mine) as any;
  const roadCount = (db3.prepare("SELECT COUNT(*) AS n FROM equipment WHERE category = 'road'").get() as any).n;
  const linked = db3.prepare(`SELECT ee.equipment_id FROM exercise_equipment ee JOIN exercises x ON x.id = ee.exercise_id WHERE x.name = 'Ausfahrt Rennrad'`).get() as any;
  const old = db3.prepare("SELECT 1 FROM workouts WHERE name = 'Gravel locker unterwegs'").get();
  db3.close();
  rmSync(d2, { recursive: true, force: true });
  assert.equal(eq.category, 'road');
  assert.equal(roadCount, 1); // kein zweites Rennrad angelegt
  assert.equal(linked.equipment_id, mine);
  assert.equal(old, undefined);
});

test('import: preview shows errors without writing; import creates drafts; plan activation activates its workouts', async () => {
  const hdr = { cookie: cookie(), 'x-forwarded-for': '1.2.3.4' };
  const payload = {
    version: 1,
    exercises: [{ name: 'Beinpresse', location: 'gym', equipment: ['Fitnessstudio'], cues: ['Rücken an der Lehne'] }],
    workouts: [{ name: 'Studio A', category: 'strength', format: 'strength', location: 'gym', intensity: 'moderate', est_minutes: 50,
      items: [{ exercise: 'Beinpresse', sets: 3, reps: 12, target_weight_kg: 80 }, { exercise: 'Liegestütze', sets: 3, reps: 10 }] }],
    plans: [{ name: 'Studio Jänner', valid_from: '2027-01-01', valid_to: '2027-01-31', workouts: ['Studio A'] }],
  };
  const bad = await app.inject({ method: 'POST', url: '/api/import/preview', headers: hdr, payload: { payload: { workouts: [{ ...payload.workouts[0], items: [{ exercise: 'Gibtsnicht' }] }] } } });
  assert.equal(bad.json().ok, false);
  const before = (await boot()).workouts.length;
  const pre = (await app.inject({ method: 'POST', url: '/api/import/preview', headers: hdr, payload: { payload } })).json();
  assert.equal(pre.ok, true);
  assert.equal((await boot()).workouts.length, before); // Vorschau schreibt nichts
  const imp = await app.inject({ method: 'POST', url: '/api/import', headers: hdr, payload: { payload, source: 'claude' } });
  assert.equal(imp.statusCode, 200);
  const b = await boot();
  const w = b.workouts.find((x) => x.name === 'Studio A')!;
  assert.equal(w.status, 'draft');
  assert.equal(w.source, 'claude');
  assert.equal(w.items.length, 2);
  // Zweiter Import gleichen Namens wird abgelehnt
  assert.equal((await app.inject({ method: 'POST', url: '/api/import', headers: hdr, payload: { payload } })).statusCode, 400);
  const plans = (await app.inject({ method: 'GET', url: '/api/plans', headers: hdr })).json();
  const plan = plans.find((p: any) => p.name === 'Studio Jänner');
  assert.equal(plan.status, 'draft');
  assert.deepEqual(plan.workouts.map((x: any) => x.name), ['Studio A']);
  await app.inject({ method: 'PUT', url: `/api/plans/${plan.id}`, headers: hdr, payload: { status: 'active' } });
  assert.equal((await boot()).workouts.find((x) => x.name === 'Studio A')!.status, 'active');
});

test('export round-trips: exported workouts validate against an empty database context', async () => {
  const hdr = { cookie: cookie(), 'x-forwarded-for': '1.2.3.4' };
  const ex = (await app.inject({ method: 'GET', url: '/api/export', headers: hdr })).json();
  assert.equal(ex.version, 1);
  assert.ok(ex.workouts.length > 10);
  const { validateTransfer } = await import('../shared/transfer.ts');
  const eq = (await boot()).equipment.map((e) => e.name);
  // Nur Workouts mit Inhalt (Platzhalter ohne Übungen sind nicht importierbar)
  const payload = { ...ex, plans: [], workouts: ex.workouts.filter((w: any) => w.items.length > 0) };
  const r = validateTransfer(payload, { exercises: [], equipment: eq, workouts: [], plans: [] });
  assert.deepEqual(r.errors, []);
});

test('structure-v1: sets have explicit pauses and sides are named, also when migrating an old database', async () => {
  const d2 = mkdtempSync(join(tmpdir(), 'coach-struct-'));
  const path = join(d2, 's.db');
  const db2 = openDb(path);
  db2.exec("DELETE FROM seed_marks WHERE key = 'structure-v1'");
  db2.exec("UPDATE workout_items SET rest_s = NULL, note = NULL WHERE workout_id IN (SELECT id FROM workouts WHERE name = 'Locker zuhause')");
  db2.close();
  const db3 = openDb(path);
  const rows = db3.prepare(`SELECT w.name, i.position, i.sets, i.rest_s, i.note FROM workout_items i JOIN workouts w ON w.id = i.workout_id
    WHERE w.name IN ('Locker zuhause', 'Mobility Schulter', 'Mobility Hüfte und Rücken') ORDER BY w.name, i.position`).all() as any[];
  db3.close();
  rmSync(d2, { recursive: true, force: true });
  // Jede Übung mit mehreren Sätzen hat eine Pause oder einen Seiten-Hinweis
  for (const r of rows.filter((x) => (x.sets ?? 1) > 1)) assert.ok(r.rest_s || r.note, `${r.name} #${r.position}`);
  assert.equal(rows.find((r) => r.name === 'Locker zuhause' && r.position === 4).note, 'leicht');
});

test('content-v1: nothing under 10 min, revised workouts keep their status, minutes follow the content', async () => {
  const { estimateMinutes } = await import('../shared/structure.ts');
  const b = await boot();
  const names = b.workouts.map((w) => w.name);
  assert.ok(!names.includes('Hyrox kurz zuhause') && !names.includes('Mobility Abend'));
  for (const w of b.workouts.filter((x) => x.source === 'seed' && x.items.length && x.runs_on !== 'garmin' && x.runs_on !== 'free' && x.status !== 'paused')) {
    assert.ok(estimateMinutes(w) >= 10, `${w.name}: ${estimateMinutes(w)} min`);
    assert.equal(w.est_minutes, estimateMinutes(w), w.name);
  }
});

test('content-v1 on an old database: revised content replaces old items, status kept, removed ones gone or paused', async () => {
  const d2 = mkdtempSync(join(tmpdir(), 'coach-content-'));
  const path = join(d2, 'c.db');
  const db2 = openDb(path);
  // Zustand wie auf dem Pi vorher: KB Basis alt (3 Runden, 3 Übungen) und aktiv, Mobility Abend mit Verlauf
  db2.exec("DELETE FROM seed_marks WHERE key = 'content-v1'");
  const kb = (db2.prepare("SELECT id FROM workouts WHERE name = 'KB Basis'").get() as any).id;
  db2.prepare("UPDATE workouts SET status = 'active', rounds = 3, est_minutes = 25 WHERE id = ?").run(kb);
  db2.prepare('DELETE FROM workout_items WHERE workout_id = ? AND position > 3').run(kb);
  const now = new Date().toISOString();
  const abend = Number(db2.prepare("INSERT INTO workouts (name, category, format, location, intensity, est_minutes, status, source, created_at) VALUES ('Mobility Abend', 'mobility', 'guided', 'any', 'easy', 20, 'active', 'seed', ?)").run(now).lastInsertRowid);
  db2.prepare("INSERT INTO sessions (uuid, workout_id, workout_snapshot, started_at) VALUES ('s-abend', ?, '{}', ?)").run(abend, now);
  db2.close();
  const db3 = openDb(path);
  const kbRow = db3.prepare("SELECT status, rounds, est_minutes, (SELECT COUNT(*) FROM workout_items WHERE workout_id = workouts.id) AS n FROM workouts WHERE name = 'KB Basis'").get() as any;
  const abendRow = db3.prepare("SELECT status FROM workouts WHERE name = 'Mobility Abend'").get() as any;
  db3.close();
  rmSync(d2, { recursive: true, force: true });
  assert.deepEqual({ ...kbRow }, { status: 'active', rounds: 4, est_minutes: kbRow.est_minutes, n: 5 });
  assert.ok(kbRow.est_minutes >= 10);
  assert.equal(abendRow.status, 'paused');
});

test('delete: workout disappears everywhere, history and late syncs keep working, name is free again', async () => {
  const hdr = { cookie: cookie(), 'x-forwarded-for': '1.2.3.4' };
  const payload = { version: 1, workouts: [{ name: 'Wegwerf Flow', category: 'kettlebell', format: 'flow', location: 'home', intensity: 'easy', est_minutes: 12,
    rounds: 4, rest_between_rounds_s: 60, items: [{ exercise: 'Swings', reps: 15 }, { exercise: 'Goblet Squats', reps: 10 }] }],
    plans: [{ name: 'Wegwerf Plan', workouts: ['Wegwerf Flow'] }] };
  await app.inject({ method: 'POST', url: '/api/import', headers: hdr, payload: { payload } });
  const w = (await boot()).workouts.find((x) => x.name === 'Wegwerf Flow')!;
  // ein Training davon, das erst nach dem Löschen vom iPhone synchronisiert wird
  const late = { uuid: 'late-sync-1', workout_id: w.id, workout_snapshot: w, started_at: new Date().toISOString(), finished_at: new Date().toISOString(),
    rpe: 5, rating: null, note: null, entries: [] };
  assert.equal((await app.inject({ method: 'DELETE', url: `/api/workouts/${w.id}`, headers: hdr })).statusCode, 200);
  assert.equal((await app.inject({ method: 'DELETE', url: `/api/workouts/${w.id}`, headers: hdr })).statusCode, 404);
  assert.ok(!(await boot()).workouts.some((x) => x.id === w.id));
  const plans = (await app.inject({ method: 'GET', url: '/api/plans', headers: hdr })).json();
  assert.deepEqual(plans.find((p: any) => p.name === 'Wegwerf Plan').workouts, []);
  const ex = (await app.inject({ method: 'GET', url: '/api/export', headers: hdr })).json();
  assert.ok(!ex.workouts.some((x: any) => x.name === 'Wegwerf Flow'));
  assert.equal((await app.inject({ method: 'PUT', url: `/api/workouts/${w.id}`, headers: hdr, payload: { status: 'active' } })).statusCode, 404);
  const sync = await app.inject({ method: 'POST', url: '/api/sessions/sync', headers: hdr, payload: { sessions: [late] } });
  assert.equal(sync.statusCode, 200);
  const hist = (await app.inject({ method: 'GET', url: '/api/sessions', headers: hdr })).json();
  assert.ok(hist.some((s: any) => s.uuid === 'late-sync-1' && s.workout_snapshot.name === 'Wegwerf Flow'));
  // Name ist wieder frei
  const again = await app.inject({ method: 'POST', url: '/api/import/preview', headers: hdr, payload: { payload: { workouts: payload.workouts } } });
  assert.equal(again.json().ok, true);
});

test('leonidas-rest-v1: King Leonidas pause 150 s becomes 120 s once, minutes follow, own changes stay', async () => {
  const { estimateMinutes } = await import('../shared/structure.ts');
  const d2 = mkdtempSync(join(tmpdir(), 'coach-leo-'));
  const path = join(d2, 'c.db');
  let db2 = openDb(path);
  const get = () => db2.prepare("SELECT id, rest_between_rounds_s AS r, est_minutes AS est FROM workouts WHERE name = 'King Leonidas'").get() as any;
  assert.equal(get().r, 120);
  // Stand auf dem Pi vorher: 150 s, Marke fehlt
  db2.prepare("UPDATE workouts SET rest_between_rounds_s = 150 WHERE name = 'King Leonidas'").run();
  db2.exec("DELETE FROM seed_marks WHERE key = 'leonidas-rest-v1'");
  db2.close();
  db2 = openDb(path);
  const w = get();
  assert.equal(w.r, 120);
  const its = db2.prepare('SELECT sets, reps, duration_s, distance_m, rest_s, note FROM workout_items WHERE workout_id = ?').all(w.id) as any[];
  assert.equal(w.est, estimateMinutes({ format: 'flow', rounds: 5, rest_between_rounds_s: 120, items: its }));
  // eigene spätere Änderung bleibt
  db2.prepare("UPDATE workouts SET rest_between_rounds_s = 90 WHERE name = 'King Leonidas'").run();
  db2.close();
  db2 = openDb(path);
  assert.equal(get().r, 90);
  db2.close();
  rmSync(d2, { recursive: true, force: true });
});

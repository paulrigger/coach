import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from './db.ts';
import { buildApp } from './app.ts';
import { doneToday, loadBootstrap, suggestions, syncSessions } from './service.ts';
import { editOf } from '../shared/edit.ts';
import { estimateMinutes } from '../shared/structure.ts';

process.env.GARMIN = '0';
process.env.WEATHER = '0';

function fresh() {
  const dir = mkdtempSync(join(tmpdir(), 'coach-edit-'));
  const db = openDb(join(dir, 'c.db'));
  return { db, done: () => { db.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test('PUT /api/workouts/:id/content saves numbers, renumbers, recomputes minutes, marks edited', async () => {
  const { db, done } = fresh();
  const app = buildApp(db, { auth: null });
  await app.ready();
  const kl = loadBootstrap(db).workouts.find((w) => w.name === 'King Leonidas')!;
  const e = editOf(kl);
  e.rest_between_rounds_s = 90;
  e.items[0].reps = 6;
  e.items.pop();
  const r = await app.inject({ method: 'PUT', url: `/api/workouts/${kl.id}/content`, payload: e });
  assert.equal(r.statusCode, 200, r.body);
  const w = loadBootstrap(db).workouts.find((x) => x.id === kl.id)!;
  assert.equal(w.rest_between_rounds_s, 90);
  assert.equal(w.items.length, kl.items.length - 1);
  assert.equal(w.items[0].reps, 6);
  assert.deepEqual(w.items.map((i) => i.position), w.items.map((_, i) => i + 1));
  assert.equal(w.est_minutes, estimateMinutes(w));
  assert.ok((db.prepare('SELECT edited_at FROM workouts WHERE id = ?').get(kl.id) as any).edited_at);
  await app.close();
  done();
});

test('content edit: bad values and device workouts are refused with German reasons', async () => {
  const { db, done } = fresh();
  const app = buildApp(db, { auth: null });
  await app.ready();
  const b = loadBootstrap(db);
  const kl = b.workouts.find((w) => w.name === 'King Leonidas')!;
  const e = editOf(kl);
  e.rounds = 0;
  const bad = await app.inject({ method: 'PUT', url: `/api/workouts/${kl.id}/content`, payload: e });
  assert.equal(bad.statusCode, 400);
  assert.ok(bad.json().errors.includes('Runden: 1 bis 20'));
  const run = b.workouts.find((w) => w.runs_on === 'garmin')!;
  const dev = await app.inject({ method: 'PUT', url: `/api/workouts/${run.id}/content`, payload: { ...editOf(run), items: [{ ...editOf(kl).items[0] }] } });
  assert.equal(dev.statusCode, 400);
  const missing = await app.inject({ method: 'PUT', url: '/api/workouts/99999/content', payload: editOf(kl) });
  assert.equal(missing.statusCode, 404);
  await app.close();
  done();
});

test('after a hard session today: done list, no repeat, at most easy; watch flag false without Garmin', () => {
  const { db, done } = fresh();
  const b = loadBootstrap(db);
  const kl = b.workouts.find((w) => w.name === 'King Leonidas')!;
  const now = new Date();
  const start = new Date(now.getTime() - 40 * 60_000);
  syncSessions(db, [{ uuid: 'u1', workout_id: kl.id, workout_snapshot: kl, started_at: start.toISOString(), finished_at: new Date(now.getTime() - 5 * 60_000).toISOString(),
    rpe: 8, rating: null, stars: 5, note: null, entries: [] }]);
  const d = doneToday(db, now);
  assert.equal(d.length, 1);
  assert.equal(d[0].name, 'King Leonidas');
  assert.equal(d[0].withWatch, false);
  assert.equal(d[0].watch, 'pending'); // frisch beendet, Uhr noch nicht synchronisiert: nicht „ohne Uhr“
  assert.equal(d[0].hard, true);
  assert.equal(d[0].minutes, 35);
  const s = suggestions(db, { location: 'home', now, rng: () => 0.3 });
  assert.equal(s.done.length, 1);
  assert.equal(s.level === 'easy' || s.level === 'pause', true);
  assert.ok(s.cards.every((c) => c.id !== kl.id));
  assert.ok(s.cards.every((c) => c.intensity === 'easy'), JSON.stringify(s.cards.map((c) => c.intensity)));
  done();
});

test('a finished session invalidates the cached suggestions of the day', () => {
  const { db, done } = fresh();
  const now = new Date();
  const first = suggestions(db, { location: 'home', now, rng: () => 0.5 });
  assert.equal(first.done.length, 0);
  const w = loadBootstrap(db).workouts.find((x) => x.id === first.cards[0].id)!;
  syncSessions(db, [{ uuid: 'u2', workout_id: w.id, workout_snapshot: w, started_at: new Date(now.getTime() - 20 * 60_000).toISOString(),
    finished_at: new Date(now.getTime() - 60_000).toISOString(), rpe: 4, rating: null, stars: null, note: null, entries: [] }]);
  const after = suggestions(db, { location: 'home', now, rng: () => 0.5 });
  assert.equal(after.cached, false);
  assert.equal(after.done.length, 1);
  assert.ok(after.cards.every((c) => c.id !== w.id));
  done();
});

test('emom-ruecken-v1: Rücken EMOM aktiv, 20 min, neue Übungen angelegt, einmalig', () => {
  const { db, done } = fresh();
  const w = loadBootstrap(db).workouts.filter((x) => x.name === 'Rücken EMOM');
  assert.equal(w.length, 1);
  assert.equal(w[0].format, 'emom');
  assert.equal(w[0].status, 'active');
  assert.equal(w[0].est_minutes, 20);
  assert.equal(w[0].rounds, 5);
  const ex = new Map(loadBootstrap(db).exercises.map((e) => [e.id, e.name]));
  assert.deepEqual(w[0].items.map((i) => ex.get(i.exercise_id!)), ['Gorilla Rows', 'Pullover im Knien', 'Swings', 'Halos (abwechselnd)']);
  assert.ok(w[0].equipment_ids.length > 0);
  done();
});

test('doneToday: Uhr-Aktivität von heute ohne Coach-Einheit erscheint, Zuordnung zu einer Session nicht doppelt', () => {
  const { db, done } = fresh();
  const now = new Date();
  // Garmin-Startzeit als Wiener Ortszeit „YYYY-MM-DD HH:MM:SS“
  const wall = new Date(now.getTime() - 60 * 60_000).toLocaleString('sv-SE', { timeZone: 'Europe/Vienna' });
  db.prepare('INSERT INTO garmin_activities (id, type, name, start, duration_s, avg_hr, max_hr, raw_json) VALUES (?, ?, ?, ?, ?, ?, NULL, \'{}\')')
    .run('w1', 'strength_training', 'Kraft', wall.replace(',', ''), 3000, 130);
  const d = doneToday(db, now);
  assert.equal(d.length, 1);
  assert.equal(d[0].name, 'Kraft');
  assert.equal(d[0].withWatch, true);
  assert.equal(d[0].minutes, 50);
  assert.equal(d[0].workout_id, 0);
  done();
});

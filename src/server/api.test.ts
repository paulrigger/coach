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
    finished_at: iso(end), rpe: 8, rating: 'up', note: null,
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

test('a finished session counts as hard when RPE >= 8 and blocks hard suggestions for 24 h', async () => {
  const hdr = { cookie: cookie(), 'x-forwarded-for': '1.2.3.4' };
  const r = await app.inject({ method: 'GET', url: '/api/suggestions?location=home&reroll=1', headers: hdr });
  const body = r.json();
  assert.equal(body.level, 'moderate');
  assert.ok(body.cards.every((c: any) => !(c.highlighted && c.workout?.intensity === 'hard')));
});

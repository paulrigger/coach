import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, type Db } from './db.ts';
import { buildApp } from './app.ts';

process.env.GARMIN = '0';
process.env.WEATHER = '0';

let dir: string;
let db: Db;
let app: ReturnType<typeof buildApp>;

before(() => {
  dir = mkdtempSync(join(tmpdir(), 'coach-mcp-'));
  db = openDb(join(dir, 'mcp.db'));
  app = buildApp(db, { auth: { password: 'pw', secret: Buffer.from('test-secret'), everywhere: false } });
});
after(async () => {
  await app.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
  delete process.env.COACH_MCP_TOKEN;
});

let id = 0;
const rpc = async (method: string, params?: unknown, headers: Record<string, string> = {}) =>
  app.inject({ method: 'POST', url: '/mcp', headers: { 'content-type': 'application/json', ...headers }, payload: { jsonrpc: '2.0', id: ++id, method, params } });
const call = async (name: string, args: unknown = {}) => (await rpc('tools/call', { name, arguments: args })).json().result;

test('access: internal without token; via proxy closed without token, 401 with wrong, 200 with right token', async () => {
  assert.equal((await rpc('ping')).statusCode, 200); // intern (inject = 127.0.0.1, kein X-Forwarded-For)
  const proxy = { 'x-forwarded-for': '84.115.20.7' };
  assert.equal((await rpc('ping', undefined, proxy)).statusCode, 403);
  process.env.COACH_MCP_TOKEN = 'geheim-und-lang-genug';
  assert.equal((await rpc('ping', undefined, { ...proxy, authorization: 'Bearer falsch' })).statusCode, 401);
  assert.equal((await rpc('ping', undefined, { ...proxy, authorization: 'Bearer geheim-und-lang-genug' })).statusCode, 200);
  delete process.env.COACH_MCP_TOKEN;
  // Das App-Login (Cookie) gilt für /mcp nicht und umgekehrt
  assert.equal((await app.inject({ method: 'GET', url: '/mcp' })).statusCode, 405);
});

test('initialize, notifications and tools/list follow the MCP shape; no delete tool', async () => {
  const init = (await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '1' } })).json();
  assert.equal(init.result.protocolVersion, '2025-03-26');
  assert.equal(init.result.serverInfo.name, 'coach-mcp');
  const note = await app.inject({ method: 'POST', url: '/mcp', payload: { jsonrpc: '2.0', method: 'notifications/initialized' } });
  assert.equal(note.statusCode, 202);
  const names = (await rpc('tools/list')).json().result.tools.map((t: any) => t.name).sort();
  assert.deepEqual(names, ['check_import', 'create_exercise', 'create_plan', 'create_workout', 'delete_activity', 'get_equipment', 'get_exercises', 'get_plans', 'get_progress', 'get_sessions', 'get_workout', 'list_activities', 'list_workouts', 'log_activity', 'mark_note_handled', 'update_activity', 'update_workout']);
  // Löschen gibt es nur für manuelle Einheiten; Coach-Trainings bleiben ohne Lösch- und Aktivierwerkzeug.
  assert.deepEqual(names.filter((n: string) => /delete|remove|activate/.test(n)), ['delete_activity']);
  assert.equal((await rpc('nope/method')).json().error.code, -32601);
});

test('create_plan from a studio photo: plan and workout arrive as drafts from source claude', async () => {
  const r = await call('create_plan', {
    exercises: [{ name: 'Beinpresse', location: 'gym', equipment: ['Fitnessstudio'] }],
    workouts: [{ name: 'Studio B', category: 'strength', format: 'strength', location: 'gym', intensity: 'moderate', est_minutes: 45,
      items: [{ exercise: 'Beinpresse', sets: 3, reps: 12 }, { exercise: 'Liegestütze', sets: 3, reps: 10 }] }],
    plan: { name: 'Studio Februar', valid_from: '2027-02-01', valid_to: '2027-02-28', workouts: ['Studio B'] },
  });
  assert.equal(r.isError, false);
  const plans = JSON.parse((await call('get_plans')).content[0].text);
  assert.deepEqual(plans.find((p: any) => p.name === 'Studio Februar'), { name: 'Studio Februar', status: 'draft', valid_from: '2027-02-01', valid_to: '2027-02-28', workouts: ['Studio B'] });
  const drafts = JSON.parse((await call('list_workouts', { status: 'draft' })).content[0].text);
  const b = drafts.find((w: any) => w.name === 'Studio B');
  assert.equal(b.source, 'claude');
  assert.equal(b.items, 2);
});

test('create_workout refuses what breaks the Grundidee and saves nothing', async () => {
  const before = JSON.parse((await call('list_workouts')).content[0].text).length;
  const r = await call('create_workout', { workout: { name: 'Lauf 45 @ 7:00', category: 'cardio', format: 'guided', location: 'away', intensity: 'easy',
    est_minutes: 45, runs_on: 'garmin', items: [{ label: 'Laufen', duration_s: 2700 }] } });
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /ohne Vorgaben/);
  assert.equal(JSON.parse((await call('list_workouts')).content[0].text).length, before);
});

test('read tools: workout detail, equipment, sessions; unknown workout is a tool error', async () => {
  const kl = JSON.parse((await call('get_workout', { name: 'king leonidas' })).content[0].text);
  assert.equal(kl.items.length, 9);
  assert.equal(kl.items[0].exercise, 'Rows');
  const eq = JSON.parse((await call('get_equipment')).content[0].text);
  assert.ok(eq.some((e: any) => e.name === 'Kettlebells' && e.weights_kg.length > 0));
  assert.deepEqual(JSON.parse((await call('get_sessions', { days: 7 })).content[0].text), []);
  assert.equal((await call('get_workout', { name: 'Gibt es nicht' })).isError, true);
});

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, type Db } from './db.ts';
import { mcpTools } from './mcp.ts';

let dir: string;
let db: Db;
before(() => {
  dir = mkdtempSync(join(tmpdir(), 'coach-mcp-tools-'));
  db = openDb(join(dir, 'tools.db'));
});
after(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const tool = (name: string) => {
  const t = mcpTools(db).find((x) => x.name === name);
  assert.ok(t, `Werkzeug ${name} fehlt`);
  return t;
};

test('create_exercise legt eine Übung an und lehnt Doppelte ab', () => {
  const r = tool('create_exercise').run({ name: 'Test Kniebeuge MCP', location: 'gym', equipment: [], cues: ['Brust hoch'] }) as { created: { exercises: number } };
  assert.equal(r.created.exercises, 1);
  assert.throws(() => tool('create_exercise').run({ name: 'Test Kniebeuge MCP', location: 'gym' }), /Nicht gespeichert/);
});

test('create_exercise ohne Pflichtfeld wird abgelehnt', () => {
  assert.throws(() => tool('create_exercise').run({ name: 'Ohne Ort' }), /Nicht gespeichert|location/);
});

test('Lösch-Werkzeug nur für manuelle Einheiten', () => {
  const names = mcpTools(db).map((t) => t.name);
  assert.deepEqual(names.filter((n) => /delete|remove|lösch/i.test(n)), ['delete_activity']);
});

test('update_workout: Notiz umsetzen (Rundenpause, Wiederholungen), Prüfung wie in der App, Geräte-Workouts gesperrt', () => {
  const before = tool('get_workout').run({ name: 'King Leonidas' }) as any;
  const items = before.items.map((it: any, i: number) => (i === 0 ? { ...it, reps: 6 } : it));
  const r = tool('update_workout').run({ name: 'king leonidas', rest_between_rounds_s: 105, items }) as any;
  assert.equal(r.ok, true);
  const after = tool('get_workout').run({ name: 'King Leonidas' }) as any;
  assert.equal(after.rest_between_rounds_s, 105);
  assert.equal(after.items[0].reps, 6);
  assert.equal(after.status, before.status);
  assert.throws(() => tool('update_workout').run({ name: 'King Leonidas', rounds: 0 }), /Runden: 1 bis 20/);
  assert.throws(() => tool('update_workout').run({ name: 'King Leonidas', items: [{ exercise: 'Gibt es nicht', reps: 5 }] }), /gibt es nicht/);
  assert.throws(() => tool('update_workout').run({ name: 'Laufen', new_name: 'Laufen lang' }), /Gerät/);
});

test('get_sessions open_notes + mark_note_handled: jede Notiz genau einmal', async () => {
  const { syncSessions, loadBootstrap } = await import('./service.ts');
  const w = loadBootstrap(db).workouts.find((x) => x.name === 'King Leonidas')!;
  const t = new Date(Date.now() - 3600_000).toISOString();
  syncSessions(db, [
    { uuid: 'n1', workout_id: w.id, workout_snapshot: w, started_at: t, finished_at: new Date().toISOString(), rpe: 7, rating: null, stars: 4, note: 'Pause kürzer, 1:45 reicht', entries: [] },
    { uuid: 'n2', workout_id: w.id, workout_snapshot: w, started_at: t, finished_at: new Date().toISOString(), rpe: 7, rating: null, stars: 4, note: null, entries: [] },
  ]);
  const open = tool('get_sessions').run({ days: 2, open_notes: true }) as any[];
  assert.deepEqual(open.map((s) => s.uuid), ['n1']);
  tool('mark_note_handled').run({ uuid: 'n1', result: 'King Leonidas: Rundenpause 2:00 → 1:45' });
  assert.deepEqual(tool('get_sessions').run({ days: 2, open_notes: true }), []);
  const all = tool('get_sessions').run({ days: 2 }) as any[];
  assert.equal(all.find((s) => s.uuid === 'n1').note_result, 'King Leonidas: Rundenpause 2:00 → 1:45');
  assert.throws(() => tool('mark_note_handled').run({ uuid: 'n2', result: 'x' }), /Keine Einheit/);
});

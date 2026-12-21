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

test('kein Lösch-Werkzeug im Katalog', () => {
  const names = mcpTools(db).map((t) => t.name);
  assert.ok(!names.some((n) => /delete|remove|lösch/i.test(n)));
});

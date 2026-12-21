import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, type Db } from './db.ts';
import { buildApp } from './app.ts';
import { mcpSecretPath } from './mcp.ts';

process.env.GARMIN = '0';
process.env.WEATHER = '0';
const SECRET = 'a'.repeat(20) + 'Zz09_-' + 'b'.repeat(10);

let dir: string;
let db: Db;
let app: ReturnType<typeof buildApp>;

before(() => {
  delete process.env.COACH_MCP_TOKEN;
  process.env.COACH_MCP_PFAD = SECRET;
  dir = mkdtempSync(join(tmpdir(), 'coach-mcp-path-'));
  db = openDb(join(dir, 'path.db'));
  app = buildApp(db, { auth: { password: 'pw', secret: Buffer.from('test-secret'), everywhere: false } });
});
after(async () => {
  await app.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
  delete process.env.COACH_MCP_PFAD;
});

const ping = (url: string, headers: Record<string, string> = {}) =>
  app.inject({ method: 'POST', url, headers: { 'content-type': 'application/json', ...headers }, payload: { jsonrpc: '2.0', id: 1, method: 'ping' } });

test('secret path: weak or malformed values switch the path off', () => {
  assert.equal(mcpSecretPath(''), null);
  assert.equal(mcpSecretPath('kurz'), null);
  assert.equal(mcpSecretPath('a'.repeat(40) + '/x'), null);
  assert.equal(mcpSecretPath(SECRET), SECRET);
});

test('secret path works through the proxy without a token', async () => {
  const proxy = { 'x-forwarded-for': '84.115.20.7' };
  assert.equal((await ping(`/${SECRET}/mcp`, proxy)).statusCode, 200);
  assert.equal((await app.inject({ method: 'GET', url: `/${SECRET}/mcp`, headers: proxy })).statusCode, 405);
});

test('plain /mcp over the proxy stays closed without the bearer token', async () => {
  assert.equal((await ping('/mcp', { 'x-forwarded-for': '84.115.20.7' })).statusCode, 403);
});

test('a wrong secret path does not exist', async () => {
  assert.equal((await ping(`/${'x'.repeat(40)}/mcp`, { 'x-forwarded-for': '84.115.20.7' })).statusCode, 404);
});

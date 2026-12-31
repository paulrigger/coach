import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from './db.ts';
import { getMyWhoosh, setMyWhoosh } from './settings.ts';

test('MyWhoosh-Zugang: Einstellung schlägt .env, Entfernen fällt auf .env zurück, nichts ohne beides', () => {
  const dir = mkdtempSync(join(tmpdir(), 'coach-mw-'));
  const db = openDb(join(dir, 'c.db'));
  try {
    const env = { MYWHOOSH_USERNAME: 'env-user', MYWHOOSH_PASSWORD: 'env-pw' } as NodeJS.ProcessEnv;
    assert.deepEqual(getMyWhoosh(db, {}), { creds: null, source: null });
    assert.deepEqual(getMyWhoosh(db, env), { creds: { username: 'env-user', password: 'env-pw' }, source: 'env' });

    setMyWhoosh(db, { username: ' paul@example.at ', password: 'geheim' });
    assert.deepEqual(getMyWhoosh(db, env), { creds: { username: 'paul@example.at', password: 'geheim' }, source: 'setting' });

    setMyWhoosh(db, null);
    assert.equal(getMyWhoosh(db, env).source, 'env');
    assert.equal(getMyWhoosh(db, {}).source, null);
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
});

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, type Db } from './db.ts';
import { applyPlanDates } from './transfer.ts';

let dir: string;
let db: Db;
before(() => {
  dir = mkdtempSync(join(tmpdir(), 'coach-plan-dates-'));
  db = openDb(join(dir, 'dates.db'));
});
after(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const add = (name: string, from: string | null, to: string | null, status: string) =>
  Number(db.prepare('INSERT INTO plans (name, valid_from, valid_to, status) VALUES (?, ?, ?, ?)').run(name, from, to, status).lastInsertRowid);
const status = (id: number) => (db.prepare('SELECT status FROM plans WHERE id = ?').get(id) as { status: string }).status;

test('Entwurf wird aktiv, sobald der Zeitraum begonnen hat', () => {
  const now = add('Januar', '2027-01-01', '2027-01-31', 'draft');
  const later = add('Februar', '2027-02-01', '2027-02-28', 'draft');
  applyPlanDates(db, '2027-01-15');
  assert.equal(status(now), 'active');
  assert.equal(status(later), 'draft');
});

test('aktiver Plan mit Ende vor heute wird pausiert', () => {
  const old = add('Dezember alt', '2026-12-01', '2026-12-31', 'active');
  applyPlanDates(db, '2027-01-15');
  assert.equal(status(old), 'paused');
});

test('von Hand pausierter Plan im laufenden Zeitraum bleibt pausiert', () => {
  const manual = add('Manuell', '2027-01-01', '2027-01-31', 'paused');
  applyPlanDates(db, '2027-01-15');
  assert.equal(status(manual), 'paused');
});

test('ohne Beginn wird nichts automatisch aktiv; zweiter Lauf ändert nichts', () => {
  const open = add('ohne Datum', null, null, 'draft');
  assert.equal(applyPlanDates(db, '2027-01-15'), 0);
  assert.equal(status(open), 'draft');
});

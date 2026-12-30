import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from './db.ts';
import { createManual, deleteManual, getManual, listManual, updateManual } from './manual.ts';
import { doneToday, vienna } from './service.ts';

process.env.GARMIN = '0';
process.env.WEATHER = '0';

function fresh() {
  const dir = mkdtempSync(join(tmpdir(), 'coach-manual-'));
  const db = openDb(join(dir, 'c.db'));
  return { db, done: () => { db.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test('Einheit anlegen, korrigieren, löschen (Chat und App nutzen dieselben Funktionen)', () => {
  const { db, done } = fresh();
  try {
    const now = new Date('2027-01-08T10:00:00Z');
    const r = createManual(db, { date: '2027-01-08', kind: 'ski', minutes: 240, rpe: 7, note: 'Piste' }, now);
    assert.ok(r.ok);
    const id = r.ok ? r.id : 0;
    assert.equal(getManual(db, id)?.kind, 'ski');

    // Korrektur: Dauer ändern, Anstrengung entfernen (rpe null), Notiz unverändert
    assert.deepEqual(updateManual(db, id, { minutes: 210, rpe: null }, now), { ok: true });
    const cur = getManual(db, id)!;
    assert.equal(cur.minutes, 210);
    assert.equal(cur.rpe, null);
    assert.equal(cur.note, 'Piste');

    assert.equal(listManual(db, 60, now).length, 1);
    assert.equal(deleteManual(db, id), true);
    assert.equal(deleteManual(db, id), false);
    assert.equal(getManual(db, id), null);
  } finally { done(); }
});

test('Ungültige Eingaben werden abgewiesen, unbekannte ID meldet notFound', () => {
  const { db, done } = fresh();
  try {
    const bad = createManual(db, { date: '2027-01-08', kind: 'surf' as never, minutes: 60 });
    assert.equal(bad.ok, false);
    const miss = updateManual(db, 999, { minutes: 30 });
    assert.equal(miss.ok, false);
    assert.equal(miss.ok ? false : miss.notFound, true);
  } finally { done(); }
});

test('Heute eingetragene Einheit erscheint in Heute erledigt, ohne Uhr-Zeitraum', () => {
  const { db, done } = fresh();
  try {
    const now = new Date();
    const today = vienna(now);
    createManual(db, { date: today, kind: 'climb', minutes: 90, rpe: 6, note: null }, now);
    const d = doneToday(db, now).find((x) => x.uuid.startsWith('manual-'));
    assert.ok(d, 'manuelle Einheit fehlt in doneToday');
    assert.equal(d!.watch, 'manual');
    assert.equal(d!.name, 'Klettern');
    assert.equal(d!.category, 'bodyweight');
    assert.equal(d!.minutes, 90);
    assert.equal(d!.rpe, 6);
  } finally { done(); }
});

test('Einheit von gestern landet nicht in Heute erledigt', () => {
  const { db, done } = fresh();
  try {
    const now = new Date();
    createManual(db, { date: '2000-01-01', kind: 'hike', minutes: 120, rpe: null, note: null }, now);
    assert.equal(doneToday(db, now).some((x) => x.uuid.startsWith('manual-')), false);
  } finally { done(); }
});

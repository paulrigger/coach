import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateManual } from './manual.ts';

test('validateManual: gültige Einheit ohne Fehler', () => {
  assert.deepEqual(validateManual({ date: '2027-01-08', kind: 'ski', minutes: 240, rpe: 7, note: 'Piste' }), []);
  assert.deepEqual(validateManual({ date: '2027-01-08', kind: 'climb', minutes: 90, rpe: null, note: null }), []);
});

test('validateManual: Pflichtfelder bei neuen Einheiten', () => {
  assert.deepEqual(validateManual({}), ['date fehlt', 'kind fehlt', 'minutes fehlt']);
  assert.deepEqual(validateManual({}, true), []);
});

test('validateManual: Grenzen und Formate', () => {
  assert.ok(validateManual({ date: '8.1.2027' }, true).some((e) => e.startsWith('date')));
  assert.ok(validateManual({ kind: 'surf' as never }, true).some((e) => e.startsWith('kind')));
  assert.ok(validateManual({ minutes: 0 }, true).some((e) => e.startsWith('minutes')));
  assert.ok(validateManual({ minutes: 1441 }, true).some((e) => e.startsWith('minutes')));
  assert.ok(validateManual({ minutes: 12.5 }, true).some((e) => e.startsWith('minutes')));
  assert.ok(validateManual({ rpe: 0 }, true).some((e) => e.startsWith('rpe')));
  assert.ok(validateManual({ rpe: 11 }, true).some((e) => e.startsWith('rpe')));
  assert.ok(validateManual({ note: 'x'.repeat(301) }, true).some((e) => e.startsWith('note')));
});

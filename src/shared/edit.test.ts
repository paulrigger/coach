import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyEdit, editOf, isEditable, sameShape, validateEdit } from './edit.ts';
import type { Workout } from './types.ts';

const W: Workout = {
  id: 1, name: 'King Leonidas', category: 'kettlebell', format: 'flow', location: 'home', intensity: 'hard', est_minutes: 35,
  rounds: 5, rest_between_rounds_s: 120, status: 'active', source: 'seed', created_at: '', equipment_ids: [], hint: null, runs_on: null,
  items: [
    { id: 11, position: 1, block: 'A', exercise_id: 3, label: null, sets: null, reps: 5, duration_s: null, distance_m: null, target_weight_kg: null, target_zone: null, rest_s: null, note: null },
    { id: 12, position: 2, block: 'A', exercise_id: 4, label: null, sets: null, reps: 10, duration_s: null, distance_m: null, target_weight_kg: null, target_zone: null, rest_s: null, note: null },
  ],
};

test('edit round trip keeps the workout; valid edit has no problems', () => {
  const e = editOf(W);
  assert.deepEqual(validateEdit(e, W), []);
  const back = applyEdit(W, e);
  assert.deepEqual(back.items.map((i) => [i.id, i.position, i.reps]), [[11, 1, 5], [12, 2, 10]]);
});

test('changed numbers apply; positions renumbered after removing an item', () => {
  const e = editOf(W);
  e.rest_between_rounds_s = 90;
  e.items[1].reps = 8;
  e.items.shift();
  const w2 = applyEdit(W, e);
  assert.equal(w2.rest_between_rounds_s, 90);
  assert.deepEqual(w2.items.map((i) => [i.position, i.exercise_id, i.reps]), [[1, 4, 8]]);
});

test('bad values are named in German', () => {
  const e = editOf(W);
  e.rounds = 0;
  e.items[0].reps = 2.5;
  e.items[1].rest_s = 2000;
  e.name = ' ';
  const errs = validateEdit(e, W);
  assert.ok(errs.includes('Name fehlt'));
  assert.ok(errs.includes('Runden: 1 bis 20'));
  assert.ok(errs.includes('Übung 1: Wiederholungen ganzzahlig'));
  assert.ok(errs.includes('Übung 2: Pause 0 bis 15 Minuten'));
});

test('device workouts are not editable (Grundidee)', () => {
  assert.equal(isEditable({ runs_on: 'garmin' }), false);
  assert.equal(isEditable({ runs_on: 'smartrow' }), false);
  assert.equal(isEditable({ runs_on: null }), true);
  assert.ok(validateEdit(editOf(W), { format: 'flow', runs_on: 'free' }).length > 0);
});

test('in-session edits keep the shape: numbers yes, swapping or removing exercises no', () => {
  const a = editOf(W);
  const b = editOf(W);
  b.items[0].reps = 7;
  assert.equal(sameShape(a, b), true);
  b.items.reverse();
  assert.equal(sameShape(a, b), false);
});

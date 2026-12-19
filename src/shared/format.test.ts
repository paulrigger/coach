import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guidedSteps, roundSteps, flatSteps, targetText } from './format.ts';
import type { Workout } from './types.ts';

const names = new Map<number, string>([[1, 'Rows'], [2, 'Swings']]);
const w = (over: Partial<Workout>): Workout => ({
  id: 1, name: 'x', category: 'kettlebell', format: 'flow', location: 'home', intensity: 'hard', est_minutes: 10,
  rounds: 2, rest_between_rounds_s: 60, status: 'active', source: 'seed', created_at: '', equipment_ids: [], items: [
    { id: 1, position: 1, block: 'A', exercise_id: 1, label: null, sets: null, reps: 5, duration_s: null, distance_m: null, target_weight_kg: null, target_zone: null, rest_s: null, note: null },
    { id: 2, position: 2, block: 'A', exercise_id: 2, label: 'Swing-Serie', sets: 3, reps: 10, duration_s: null, distance_m: null, target_weight_kg: null, target_zone: null, rest_s: 90, note: null },
  ], ...over,
});

test('flow/circuit: whole item list repeated once per round', () => {
  const s = roundSteps(w({}), names);
  assert.equal(s.length, 4);
  assert.deepEqual(s.map((x) => x.round), [1, 1, 2, 2]);
  assert.equal(s[1].name, 'Swing-Serie');
});

test('guided: each item expanded by sets, in item order', () => {
  const base = w({}).items;
  const noRest = [base[0], { ...base[1], rest_s: null }];
  const s = guidedSteps({ ...w({}), items: noRest, format: 'guided', rounds: null }, names);
  assert.equal(s.length, 1 + 3);
  assert.deepEqual(s.map((x) => x.set), [1, 1, 2, 3]);
});

test('guided: rest steps between sets when rest_s is set', () => {
  const items = w({ format: 'guided', rounds: null }).items;
  items[1] = { ...items[1], sets: 3, rest_s: 90, reps: null, duration_s: 180 };
  const s = guidedSteps({ ...w({}), items, rounds: null, format: 'guided' }, names);
  assert.deepEqual(s.map((x) => (x.rest ? 'R' : 'W')), ['W', 'W', 'R', 'W', 'R', 'W']);
});

test('strength: items listed once', () => {
  assert.equal(flatSteps(w({ format: 'strength', rounds: null }), names).length, 2);
});

test('target text for reps, seconds, minutes and metres', () => {
  assert.equal(targetText({ reps: 5, durationS: null, distanceM: null }), '5');
  assert.equal(targetText({ reps: null, durationS: 30, distanceM: null }), '30 s');
  assert.equal(targetText({ reps: null, durationS: 1200, distanceM: null }), '20 min');
  assert.equal(targetText({ reps: null, durationS: null, distanceM: 500 }), '500 m');
});

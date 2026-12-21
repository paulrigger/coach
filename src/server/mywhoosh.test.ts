import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPayload, isBikeWorkout, toSteps, ZONE_POWER } from './mywhoosh.ts';
import type { Workout, WorkoutItem } from '../shared/types.ts';

const item = (position: number, over: Partial<WorkoutItem>): WorkoutItem => ({
  id: position, position, block: 'A', exercise_id: null, label: `Pos ${position}`, sets: null, reps: null,
  duration_s: null, distance_m: null, target_weight_kg: null, target_zone: null, rest_s: null, note: null, ...over,
});
const workout = (items: WorkoutItem[]): Workout => ({
  id: 7, name: 'Kickr Test', category: 'cardio', format: 'guided', location: 'home', intensity: 'hard', est_minutes: 30,
  rounds: null, rest_between_rounds_s: null, status: 'draft', source: 'seed', created_at: '2026-12-20', items, equipment_ids: [], hint: null, runs_on: null,
});

test('intervals: sets with recovery in one interval group, warm-up and cool-down around', () => {
  const { steps, problems } = toSteps(workout([item(1, { duration_s: 180, sets: 3, rest_s: 120, target_zone: 'Z4' })]));
  assert.deepEqual(problems, []);
  assert.equal(steps.length, 1 + 3 + 2 + 1); // warm-up, 3 hard, 2 recovery, cool-down
  assert.equal(steps[0].StepType, 'E_WarmUp');
  assert.equal(steps[steps.length - 1].StepType, 'E_CoolDown');
  const hard = steps.filter((s) => s.Power === ZONE_POWER.Z4);
  assert.equal(hard.length, 3);
  assert.ok(hard.every((s) => s.IntervalId === 1));
  assert.deepEqual(steps.map((s) => s.Id), steps.map((_, i) => i + 1));
});

test('items without zone or duration are reported, not guessed', () => {
  const { steps, problems } = toSteps(workout([item(1, { duration_s: 60, target_zone: 'Z2' }), item(2, { label: 'Rudern 500 m', distance_m: 500 })]));
  assert.equal(steps.length, 3);
  assert.deepEqual(problems, ['Rudern 500 m']);
});

test('payload: stable workout ID, step count and total time match the steps', () => {
  const { payload, time } = buildPayload('user-1', workout([item(1, { duration_s: 600, target_zone: 'Z2' })]));
  assert.ok(payload);
  const w = (payload as any).WorkoutsData[0];
  assert.equal((payload as any).UserId, 'user-1');
  assert.equal(w.Id, 976_000_007);
  assert.equal(w.StepCount, w.WorkoutStepsArray.length);
  assert.equal(w.Time, time);
  assert.equal(time, 300 + 600 + 300);
  assert.equal(Object.keys(w.WorkoutSteps).length, w.StepCount);
});

test('payload is null when something cannot be translated', () => {
  const { payload, problems } = buildPayload('user-1', workout([item(1, { label: 'Frei', duration_s: 60 })]));
  assert.equal(payload, null);
  assert.deepEqual(problems, ['Frei']);
});

test('only bike workouts are sendable: rowing with zones is not a bike workout', () => {
  const bike = new Set([5]);
  const row: Workout = { ...workout([item(1, { target_zone: 'Z4', duration_s: 240 })]), category: 'rowing', equipment_ids: [9] };
  const cardioRow: Workout = { ...workout([item(1, { target_zone: 'Z4', duration_s: 240 })]), equipment_ids: [9] };
  const kickr: Workout = { ...workout([item(1, { target_zone: 'Z4', duration_s: 240 })]), equipment_ids: [5] };
  assert.equal(isBikeWorkout(row, bike), false);
  assert.equal(isBikeWorkout(cardioRow, bike), false);
  assert.equal(isBikeWorkout(kickr, bike), true);
});

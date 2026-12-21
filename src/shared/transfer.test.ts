import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateTransfer, type TransferContext } from './transfer.ts';

const CTX: TransferContext = {
  exercises: ['Swings', 'Rudern (WaterRower)'],
  equipment: ['Kettlebells', 'WaterRower', 'Fitnessstudio'],
  workouts: ['King Leonidas'],
  plans: [],
};

const studio = {
  version: 1,
  exercises: [
    { name: 'Beinpresse', location: 'gym', equipment: ['Fitnessstudio'], cues: ['Rücken an der Lehne'] },
    { name: 'Latzug', location: 'gym', equipment: ['Fitnessstudio'] },
  ],
  workouts: [{
    name: 'Studio A', category: 'strength', format: 'strength', location: 'gym', intensity: 'moderate', est_minutes: 50,
    items: [
      { exercise: 'Beinpresse', block: 'A', sets: 3, reps: 12, target_weight_kg: 80 },
      { exercise: 'latzug', block: 'A', sets: 3, reps: 10 },
    ],
  }],
  plans: [{ name: 'Studio Jänner', valid_from: '2027-01-01', valid_to: '2027-01-31', workouts: ['Studio A'] }],
};

test('a studio plan with new exercises validates and is normalised', () => {
  const r = validateTransfer(studio, CTX);
  assert.deepEqual(r.errors, []);
  assert.equal(r.ok, true);
  assert.deepEqual(r.summary, { newExercises: ['Beinpresse', 'Latzug'], workouts: ['Studio A'], plans: ['Studio Jänner'] });
  assert.equal(r.payload.workouts[0].items[1].rest_s, null);
  assert.equal(r.payload.workouts[0].items[0].block, 'A');
});

test('unknown exercise, equipment and duplicate workout names are errors', () => {
  const r = validateTransfer({
    exercises: [{ name: 'Kabelzug', location: 'gym', equipment: ['Kabelturm'] }],
    workouts: [{ name: 'king leonidas', category: 'kettlebell', format: 'flow', location: 'home', intensity: 'hard', est_minutes: 30,
      items: [{ exercise: 'Snatch', reps: 5 }] }],
  }, CTX);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('Gerät „Kabelturm“')));
  assert.ok(r.errors.some((e) => e.includes('Übung „Snatch“')));
  assert.ok(r.errors.some((e) => e.includes('gibt es schon')));
});

test('bad enums and ranges are reported per field', () => {
  const r = validateTransfer({ workouts: [{ name: 'X', category: 'yoga', format: 'flow', location: 'moon', intensity: 'brutal', est_minutes: 0,
    items: [{ label: 'A', reps: -1, target_zone: 'Z9' }] }] }, CTX);
  for (const f of ['category', 'location', 'intensity', 'est_minutes', 'reps', 'target_zone']) assert.ok(r.errors.some((e) => e.includes(f)), f);
});

test('Grundidee: Garmin runs and free rides carry no targets; SmartRow needs its preset', () => {
  const base = { category: 'cardio', format: 'guided', location: 'away', intensity: 'easy', est_minutes: 45 } as const;
  const r = validateTransfer({ workouts: [
    { ...base, name: 'Lauf 45 min @ 7:00', runs_on: 'garmin', items: [{ label: 'Laufen', duration_s: 2700, target_zone: 'Z2' }] },
    { ...base, name: 'Ausfahrt mit Watt', runs_on: 'free', items: [{ label: 'Ausfahrt', target_zone: 'Z3' }] },
    { ...base, name: 'Rudern Builder', location: 'home', category: 'rowing', runs_on: 'smartrow', items: [{ exercise: 'Rudern (WaterRower)', duration_s: 600 }] },
  ] }, CTX);
  assert.equal(r.errors.filter((e) => e.includes('ohne Vorgaben')).length, 2);
  assert.ok(r.errors.some((e) => e.includes('exakte Preset')));
});

test('plans must reference known workouts; empty or wrong payloads fail early', () => {
  const r = validateTransfer({ plans: [{ name: 'P', workouts: ['Gibt es nicht'] }] }, CTX);
  assert.ok(r.errors.some((e) => e.includes('„Gibt es nicht“')));
  assert.equal(validateTransfer({}, CTX).ok, false);
  assert.equal(validateTransfer([], CTX).ok, false);
  assert.equal(validateTransfer({ version: 2, workouts: [] }, CTX).ok, false);
  assert.ok(validateTransfer({ plans: [{ name: 'Alt', workouts: ['King Leonidas'] }] }, CTX).ok);
});

test('import warns when the stated minutes do not match the content', () => {
  const r = validateTransfer({ workouts: [{ name: 'Dünn', category: 'kettlebell', format: 'flow', location: 'home', intensity: 'easy', est_minutes: 25,
    rounds: 2, items: [{ exercise: 'Swings', reps: 10 }] }] }, CTX);
  assert.equal(r.ok, true);
  assert.ok(r.warnings.some((w) => w.includes('angegeben 25 min')));
  assert.ok(r.warnings.some((w) => w.includes('zu kurz')));
});

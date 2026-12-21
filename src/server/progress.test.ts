import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarizeProgress, type ProgressRow } from './progress.ts';

const row = (over: Partial<ProgressRow>): ProgressRow => ({
  sessionId: 1, startedAt: '2026-12-01T10:00:00.000Z', exercise: 'Liegestütze', kind: 'set', reps: 10, weight_kg: null, duration_s: null, ...over,
});

test('Sätze je Sitzung: beste und Gesamtwiederholungen, Gewicht, Zeit', () => {
  const [ex] = summarizeProgress([
    row({ reps: 10 }), row({ reps: 12 }), row({ reps: 8, weight_kg: 5 }),
  ]);
  assert.equal(ex.exercise, 'Liegestütze');
  assert.deepEqual(ex.sessions[0], { date: '2026-12-01', sets: 3, bestReps: 12, totalReps: 30, maxWeightKg: 5, totalDurationS: null });
});

test('Pausen und Runden-Marker zählen nicht', () => {
  const out = summarizeProgress([
    row({ kind: 'rest', reps: null, duration_s: 60, exercise: 'Liegestütze' }),
    row({ kind: 'round', reps: null, duration_s: 300, exercise: 'Liegestütze' }),
    row({ kind: 'set', reps: 9 }),
  ]);
  assert.equal(out[0].sessions[0].sets, 1);
  assert.equal(out[0].sessions[0].totalDurationS, null);
});

test('Zeitübungen: Gesamtzeit je Sitzung', () => {
  const [ex] = summarizeProgress([
    row({ exercise: 'Plank', kind: 'step', reps: null, duration_s: 45 }),
    row({ exercise: 'Plank', kind: 'step', reps: null, duration_s: 60 }),
  ]);
  assert.equal(ex.sessions[0].totalDurationS, 105);
  assert.equal(ex.sessions[0].bestReps, null);
});

test('Verlauf über Sitzungen: erste und letzte, chronologisch, mehrere Übungen alphabetisch', () => {
  const out = summarizeProgress([
    row({ sessionId: 2, startedAt: '2026-12-15T10:00:00.000Z', reps: 14 }),
    row({ sessionId: 1, startedAt: '2026-12-01T10:00:00.000Z', reps: 8 }),
    row({ sessionId: 3, exercise: 'Kniebeuge', startedAt: '2026-12-10T10:00:00.000Z', reps: 20 }),
  ]);
  assert.deepEqual(out.map((e) => e.exercise), ['Kniebeuge', 'Liegestütze']);
  const lie = out[1];
  assert.equal(lie.first?.bestReps, 8);
  assert.equal(lie.last?.bestReps, 14);
  assert.equal(lie.sessions.length, 2);
});

test('leere Eingabe ergibt keine Übungen', () => {
  assert.deepEqual(summarizeProgress([]), []);
});

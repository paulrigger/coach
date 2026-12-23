import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emomSteps, timedSteps } from './format.ts';
import { estimateMinutes, itemLine, structureLine, structureShort } from './structure.ts';
import { currentPhase, cuesFor } from './voice.ts';
import { validateEdit, editOf } from './edit.ts';
import type { Workout } from './types.ts';

const item = (position: number, exercise_id: number, reps: number, note: string | null = null, duration_s: number | null = null) => ({
  id: position, position, block: 'A', exercise_id, label: null, sets: null, reps, duration_s, distance_m: null, target_weight_kg: null, target_zone: null, rest_s: null, note,
});
const W: Workout = {
  id: 9, name: 'Rücken EMOM', category: 'kettlebell', format: 'emom', location: 'home', intensity: 'moderate', est_minutes: 20,
  rounds: 5, rest_between_rounds_s: null, status: 'active', source: 'seed', created_at: '', equipment_ids: [], hint: null, runs_on: null,
  items: [item(1, 1, 10, '5 je Seite'), item(2, 2, 10), item(3, 3, 15), item(4, 4, 10, '5 je Seite')],
};
const names = new Map([[1, 'Gorilla Rows'], [2, 'Pullover im Knien'], [3, 'Swings'], [4, 'Halos (abwechselnd)']]);

test('EMOM: 5 Runden × 4 Übungen, je 60 s, Wdh. bleiben Vorgabe', () => {
  const st = emomSteps(W, names);
  assert.equal(st.length, 20);
  assert.deepEqual(st.slice(0, 5).map((s) => [s.name, s.reps, s.durationS, s.round]),
    [['Gorilla Rows', 10, 60, 1], ['Pullover im Knien', 10, 60, 1], ['Swings', 15, 60, 1], ['Halos (abwechselnd)', 10, 60, 1], ['Gorilla Rows', 10, 60, 2]]);
  assert.ok(st.every((s) => s.emom));
  assert.equal(timedSteps(W, names).length, 20);
});

test('EMOM: 20 Minuten, Texte für Ablauf und Kachel', () => {
  assert.equal(estimateMinutes(W), 20);
  assert.equal(structureLine(W), 'EMOM · Jede Minute eine Übung, Rest des Intervalls ist Pause · 5 Runden à 4 min');
  assert.equal(itemLine(W, W.items[0]), '10 Wdh. in 1 min · 5 je Seite');
  assert.equal(structureShort(W), 'EMOM · 5 Runden');
  const w90 = { ...W, items: W.items.map((it) => ({ ...it, duration_s: 90 })) };
  assert.equal(estimateMinutes(w90), 30);
});

test('EMOM: Ansage mit Runde, Name und Wiederholungen; Piep 3-2-1 vor jedem Minutenende', () => {
  const st = emomSteps(W, names);
  const p = { index: 4, round: 1, stepStartMs: 0, elapsedS: 0, runningSince: 240_000, restStartMs: null, restEndMs: null, setRestEndMs: null };
  const ph = currentPhase('emom', 5, p, st, 4)!;
  assert.equal(ph.announce, 'Runde 2 von 5. Gorilla Rows. 10 Wiederholungen');
  assert.equal(ph.endMs, 300_000);
  assert.deepEqual(cuesFor(ph).map((c) => c.text), ['Runde 2 von 5. Gorilla Rows. 10 Wiederholungen', 'Piep', 'Piep', 'Piep']);
  const p2 = { ...p, index: 5, runningSince: 300_000 };
  assert.equal(currentPhase('emom', 5, p2, st, 5)!.announce, 'Pullover im Knien. 10 Wiederholungen');
});

test('EMOM bearbeiten: Wiederholungen Pflicht, Intervall 10 s bis 10 min', () => {
  const e = editOf(W);
  assert.deepEqual(validateEdit(e, W), []);
  e.items[0].reps = null;
  e.items[1].duration_s = 5;
  const errs = validateEdit(e, W);
  assert.ok(errs.includes('Übung 1: Wiederholungen angeben (EMOM)'));
  assert.ok(errs.includes('Übung 2: Intervall 10 s bis 10 Minuten'));
});

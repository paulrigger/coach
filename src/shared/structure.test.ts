import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimateMinutes, estimateSeconds, itemLine, roundPauseLine, structureLine, structureShort, targetOf } from './structure.ts';

const it = (o: Record<string, unknown> = {}) =>
  ({ sets: null, reps: null, duration_s: null, distance_m: null, rest_s: null, target_zone: null, note: null, ...o }) as any;
const w = (format: string, o: Record<string, unknown> = {}) =>
  ({ format, rounds: null, rest_between_rounds_s: null, items: [it()], runs_on: null, ...o }) as any;

test('targets always carry a unit', () => {
  assert.equal(targetOf(it({ reps: 8 })), '8 Wdh.');
  assert.equal(targetOf(it({ duration_s: 150 })), '2 min 30 s');
  assert.equal(targetOf(it({ distance_m: 500 })), '500 m');
});

test('flow / circuit: rounds, exercises back to back, pause after each round – also as its own line in the list', () => {
  const kl = w('flow', { rounds: 5, rest_between_rounds_s: 150 });
  assert.equal(structureLine(kl), '5 Runden · Übungen direkt hintereinander · Pause 2 min 30 s nach jeder Runde');
  assert.equal(itemLine(kl, it({ reps: 5 })), '5 Wdh.');
  assert.equal(roundPauseLine(kl), 'Pause 2 min 30 s · dann nächste Runde');
  const c = w('circuit', { rounds: 4, rest_between_rounds_s: null });
  assert.equal(structureLine(c), '4 Runden · Stationen direkt hintereinander · ohne Pause zwischen den Runden');
  assert.equal(roundPauseLine(c), 'Ohne Pause in die nächste Runde');
  assert.equal(roundPauseLine(w('flow', { rounds: 1 })), null);
});

test('strength: sets with pause after each set, or explicitly without', () => {
  const s = w('strength');
  assert.equal(structureLine(s), 'Übung für Übung: alle Sätze einer Übung, dann die nächste');
  assert.equal(itemLine(s, it({ sets: 3, reps: 8, rest_s: 90 })), '3 Sätze × 8 Wdh. · Pause 1 min 30 s nach jedem Satz');
  assert.equal(itemLine(s, it({ sets: 2, duration_s: 30 })), '2 Sätze × 30 s · ohne Pause');
  assert.equal(itemLine(s, it({ reps: 10 })), '10 Wdh. · 1 Satz');
});

test('guided: intervals as sets with pause between, single steps plain, zone and note spelled out', () => {
  const g = w('guided', { items: [it({ sets: 6 })] });
  assert.equal(structureLine(g), 'Intervalle: Satz, Pause, nächster Satz');
  assert.equal(structureLine(w('guided', { items: [it({ sets: 2 }), it()] })), 'Schritt für Schritt: alle Sätze einer Übung, dann die nächste');
  assert.equal(itemLine(g, it({ sets: 6, duration_s: 150, rest_s: 60, target_zone: 'Z4' })), '6 Sätze × 2 min 30 s · Pause 1 min zwischen den Sätzen · Zone 4');
  assert.equal(itemLine(g, it({ duration_s: 1200, target_zone: 'Z2' })), '20 min · Zone 2');
  assert.equal(itemLine(g, it({ duration_s: 60, rest_s: 60 })), '1 min · danach Pause 1 min');
  assert.equal(itemLine(g, it({ sets: 2, duration_s: 40, note: 'je Seite' })), '2 Sätze × 40 s · ohne Pause · je Seite');
  assert.equal(structureLine(w('guided')), 'Schritt für Schritt');
});

test('Garmin run and free ride show no targets', () => {
  assert.equal(structureLine(w('guided', { runs_on: 'garmin' })), 'Pace und Dauer gibt die Uhr vor');
  assert.equal(itemLine(w('guided', { runs_on: 'free' }), it()), '');
});

test('short form for the tile', () => {
  assert.equal(structureShort(w('flow', { rounds: 5 })), '5 Runden');
  assert.equal(structureShort(w('guided', { items: [it({ sets: 6 })] })), '6 Sätze');
  assert.equal(structureShort(w('strength', { items: [it({ sets: 3 }), it({ sets: 3 }), it({ sets: 3 })] })), '3 Übungen × 3 Sätze');
  assert.equal(structureShort(w('guided', { items: [it({ duration_s: 1200 })] })), '');
  assert.equal(structureShort(w('guided', { items: [it({ duration_s: 60 }), it({ duration_s: 120 }), it({ duration_s: 60 })] })), '3 Schritte');
  assert.equal(structureShort(w('guided', { runs_on: 'garmin' })), '');
});

test('estimate: rounds with pauses between, strength pause after each set, guided between sets, sides count double', () => {
  const kl = { format: 'flow', rounds: 5, rest_between_rounds_s: 150, items: [...Array(7)].map(() => it({ reps: 5 })).concat([it({ reps: 10 }), it({ reps: 10 })]) } as any;
  // Runde: 7×(15+10) + 2×(30+10) = 255 s; 5 Runden + 4 Pausen à 150 s = 1875 s ≈ 31 min
  assert.equal(estimateMinutes(kl), 31);
  const kraft = { format: 'strength', rounds: null, rest_between_rounds_s: null, items: [it({ sets: 3, reps: 8, rest_s: 90 })] } as any;
  assert.equal(estimateSeconds(kraft), 3 * (24 + 10) + 3 * 90);
  const row = { format: 'guided', rounds: null, rest_between_rounds_s: null, items: [it({ sets: 6, duration_s: 150, rest_s: 60 })] } as any;
  assert.equal(estimateSeconds(row), 6 * 160 + 5 * 60);
  const side = { format: 'guided', rounds: null, rest_between_rounds_s: null, items: [it({ sets: 2, reps: 5, note: '5 je Seite' })] } as any;
  assert.equal(estimateSeconds(side), 2 * (30 + 10));
});

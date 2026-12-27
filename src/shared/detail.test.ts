import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupRounds, totalsOf, type DetailEntry } from './detail.ts';

const e = (o: Partial<DetailEntry>): DetailEntry => ({
  item_position: null, round_or_set: 1, kind: 'station', reps: null, weight_kg: null, duration_s: null, completed_at: '2026-12-27T13:00:00Z', ...o,
});

test('Runden: Stationen, Pause davor, Summen', () => {
  const entries: DetailEntry[] = [
    e({ item_position: 1, round_or_set: 1, duration_s: 211.7 }),
    e({ item_position: 2, round_or_set: 1, reps: 20, duration_s: 103.7 }),
    e({ item_position: null, round_or_set: 2, kind: 'rest', duration_s: 120 }),
    e({ item_position: 1, round_or_set: 2, duration_s: 198.4 }),
    e({ item_position: 2, round_or_set: 2, reps: 20, duration_s: 56.4 }),
  ];
  const names = (p: number | null) => ({ name: p === 1 ? 'Ski' : 'Burpees', target: p === 1 ? '500 m' : null });
  const rounds = groupRounds(entries, names);
  assert.equal(rounds.length, 2);
  assert.equal(rounds[0].pauseBeforeS, null);
  assert.equal(rounds[0].workS, 315);
  assert.equal(rounds[0].reps, 20);
  assert.equal(rounds[1].pauseBeforeS, 120);
  assert.equal(rounds[1].stations[1].name, 'Burpees');
  assert.equal(rounds[0].stations[0].target, '500 m');
  const t = totalsOf(rounds, '2026-12-27T13:00:00Z', '2026-12-27T13:20:00Z');
  assert.equal(t.wallS, 1200);
  assert.equal(t.restS, 120);
  assert.equal(t.reps, 40);
  assert.equal(t.stations, 4);
});

test('ohne Ende: Gesamtzeit unbekannt', () => {
  assert.equal(totalsOf([], '2026-12-27T13:00:00Z', null).wallS, null);
});

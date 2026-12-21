import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activityCategory, activityLabel, garminStartMs, hoursSinceLastHard, monthGrid, rotationKey, viennaDay } from './activity.ts';
import { RULES } from './rules.ts';

test('Garmin start time is Vienna local time (winter and summer)', () => {
  assert.equal(garminStartMs('2026-12-18 17:42:18'), Date.parse('2026-12-18T16:42:18Z'));
  assert.equal(garminStartMs('2026-07-18 17:42:18'), Date.parse('2026-07-18T15:42:18Z'));
});

test('labels in German, unknown types fall back to the Garmin name', () => {
  assert.equal(activityLabel('road_biking', 'Au Rennradfahren'), 'Rennrad');
  assert.equal(activityLabel('other', 'Fitness Training'), 'Fitness Training');
  assert.equal(activityLabel('paddling', 'Bodensee Paddeln'), 'Bodensee Paddeln');
});

test('rotation: running and explicit bike types count, everyday cycling does not', () => {
  assert.equal(rotationKey('running'), 'run');
  assert.equal(rotationKey('road_biking'), 'road');
  assert.equal(rotationKey('gravel_cycling'), 'gravel');
  assert.equal(rotationKey('mountain_biking'), 'mtb');
  assert.equal(rotationKey('cycling'), null);
  assert.equal(rotationKey('indoor_cycling'), null);
  assert.equal(rotationKey(null), null);
});

test('last hard: by RPE or by average heart rate, newest wins, future ignored', () => {
  const now = Date.parse('2026-12-21T15:00:00Z');
  const h = (x: number) => now - x * 3600_000;
  const events = [
    { endMs: h(30), rpe: 9, avgHr: null },     // Coach, hart per RPE
    { endMs: h(10), rpe: null, avgHr: 151 },   // Uhr-Lauf, hart per Puls
    { endMs: h(2), rpe: null, avgHr: 135 },    // Alltagsfahrt, nicht hart
    { endMs: now + 3600_000, rpe: 10, avgHr: null },
  ];
  assert.equal(hoursSinceLastHard(events, now), 10);
  assert.equal(hoursSinceLastHard(events.slice(2), now), null);
  assert.equal(hoursSinceLastHard([{ endMs: h(5), rpe: null, avgHr: 170 }], now, { ...RULES, hardHrAvg: null }), null);
});

test('categories for watch activities', () => {
  assert.equal(activityCategory('road_biking'), 'cardio');
  assert.equal(activityCategory('running'), 'cardio');
  assert.equal(activityCategory('indoor_rowing'), 'rowing');
  assert.equal(activityCategory('other'), 'strength');
  assert.equal(activityCategory(null), 'cardio');
});

test('calendar: Vienna day, month grid starts on Monday', () => {
  assert.equal(viennaDay('2026-12-20T23:30:00Z'), '2026-12-21');
  const dec = monthGrid(2026, 12); // 1.12.2026 ist ein Dienstag
  assert.deepEqual(dec[0], [null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
  assert.equal(dec.flat().filter(Boolean).length, 31);
  assert.ok(dec.every((w) => w.length === 7));
  assert.equal(monthGrid(2027, 2).flat().filter(Boolean).length, 28);
});

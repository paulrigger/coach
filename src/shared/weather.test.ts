import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outdoorCheck, wmoLabel, type WeatherNow } from './weather.ts';

const MIN = 60_000;
const day = Date.parse('2026-12-20T00:00:00Z');
// Sonnenaufgang 07:30, Untergang 16:30 (Wien-Winter, UTC+1)
const base: WeatherNow = {
  tempC: 12, code: 2, windKmh: 10, precipMm: 0, precipProbPct: 5,
  sunriseMs: day + (6.5 * 60) * MIN, sunsetMs: day + (15.5 * 60) * MIN,
};
const at = (hh: number, mm = 0) => day + (hh * 60 + mm) * MIN;

test('mild, dry, daylight: outdoor ok', () => {
  assert.deepEqual(outdoorCheck(base, at(11), 40), { ok: true, reasons: [] });
});

test('no weather data: not ok (conservative)', () => {
  assert.equal(outdoorCheck(null, at(11), 40).ok, false);
});

test('after dusk or before dawn margin: not ok, with reason', () => {
  const dusk = outdoorCheck(base, at(15, 20), 40);
  assert.equal(dusk.ok, false);
  assert.ok(dusk.reasons.includes('Bald dunkel'));
  const dark = outdoorCheck(base, at(17), 20);
  assert.ok(dark.reasons.includes('Bald dunkel'));
  const dawn = outdoorCheck(base, at(7, 15), 30);
  assert.ok(dawn.reasons.includes('Noch zu dunkel'));
});

test('ride must end before dusk margin: shorter ride ok when time is enough', () => {
  assert.equal(outdoorCheck(base, at(14), 30).ok, true);
  assert.equal(outdoorCheck(base, at(15, 15), 60).ok, false);
  assert.equal(outdoorCheck(base, at(14), 60).ok, true);
});

test('rain now or likely: not ok', () => {
  assert.ok(outdoorCheck({ ...base, precipMm: 0.4 }, at(11), 40).reasons.includes('Regen wahrscheinlich'));
  assert.ok(outdoorCheck({ ...base, precipProbPct: 30 }, at(11), 40).reasons.includes('Regen wahrscheinlich'));
  assert.equal(outdoorCheck({ ...base, precipProbPct: 29 }, at(11), 40).ok, true);
});

test('temperature and wind limits', () => {
  assert.ok(outdoorCheck({ ...base, tempC: 2 }, at(11), 40).reasons.includes('Zu kalt'));
  assert.ok(outdoorCheck({ ...base, tempC: 33 }, at(11), 40).reasons.includes('Zu heiß'));
  assert.ok(outdoorCheck({ ...base, windKmh: 40 }, at(11), 40).reasons.includes('Zu windig'));
});

test('WMO codes map to German labels and icons', () => {
  assert.deepEqual(wmoLabel(0), { label: 'KLAR', icon: 'sun' });
  assert.equal(wmoLabel(61).label, 'REGEN');
  assert.equal(wmoLabel(95).icon, 'storm');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dailyLimit, isHardSession, reasonSentence, RULES, type DayInputs } from './rules.ts';

const base: DayInputs = { readiness: 80, sleepScore: 85, recoveryTimeH: 0, garminAgeH: 2, lastHardHoursAgo: null };
const with_ = (p: Partial<DayInputs>): DayInputs => ({ ...base, ...p });

// Jede Zeile der Tabelle aus CLAUDE.md / Auftrag
test('Readiness >= 70 allows hard', () => {
  assert.equal(dailyLimit(with_({ readiness: 70 })).maxLevel, 'hard');
});
test('Readiness 50–69 caps at moderate', () => {
  assert.equal(dailyLimit(with_({ readiness: 69 })).maxLevel, 'moderate');
  assert.equal(dailyLimit(with_({ readiness: 50 })).maxLevel, 'moderate');
});
test('Readiness < 50 caps at easy', () => {
  assert.equal(dailyLimit(with_({ readiness: 49, })).maxLevel, 'easy');
});
test('very low readiness may recommend pause', () => {
  assert.equal(dailyLimit(with_({ readiness: RULES.readinessPause - 1 })).maxLevel, 'pause');
});
test('Sleep score < 60 caps at moderate, 60 does not', () => {
  assert.equal(dailyLimit(with_({ sleepScore: 59 })).maxLevel, 'moderate');
  assert.equal(dailyLimit(with_({ sleepScore: 60 })).maxLevel, 'hard');
});
test('Hard session less than 24 h ago caps at moderate, exactly 24 h does not', () => {
  assert.equal(dailyLimit(with_({ lastHardHoursAgo: 23.9 })).maxLevel, 'moderate');
  assert.equal(dailyLimit(with_({ lastHardHoursAgo: 24 })).maxLevel, 'hard');
});
test('Recovery time > 24 h caps at easy, 24 h does not', () => {
  assert.equal(dailyLimit(with_({ recoveryTimeH: 25 })).maxLevel, 'easy');
  assert.equal(dailyLimit(with_({ recoveryTimeH: 24 })).maxLevel, 'hard');
});
test('Garmin data older than 24 h: readiness is ignored and flagged', () => {
  const l = dailyLimit(with_({ readiness: 10, garminAgeH: 25 }));
  assert.equal(l.maxLevel, 'hard');
  assert.ok(l.flags.includes('stale'));
  assert.equal(l.used.readiness, undefined);
});

// Fehlende Werte
test('missing Garmin data: no limit from Garmin, flagged no-garmin', () => {
  const l = dailyLimit({ readiness: null, sleepScore: null, recoveryTimeH: null, garminAgeH: null, lastHardHoursAgo: null });
  assert.equal(l.maxLevel, 'hard');
  assert.ok(l.flags.includes('no-garmin'));
});
test('Garmin present but no readiness value: flagged, not capped', () => {
  const l = dailyLimit(with_({ readiness: null }));
  assert.equal(l.maxLevel, 'hard');
  assert.ok(l.flags.includes('no-readiness'));
});
test('missing sleep score does not cap', () => {
  assert.equal(dailyLimit(with_({ sleepScore: null })).maxLevel, 'hard');
});
test('missing hard-session history does not cap', () => {
  assert.equal(dailyLimit(with_({ lastHardHoursAgo: null })).maxLevel, 'hard');
});

// Strengste Regel gilt
test('strictest applicable rule wins', () => {
  const l = dailyLimit(with_({ readiness: 60, sleepScore: 40, lastHardHoursAgo: 5, recoveryTimeH: 30 }));
  assert.equal(l.maxLevel, 'easy');
});

test('hard session: RPE >= 8 is hard, 7 is not', () => {
  assert.equal(isHardSession({ rpe: 8 }), true);
  assert.equal(isHardSession({ rpe: 7 }), false);
  assert.equal(isHardSession({ rpe: null }), false);
});
test('hard session by average heart rate from 150 bpm; switched off with null', () => {
  assert.equal(isHardSession({ rpe: 5, avgHr: 150 }), true);
  assert.equal(isHardSession({ rpe: 5, avgHr: 149 }), false);
  assert.equal(isHardSession({ rpe: 5, avgHr: null }), false);
  assert.equal(isHardSession({ rpe: 5, avgHr: 175 }, { ...RULES, hardHrAvg: null }), false);
});

test('reason sentence contains the numbers that drove the verdict', () => {
  const l = dailyLimit(with_({ readiness: 50, sleepScore: 79 }));
  assert.match(reasonSentence(l), /Readiness 50/);
  assert.match(reasonSentence(l), /heute moderat/);
  const none = dailyLimit({ readiness: null, sleepScore: null, recoveryTimeH: null, garminAgeH: null, lastHardHoursAgo: null });
  assert.match(reasonSentence(none), /Ohne Garmin-Daten/);
});

const load = (aerobicHigh: 'below' | 'within' | 'above', anaerobic: 'below' | 'within' | 'above' = 'within') => [
  { key: 'anaerobic' as const, label: 'Anaerob', load: 82, min: 0, max: 211, status: anaerobic },
  { key: 'aerobicHigh' as const, label: 'Hoch Aerob', load: 96, min: 260, max: 471, status: aerobicHigh },
  { key: 'aerobicLow' as const, label: 'Leicht Aerob', load: 541, min: 126, max: 337, status: 'above' as const },
];

test('load focus: Hoch Aerob below target asks for a high-aerobic session, level unchanged', () => {
  const l = dailyLimit(with_({ loadBalance: load('below') }));
  assert.equal(l.focusHighAerobic, true);
  assert.equal(l.maxLevel, 'hard');
  assert.match(reasonSentence(l), /Hoch Aerob zu gering/);
});
test('load focus: Anaerob above target caps at moderate', () => {
  const l = dailyLimit(with_({ loadBalance: load('within', 'above') }));
  assert.equal(l.maxLevel, 'moderate');
  assert.equal(l.focusHighAerobic, false);
});
test('load focus: stale Garmin data does not use the load balance', () => {
  const l = dailyLimit(with_({ garminAgeH: 30, loadBalance: load('below') }));
  assert.equal(l.focusHighAerobic, false);
});

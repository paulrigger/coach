import { test } from 'node:test';
import assert from 'node:assert/strict';
import { garminStartMs, matchSessions, toActivityRows, toDailyRow } from './garmin.ts';

test('readiness: the latest snapshot of the day counts, morning values fill the rest', () => {
  const readiness = [
    { timestamp: '2026-12-19T06:10:00', score: 62, sleep_score: 70, recovery_time_hours: 9 },
    { timestamp: '2026-12-19T17:09:40', score: 50, sleep_score: 79, recovery_time_hours: 3.6 },
  ];
  const morning = { recovery_time_hours: 12.1, sleep_score: 79, acute_load: 263 };
  const hrv = { weekly_avg_hrv_ms: 41, status: 'UNBALANCED' };
  const d = toDailyRow('2026-12-19', readiness, morning, hrv);
  assert.equal(d.readiness, 50);
  assert.equal(d.sleep_score, 79);
  assert.equal(d.recovery_time_h, 12.1);
  assert.equal(d.acute_load, 263);
  assert.equal(d.hrv_weekly_avg, 41);
});

test('missing Garmin parts become null, never 0', () => {
  const d = toDailyRow('2026-12-19', [], null, null);
  assert.equal(d.readiness, null);
  assert.equal(d.sleep_score, null);
  assert.equal(d.hrv_weekly_avg, null);
});

test('activities: id as text, HR and duration mapped', () => {
  const rows = toActivityRows({ activities: [{ id: 25443202117, name: 'Fitness Training', type: 'other',
    start_time: '2026-12-18 17:42:18', duration_seconds: 2379.1, avg_hr_bpm: 151, max_hr_bpm: 181 }] });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, '25443202117');
  assert.equal(rows[0].avg_hr, 151);
  assert.equal(rows[0].max_hr, 181);
});

test('Garmin start times are Vienna local time (CET in winter, CEST in summer)', () => {
  assert.equal(garminStartMs('2026-12-18 17:42:18'), Date.parse('2026-12-18T16:42:18Z'));
  assert.equal(garminStartMs('2026-07-18 17:42:18'), Date.parse('2026-07-18T15:42:18Z'));
});

test('matching: session overlapping an activity within ±15 min, nearest start wins', () => {
  const sessions = [
    { uuid: 'a', started_at: '2026-12-18T16:45:00Z', finished_at: '2026-12-18T17:30:00Z' },
    { uuid: 'b', started_at: '2026-12-10T08:00:00Z', finished_at: '2026-12-10T08:30:00Z' },
    { uuid: 'c', started_at: '2026-12-18T10:00:00Z', finished_at: null },
  ];
  const acts = [
    { id: '1', start: '2026-12-18 17:42:18' },
    { id: '2', start: '2026-12-18 17:44:00' },
  ];
  const m = matchSessions(sessions, acts);
  assert.equal(m.get('a'), '2');
  assert.equal(m.has('b'), false);
  assert.equal(m.has('c'), false);
});

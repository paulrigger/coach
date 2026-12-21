import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, type Db } from './db.ts';
import { dayInputs, lastDoneMap, listGarminOnly, loadBootstrap } from './service.ts';

let dir: string;
let db: Db;
const now = new Date('2026-12-21T15:00:00Z');
// Garmin liefert Wiener Ortszeit ohne Zone
const local = (iso: string) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Vienna', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date(iso));
const act = (id: string, type: string, name: string, iso: string, dur: number, hr: number | null) =>
  db.prepare('INSERT INTO garmin_activities (id, type, name, start, duration_s, avg_hr, max_hr, raw_json) VALUES (?, ?, ?, ?, ?, ?, NULL, \'{}\')')
    .run(id, type, name, local(iso), dur, hr);

before(() => {
  dir = mkdtempSync(join(tmpdir(), 'coach-act-'));
  db = openDb(join(dir, 'a.db'));
  act('1', 'running', 'Scheidegg Laufen', '2026-12-21T05:00:00Z', 3000, 152);        // Uhr-Lauf, hart per Puls, vor ~9 h
  act('2', 'cycling', 'Lustenau Radfahren', '2026-12-21T06:35:00Z', 1500, 135);      // Alltagsfahrt
  act('3', 'road_biking', 'Au Rennradfahren', '2026-12-19T10:00:00Z', 7200, 140);   // Rennrad, nicht hart
  act('4', 'other', 'Fitness Training', '2026-12-18T16:42:00Z', 2400, 151);          // über Coach gelaufen (zugeordnet)
  const w = loadBootstrap(db).workouts.find((x) => x.name === 'King Leonidas')!;
  db.prepare(`INSERT INTO sessions (uuid, workout_id, workout_snapshot, started_at, finished_at, rpe, garmin_activity_id)
    VALUES ('s1', ?, '{}', '2026-12-18T16:42:00Z', '2026-12-18T17:22:00Z', 6, '4')`).run(w.id);
});
after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });

test('history: only watch activities without a Coach session, with German label and hard flag', () => {
  const list = listGarminOnly(db, 60, now);
  assert.deepEqual(list.map((a) => [a.id, a.label, a.hard]), [['2', 'Radfahren', false], ['1', 'Laufen', true], ['3', 'Rennrad', false]]);
  assert.equal(list[1].started_at, '2026-12-21T05:00:00.000Z');
});

test('rule: a hard watch run counts as last hard session; Coach session counts with the HR of its Garmin activity', () => {
  const d = dayInputs(db, now);
  // Lauf endete 05:50Z → 9,17 h vor 15:00Z
  assert.ok(Math.abs(d.lastHardHoursAgo! - (9 + 10 / 60)) < 0.01, String(d.lastHardHoursAgo));
  // ohne den Uhr-Lauf: Coach-Training mit RPE 6, aber Ø-Puls 151 aus der zugeordneten Aktivität → hart
  db.prepare("DELETE FROM garmin_activities WHERE id = '1'").run();
  const d2 = dayInputs(db, now);
  assert.ok(d2.lastHardHoursAgo! > 69 && d2.lastHardHoursAgo! < 71, String(d2.lastHardHoursAgo));
});

test('rotation: watch road ride marks the road-bike ride as done; everyday cycling marks nothing', () => {
  const b = loadBootstrap(db);
  const road = b.workouts.find((w) => w.name === 'Ausfahrt Rennrad')!;
  const gravel = b.workouts.find((w) => w.name === 'Ausfahrt Gravel')!;
  const m = lastDoneMap(db);
  assert.equal(m.get(road.id), Date.parse('2026-12-19T12:00:00Z'));
  assert.equal(m.has(gravel.id), false);
});

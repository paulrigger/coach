import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cuesFor, currentPhase, dueCues, matchNext, prefetchTexts, speakDuration, speakName, speakTarget, type ProgressLike } from './voice.ts';
import type { Step } from './format.ts';

const st = (name: string, o: Partial<Step> = {}): Step =>
  ({ position: 1, block: 'A', name, reps: null, durationS: null, distanceM: null, targetZone: null, targetWeightKg: null, set: 1, round: 1, ...o });
const P = (o: Partial<ProgressLike> = {}): ProgressLike =>
  ({ index: 0, round: 1, stepStartMs: 0, elapsedS: 0, runningSince: null, restStartMs: null, restEndMs: null, setRestEndMs: null, ...o });

test('spoken words: names without brackets, durations and targets in German', () => {
  assert.equal(speakName('Rudern (WaterRower)'), 'Rudern');
  assert.equal(speakDuration(45), '45 Sekunden');
  assert.equal(speakDuration(60), '1 Minute');
  assert.equal(speakDuration(150), '2 Minuten 30');
  assert.equal(speakTarget({ reps: 12, durationS: null, distanceM: null, targetZone: null }), '12 Wiederholungen');
  assert.equal(speakTarget({ reps: null, durationS: 1200, distanceM: null, targetZone: 'Z2' }), '20 Minuten, Zone 2');
  assert.equal(speakTarget({ reps: null, durationS: null, distanceM: 500, targetZone: null }), '500 Meter');
});

test('flow rest announces pause and next round, half time, 10 seconds left, then beeps three-two-one', () => {
  const ph = currentPhase('flow', 5, P({ round: 3, restStartMs: 10_000, restEndMs: 160_000 }), [], 0)!;
  assert.equal(ph.announce, 'Pause, 2 Minuten 30. Danach: Runde 3 von 5');
  const cues = cuesFor(ph);
  assert.deepEqual(cues.map((c) => [c.text, c.atMs]), [
    ['Pause, 2 Minuten 30. Danach: Runde 3 von 5', 10_000], ['Halbzeit', 85_000], ['Noch 10 Sekunden', 150_000], ['Piep', 157_000], ['Piep', 158_000], ['Piep', 159_000],
  ]);
});

test('flow without rest announces the round once; the last one as "Letzte Runde"', () => {
  const ph = currentPhase('flow', 5, P({ round: 1, stepStartMs: 1000 }), [], 0)!;
  assert.deepEqual(cuesFor(ph).map((c) => c.text), ['Runde 1 von 5']);
  assert.equal(currentPhase('flow', 5, P({ round: 5, stepStartMs: 1000 }), [], 0)!.announce, 'Letzte Runde');
  assert.equal(currentPhase('flow', 5, P({ round: 5, restStartMs: 0, restEndMs: 60_000 }), [], 0)!.announce, 'Pause, 1 Minute. Danach: Letzte Runde');
});

test('circuit: rest names the next station; a timed station beeps three-two-one and says "Zeit"', () => {
  const steps = [st('Kettlebell Swings', { reps: 20 }), st('Kettlebell halten, marschieren', { durationS: 60 })];
  const rest = currentPhase('circuit', 4, P({ index: 1, restStartMs: 0, restEndMs: 90_000 }), steps, 0)!;
  assert.equal(rest.announce, 'Pause, 1 Minute 30. Danach: Kettlebell halten, marschieren, 1 Minute');
  const station = currentPhase('circuit', 4, P({ index: 1, stepStartMs: 100_000 }), steps, 0)!;
  assert.deepEqual(cuesFor(station).map((c) => c.text), ['Kettlebell halten, marschieren, 1 Minute', 'Piep', 'Piep', 'Piep', 'Zeit']);
  const reps = currentPhase('circuit', 4, P({ index: 0, stepStartMs: 0 }), steps, 0)!;
  assert.deepEqual(cuesFor(reps).map((c) => c.text), ['Kettlebell Swings, 20 Wiederholungen']);
});

test('guided: running step counts down, paused step does not; rest step names what comes next', () => {
  const steps = [st('Rudern (WaterRower)', { durationS: 1200, targetZone: 'Z2' }), st('Pause', { durationS: 60, rest: true }), st('Pull-Aparts', { reps: 15 })];
  const run = currentPhase('guided', 1, P({ index: 0, runningSince: 50_000, elapsedS: 30 }), steps, 0)!;
  assert.equal(run.startMs, 20_000);
  assert.equal(run.endMs, 1_220_000);
  assert.deepEqual(cuesFor(run).map((c) => c.text), ['Rudern, 20 Minuten, Zone 2', 'Halbzeit', 'Noch 10 Sekunden', 'Piep', 'Piep', 'Piep']);
  const paused = currentPhase('guided', 1, P({ index: 0, runningSince: null, elapsedS: 30 }), steps, 0)!;
  assert.deepEqual(cuesFor(paused), []);
  const rest = currentPhase('guided', 1, P({ index: 1, runningSince: 0 }), steps, 1)!;
  assert.equal(rest.announce, 'Pause, 1 Minute. Danach: Pull-Aparts, 15 Wiederholungen');
});

test('jede Ansage eines Trainings ist vorab geladen (sonst fällt das Gerät auf die Systemstimme zurück)', () => {
  const check = (format: 'flow' | 'circuit' | 'guided', rounds: number, steps: Step[], restS: number, progress: Partial<ProgressLike>[]) => {
    const pre = new Set(prefetchTexts(format, rounds, steps, restS));
    for (const o of progress) {
      const ph = currentPhase(format, rounds, P(o), steps, 1);
      if (ph?.announce) assert.ok(pre.has(ph.announce), `nicht vorab geladen: „${ph.announce}“`);
    }
  };
  const flowProgress: Partial<ProgressLike>[] = [];
  for (let r = 1; r <= 3; r++) {
    flowProgress.push({ round: r, stepStartMs: 0 }, { round: r, restStartMs: 0, restEndMs: 120_000 });
  }
  check('flow', 3, [], 120, flowProgress);

  const circuit = [st('Kettlebell Swings', { reps: 20 }), st('Kettlebell halten, marschieren', { durationS: 60 })];
  check('circuit', 4, circuit, 90, [0, 1].flatMap((i) => [
    { index: i, stepStartMs: 0 }, { index: i, restStartMs: 0, restEndMs: 90_000 },
  ]));

  const guided = [st('Rudern (WaterRower)', { durationS: 1200 }), st('Pause', { durationS: 60, rest: true }), st('Pull-Aparts', { reps: 15 })];
  check('guided', 1, guided, 0, [{ index: 0, runningSince: 0 }, { index: 1, runningSince: 0 }, { index: 2, runningSince: 0 }]);

  const emom = [st('Kettlebell Swings', { reps: 12, emom: true, durationS: 60, round: 1 }), st('Liegestütze', { reps: 8, emom: true, durationS: 60, round: 1 })];
  check('guided', 3, emom, 0, [{ index: 0, runningSince: 0 }, { index: 1, runningSince: 0 }]);
});

test('strength: only the set rest counts down, no announcement; nothing without a rest', () => {
  assert.equal(currentPhase('strength', 1, P(), [], 0), null);
  const ph = currentPhase('strength', 1, P({ setRestEndMs: 90_000 }), [], 0)!;
  assert.deepEqual(cuesFor(ph).map((c) => c.text), ['Piep', 'Piep', 'Piep']);
});

test('due cues fire once and skip stale ones after standby', () => {
  const cues = cuesFor(currentPhase('flow', 5, P({ round: 2, restStartMs: 0, restEndMs: 150_000 }), [], 0)!);
  const fired = new Set<string>();
  assert.deepEqual(dueCues(cues, fired, 500).map((c) => c.text), ['Pause, 2 Minuten 30. Danach: Runde 2 von 5']);
  cues.forEach((c) => fired.add(c.id));
  assert.deepEqual(dueCues(cues, fired, 147_100), []);
  // nach Standby bei 148,5 s: erster Piep (147 s) ist zu alt, zweiter (148 s) noch dran
  const spoken = new Set(cues.filter((c) => c.kind !== 'beep').map((c) => c.id));
  assert.deepEqual(dueCues(cues, spoken, 148_500).map((c) => c.id), [cues.find((c) => c.id.endsWith(':2'))!.id]);
  // Ansage 10 s zu spät: wird nicht mehr gesagt
  assert.deepEqual(dueCues(cues, new Set(), 10_000).map((c) => c.text), []);
});

test('voice command "next": weiter, next, nächste Übung, geschafft, fertig – not other words', () => {
  for (const t of ['weiter', 'Weiter!', 'next', 'Nächste Übung', 'geschafft', 'fertig.', 'ok weiter']) assert.equal(matchNext(t), true, t);
  for (const t of ['', 'Pause', 'erweitert', 'Wetter', 'noch zwei']) assert.equal(matchNext(t), false, t);
});

test('10-second warning only from 2 minutes; short phases just beep', () => {
  const two = cuesFor({ key: 'x', startMs: 0, endMs: 120_000, announce: '' });
  assert.deepEqual(two.map((c) => [c.text, c.atMs]), [['Halbzeit', 60_000], ['Noch 10 Sekunden', 110_000], ['Piep', 117_000], ['Piep', 118_000], ['Piep', 119_000]]);
  const short = cuesFor({ key: 'y', startMs: 0, endMs: 119_000, announce: '' });
  assert.deepEqual(short.map((c) => c.kind), ['beep', 'beep', 'beep']);
});

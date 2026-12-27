// Sprachansagen im Training: welche Zeitphase läuft gerade, und was wird wann gesagt. Rein, getestet.
// Alles aus Zeitstempeln (wie der Timer), damit nach Standby nichts Veraltetes nachgeholt wird.
import type { Format } from './types.ts';
import type { Step } from './format.ts';

/** Auszug aus dem Trainingsfortschritt (web/src/lib/sessions.ts → Progress). */
export interface ProgressLike {
  index: number;
  round: number;
  stepStartMs: number;
  elapsedS: number;
  runningSince: number | null;
  restStartMs: number | null;
  restEndMs: number | null;
  setRestEndMs: number | null;
}

export interface Phase {
  /** Bleibt gleich, solange dieselbe Phase läuft. Neue Phase = neue Ansage. */
  key: string;
  /** Beginn (ms) – Zeitpunkt der Ansage und Bezug für „Halbzeit“. null = unbekannt. */
  startMs: number | null;
  /** Ende (ms) – Bezug für „noch 10 Sekunden“ und den Countdown-Piep. null = offen (Wiederholungen, pausiert). */
  endMs: number | null;
  /** Ansage zu Beginn, leer = keine. */
  announce: string;
  /** Was am Ende gesagt wird (nur wenn die App das Ende nicht selbst weiterschaltet). */
  endWord?: string;
}

/** kind 'beep': kurzer Piepton statt Sprache (Countdown 3-2-1); text ist dann nur „Piep“ (Tests, Protokoll). */
export interface Cue { id: string; atMs: number; text: string; kind: 'announce' | 'half' | 'ten' | 'beep' | 'end' }

/** Name für die Sprache: Klammern weg („Rudern (WaterRower)“ → „Rudern“). */
export const speakName = (name: string) => name.replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();

/** Dauer gesprochen: 45 → „45 Sekunden“, 60 → „1 Minute“, 150 → „2 Minuten 30“. */
export function speakDuration(s: number): string {
  const m = Math.floor(s / 60);
  const r = Math.round(s % 60);
  if (m === 0) return `${r} Sekunden`;
  const min = m === 1 ? '1 Minute' : `${m} Minuten`;
  return r === 0 ? min : `${min} ${r}`;
}

/** Vorgabe eines Schritts gesprochen: „12 Wiederholungen“, „45 Sekunden“, „500 Meter“, dazu „Zone 2“. */
export function speakTarget(s: Pick<Step, 'reps' | 'durationS' | 'distanceM' | 'targetZone'>): string {
  const parts: string[] = [];
  if (s.distanceM) parts.push(`${s.distanceM} Meter`);
  else if (s.durationS) parts.push(speakDuration(s.durationS));
  else if (s.reps) parts.push(s.reps === 1 ? '1 Wiederholung' : `${s.reps} Wiederholungen`);
  if (s.targetZone) parts.push(`Zone ${s.targetZone.replace(/^Z/, '')}`);
  return parts.join(', ');
}

const speakStep = (s: Step) => [speakName(s.name), speakTarget(s)].filter(Boolean).join(', ');

/** Ansagen, die vor dem Training als Audio geladen werden: die zeitkritischen Wörter und die Schritte. */
export function prefetchTexts(format: Format, rounds: number, steps: Step[]): string[] {
  const out = new Set<string>(['Halbzeit', 'Noch 10 Sekunden', 'Zeit']);
  if (format === 'flow') for (let r = 1; r <= rounds; r++) out.add(roundWord(r, rounds));
  for (const s of steps) out.add(speakStep(s));
  return [...out];
}

/** „Runde 3 von 5“, die letzte als „Letzte Runde“. */
const roundWord = (r: number, of: number) => (r === of && of > 1 ? 'Letzte Runde' : `Runde ${r} von ${of}`);

/** Die laufende Zeitphase, oder null wenn gerade nichts anzusagen ist (z. B. Kraftsatz ohne Pause). */
export function currentPhase(format: Format, rounds: number, p: ProgressLike, steps: Step[], entryCount: number): Phase | null {
  // Pause zwischen Runden (Flow) bzw. nach einer Zirkelrunde
  if (p.restEndMs !== null) {
    const secs = Math.round((p.restEndMs - (p.restStartMs ?? p.restEndMs)) / 1000);
    const next = format === 'flow' ? roundWord(p.round, rounds) : steps[p.index] ? speakStep(steps[p.index]) : '';
    return {
      key: `rest:${p.restStartMs ?? p.restEndMs}`, startMs: p.restStartMs, endMs: p.restEndMs,
      announce: [`Pause, ${speakDuration(secs)}`, next && `Danach: ${next}`].filter(Boolean).join('. '),
    };
  }
  // Satzpause (Kraft): kein Beginn bekannt, nur Countdown
  if (format === 'strength') {
    if (p.setRestEndMs === null) return null;
    return { key: `setrest:${p.setRestEndMs}`, startMs: null, endMs: p.setRestEndMs, announce: '' };
  }
  if (format === 'flow') {
    return { key: `round:${p.round}`, startMs: p.stepStartMs, endMs: null, announce: roundWord(p.round, rounds) };
  }
  const s = steps[p.index];
  if (!s) return null;
  if (format === 'circuit') {
    // Station: Ansage beim Start; auf Zeit zusätzlich Countdown und „Zeit“ (weiter tippt Paul selbst)
    const endMs = s.durationS ? p.stepStartMs + s.durationS * 1000 : null;
    return { key: `station:${p.index}:${p.stepStartMs}`, startMs: p.stepStartMs, endMs, announce: speakStep(s), endWord: endMs ? 'Zeit' : undefined };
  }
  // Geführt/EMOM: Schritt auf Zeit läuft automatisch weiter; pausiert = kein Countdown
  const key = `guided:${p.index}:${entryCount}`;
  const announce = s.emom
    ? [s.position === steps[0]?.position && rounds > 1 ? roundWord(s.round, rounds) : '', speakName(s.name),
        s.reps ? (s.reps === 1 ? '1 Wiederholung' : `${s.reps} Wiederholungen`) : s.distanceM ? `${s.distanceM} Meter` : ''].filter(Boolean).join('. ')
    : s.rest
    ? ['Pause', s.durationS ? speakDuration(s.durationS) : '', steps[p.index + 1] ? `Danach: ${speakStep(steps[p.index + 1])}` : ''].filter(Boolean).join('. ')
    : speakStep(s);
  if (s.durationS === null || p.runningSince === null) return { key, startMs: p.runningSince, endMs: null, announce };
  const startMs = p.runningSince - p.elapsedS * 1000;
  return { key, startMs, endMs: startMs + s.durationS * 1000, announce };
}

/** Geplante Ansagen einer Phase.
 *  Ab 2 Minuten Dauer: „Halbzeit“ und 10 Sekunden vor Ende „Noch 10 Sekunden“.
 *  Ab 6 Sekunden (oder unbekannter Dauer): 3-2-1 als Piep, nicht gesprochen. */
export const LONG_MS = 120_000;
export function cuesFor(ph: Phase): Cue[] {
  const out: Cue[] = [];
  if (ph.announce && ph.startMs !== null) out.push({ id: `${ph.key}:a`, atMs: ph.startMs, text: ph.announce, kind: 'announce' });
  if (ph.endMs === null) return out;
  const dur = ph.startMs !== null ? ph.endMs - ph.startMs : null;
  if (dur !== null && dur >= LONG_MS) {
    out.push({ id: `${ph.key}:h`, atMs: ph.startMs! + dur / 2, text: 'Halbzeit', kind: 'half' });
    out.push({ id: `${ph.key}:10`, atMs: ph.endMs - 10_000, text: 'Noch 10 Sekunden', kind: 'ten' });
  }
  if (dur === null || dur >= 6000) {
    for (const n of [3, 2, 1]) out.push({ id: `${ph.key}:${n}`, atMs: ph.endMs - n * 1000, text: 'Piep', kind: 'beep' });
  }
  if (ph.endWord) out.push({ id: `${ph.key}:e`, atMs: ph.endMs, text: ph.endWord, kind: 'end' });
  return out;
}

/** Fällige, noch nicht gesagte Ansagen. Veraltete (z. B. nach Standby) werden übersprungen: Piep nach 0,9 s, Rest nach 4 s. */
export function dueCues(cues: Cue[], fired: Set<string>, now: number): Cue[] {
  return cues.filter((c) => !fired.has(c.id) && now >= c.atMs && now - c.atMs < (c.kind === 'beep' ? 900 : 4000));
}

/** Sprachbefehl „weiter“ erkennen: weiter, next, nächste (Übung), geschafft, fertig. Groß/klein und Satzzeichen egal. */
export function matchNext(transcript: string): boolean {
  const t = transcript.toLocaleLowerCase('de').replace(/[^\p{L}\s]/gu, ' ');
  return /\b(weiter|next|nächste|naechste|geschafft|fertig)\b/u.test(t);
}

// Austauschformat für Workouts, Übungen und Pläne (JSON). Gleiches Format für Import in der App, Export und später den MCP-Server.
// Rein und getestet: prüft ein Paket gegen den Bestand und liefert Fehler, Hinweise und eine bereinigte Fassung.
// Übungen und Geräte werden über ihren Namen referenziert, Workouts in Plänen ebenso.
import type { Category, Format, Intensity, RunsOn, WorkoutLocation } from './types.ts';
import { estimateMinutes } from './structure.ts';

export const TRANSFER_VERSION = 1;

export interface TransferExercise {
  name: string;
  location: 'gym' | 'home' | 'both';
  summary?: string | null;
  cues?: string[];
  mistakes?: string[];
  /** Gerätenamen wie in den Einstellungen. Leer = Eigengewicht. */
  equipment?: string[];
  unilateral?: boolean;
}

export interface TransferItem {
  /** Name einer vorhandenen oder im Paket mitgelieferten Übung. Ohne Übung: nur label. */
  exercise?: string | null;
  label?: string | null;
  block?: string;
  sets?: number | null;
  reps?: number | null;
  duration_s?: number | null;
  distance_m?: number | null;
  target_weight_kg?: number | null;
  target_zone?: string | null;
  rest_s?: number | null;
  note?: string | null;
}

export interface TransferWorkout {
  name: string;
  category: Category;
  format: Format;
  location: WorkoutLocation;
  intensity: Intensity;
  est_minutes: number;
  rounds?: number | null;
  rest_between_rounds_s?: number | null;
  hint?: string | null;
  runs_on?: RunsOn | null;
  items: TransferItem[];
}

export interface TransferPlan {
  name: string;
  valid_from?: string | null;
  valid_to?: string | null;
  /** Workout-Namen: vorhanden oder im selben Paket. */
  workouts: string[];
}

export interface TransferPayload {
  version?: number;
  exercises?: TransferExercise[];
  workouts?: TransferWorkout[];
  plans?: TransferPlan[];
}

/** Was es schon gibt (Namen, Groß-/Kleinschreibung egal). */
export interface TransferContext {
  exercises: string[];
  equipment: string[];
  workouts: string[];
  plans: string[];
}

export interface TransferResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  payload: Required<Pick<TransferPayload, 'exercises' | 'workouts' | 'plans'>>;
  summary: { newExercises: string[]; workouts: string[]; plans: string[] };
}

const CATEGORIES: Category[] = ['cardio', 'rowing', 'strength', 'kettlebell', 'hyrox', 'bodyweight', 'mobility'];
const FORMATS: Format[] = ['strength', 'flow', 'circuit', 'guided', 'emom'];
const LOCATIONS: WorkoutLocation[] = ['gym', 'home', 'away', 'any'];
const INTENSITIES: Intensity[] = ['easy', 'moderate', 'hard'];
const RUNS_ON: RunsOn[] = ['garmin', 'smartrow', 'mywhoosh', 'free'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const key = (s: string) => s.trim().toLocaleLowerCase('de');
const isStr = (v: unknown, max: number): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const optInt = (v: unknown, min: number, max: number) => v === undefined || v === null || (Number.isInteger(v) && (v as number) >= min && (v as number) <= max);
const optNum = (v: unknown, min: number, max: number) => v === undefined || v === null || (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max);
const strList = (v: unknown, maxItems: number, maxLen: number) =>
  v === undefined || (Array.isArray(v) && v.length <= maxItems && v.every((x) => isStr(x, maxLen)));

export function validateTransfer(raw: unknown, ctx: TransferContext): TransferResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const empty = { exercises: [], workouts: [], plans: [] };
  const fail = (msg: string): TransferResult => ({ ok: false, errors: [msg], warnings, payload: empty, summary: { newExercises: [], workouts: [], plans: [] } });

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fail('Erwartet wird ein JSON-Objekt mit exercises, workouts und/oder plans.');
  const p = raw as Record<string, unknown>;
  if (p.version !== undefined && p.version !== TRANSFER_VERSION) return fail(`Unbekannte Version ${String(p.version)} (erwartet ${TRANSFER_VERSION}).`);
  for (const k of ['exercises', 'workouts', 'plans']) {
    if (p[k] !== undefined && !Array.isArray(p[k])) return fail(`„${k}“ muss eine Liste sein.`);
  }
  const exercises = (p.exercises ?? []) as TransferExercise[];
  const workouts = (p.workouts ?? []) as TransferWorkout[];
  const plans = (p.plans ?? []) as TransferPlan[];
  if (exercises.length + workouts.length + plans.length === 0) return fail('Das Paket ist leer.');
  if (workouts.length > 50 || exercises.length > 100 || plans.length > 10) return fail('Zu groß: höchstens 50 Workouts, 100 Übungen, 10 Pläne pro Paket.');

  const haveEx = new Set(ctx.exercises.map(key));
  const haveEq = new Set(ctx.equipment.map(key));
  const haveW = new Set(ctx.workouts.map(key));
  const haveP = new Set(ctx.plans.map(key));

  // Übungen
  const newEx = new Set<string>();
  const outEx: TransferExercise[] = [];
  exercises.forEach((x, i) => {
    const at = `Übung ${i + 1}${x && isStr(x.name, 80) ? ` „${x.name}“` : ''}`;
    if (!x || typeof x !== 'object') { errors.push(`${at}: kein Objekt.`); return; }
    if (!isStr(x.name, 80)) { errors.push(`${at}: Name fehlt oder ist länger als 80 Zeichen.`); return; }
    if (!['gym', 'home', 'both'].includes(x.location)) errors.push(`${at}: location muss gym, home oder both sein.`);
    if (x.summary != null && !isStr(x.summary, 160)) errors.push(`${at}: summary höchstens 160 Zeichen.`);
    if (!strList(x.cues, 5, 80)) errors.push(`${at}: höchstens 5 Stichworte (je 80 Zeichen).`);
    if (!strList(x.mistakes, 2, 80)) errors.push(`${at}: höchstens 2 typische Fehler.`);
    if (!strList(x.equipment, 10, 80)) errors.push(`${at}: equipment muss eine Liste von Gerätenamen sein.`);
    for (const e of x.equipment ?? []) if (typeof e === 'string' && !haveEq.has(key(e))) errors.push(`${at}: Gerät „${e}“ gibt es nicht. Erst in den Einstellungen anlegen.`);
    if (haveEx.has(key(x.name))) { warnings.push(`${at}: gibt es schon, die vorhandene bleibt unverändert.`); return; }
    if (newEx.has(key(x.name))) { errors.push(`${at}: steht doppelt im Paket.`); return; }
    newEx.add(key(x.name));
    outEx.push({ name: x.name.trim(), location: x.location, summary: x.summary?.trim() || null, cues: x.cues ?? [], mistakes: x.mistakes ?? [], equipment: x.equipment ?? [], unilateral: !!x.unilateral });
  });
  const exKnown = (n: string) => haveEx.has(key(n)) || newEx.has(key(n));

  // Workouts
  const newW = new Set<string>();
  const outW: TransferWorkout[] = [];
  workouts.forEach((w, i) => {
    const at = `Workout ${i + 1}${w && isStr(w.name, 80) ? ` „${w.name}“` : ''}`;
    if (!w || typeof w !== 'object') { errors.push(`${at}: kein Objekt.`); return; }
    if (!isStr(w.name, 80)) { errors.push(`${at}: Name fehlt oder ist länger als 80 Zeichen.`); return; }
    if (haveW.has(key(w.name))) errors.push(`${at}: Ein Workout mit diesem Namen gibt es schon.`);
    if (newW.has(key(w.name))) errors.push(`${at}: steht doppelt im Paket.`);
    newW.add(key(w.name));
    if (!CATEGORIES.includes(w.category)) errors.push(`${at}: category muss eine von ${CATEGORIES.join(', ')} sein.`);
    if (!FORMATS.includes(w.format)) errors.push(`${at}: format muss eine von ${FORMATS.join(', ')} sein.`);
    if (!LOCATIONS.includes(w.location)) errors.push(`${at}: location muss gym, home, away oder any sein.`);
    if (!INTENSITIES.includes(w.intensity)) errors.push(`${at}: intensity muss easy, moderate oder hard sein.`);
    if (!optInt(w.est_minutes, 1, 300) || w.est_minutes == null) errors.push(`${at}: est_minutes muss 1–300 sein.`);
    if (!optInt(w.rounds, 1, 20)) errors.push(`${at}: rounds muss 1–20 sein.`);
    if (!optInt(w.rest_between_rounds_s, 0, 900)) errors.push(`${at}: rest_between_rounds_s muss 0–900 sein.`);
    if (w.hint != null && !isStr(w.hint, 300)) errors.push(`${at}: hint höchstens 300 Zeichen.`);
    if (w.runs_on != null && !RUNS_ON.includes(w.runs_on)) errors.push(`${at}: runs_on muss garmin, smartrow, mywhoosh, free oder leer sein.`);
    if (!Array.isArray(w.items) || w.items.length === 0 || w.items.length > 40) { errors.push(`${at}: items braucht 1–40 Einträge.`); return; }
    w.items.forEach((it, j) => {
      const a = `${at}, Schritt ${j + 1}`;
      if (!it || typeof it !== 'object') { errors.push(`${a}: kein Objekt.`); return; }
      if (!it.exercise && !it.label) errors.push(`${a}: braucht exercise oder label.`);
      if (it.exercise && (typeof it.exercise !== 'string' || !exKnown(it.exercise))) errors.push(`${a}: Übung „${String(it.exercise)}“ gibt es nicht. Im Paket unter exercises mitliefern.`);
      if (it.label != null && !isStr(it.label, 80)) errors.push(`${a}: label höchstens 80 Zeichen.`);
      if (!optInt(it.sets, 1, 20)) errors.push(`${a}: sets muss 1–20 sein.`);
      if (!optInt(it.reps, 1, 500)) errors.push(`${a}: reps muss 1–500 sein.`);
      if (!optInt(it.duration_s, 1, 4 * 3600)) errors.push(`${a}: duration_s muss 1–14400 sein.`);
      if (!optInt(it.distance_m, 1, 100_000)) errors.push(`${a}: distance_m muss 1–100000 sein.`);
      if (!optNum(it.target_weight_kg, 0.5, 300)) errors.push(`${a}: target_weight_kg muss 0,5–300 sein.`);
      if (!optInt(it.rest_s, 0, 900)) errors.push(`${a}: rest_s muss 0–900 sein.`);
      if (it.target_zone != null && !/^Z[1-5]$/.test(String(it.target_zone))) errors.push(`${a}: target_zone muss Z1–Z5 sein.`);
      if (it.note != null && !isStr(it.note, 200)) errors.push(`${a}: note höchstens 200 Zeichen.`);
      if (it.block != null && !isStr(it.block, 4)) errors.push(`${a}: block höchstens 4 Zeichen (z. B. A, B).`);
    });
    // Grundidee: Was ein Gerät entscheidet, gibt Coach nicht vor.
    if (w.runs_on === 'garmin' || w.runs_on === 'free') {
      const targets = w.items.some((it) => it && (it.duration_s != null || it.distance_m != null || it.target_zone != null || it.sets != null || it.reps != null));
      if (targets) errors.push(`${at}: ${w.runs_on === 'garmin' ? 'Garmin-Einheiten' : 'Ausfahrten'} ohne Vorgaben (keine Dauer, Distanz, Zone, Sätze). Das entscheidet ${w.runs_on === 'garmin' ? 'die Uhr' : 'Paul'}.`);
    }
    if (w.runs_on === 'smartrow' && !w.hint) errors.push(`${at}: SmartRow-Einheiten brauchen im hint das exakte Preset (Grundidee: nichts im Builder anlegen).`);
    if (w.location === 'gym' && w.category !== 'strength') warnings.push(`${at}: Studio-Workout, aber Kategorie ${w.category}.`);
    if (w.runs_on !== 'garmin' && w.runs_on !== 'free' && Number.isInteger(w.est_minutes) && w.items.every((x) => x && typeof x === 'object')) {
      const calc = estimateMinutes({ format: w.format, rounds: w.rounds ?? null, rest_between_rounds_s: w.rest_between_rounds_s ?? null,
        items: w.items.map((x) => ({ sets: x.sets ?? null, reps: x.reps ?? null, duration_s: x.duration_s ?? null, distance_m: x.distance_m ?? null, rest_s: x.rest_s ?? null, note: x.note ?? null })) as any });
      if (Math.abs(calc - w.est_minutes) > Math.max(5, w.est_minutes * 0.35)) warnings.push(`${at}: angegeben ${w.est_minutes} min, aus dem Inhalt gerechnet ~${calc} min.`);
      if (calc < 10 && w.category !== 'mobility') warnings.push(`${at}: nur ~${calc} min, eher zu kurz für eine eigene Einheit.`);
    }
    outW.push({
      name: w.name.trim(), category: w.category, format: w.format, location: w.location, intensity: w.intensity, est_minutes: w.est_minutes,
      rounds: w.rounds ?? null, rest_between_rounds_s: w.rest_between_rounds_s ?? null, hint: w.hint?.trim() || null, runs_on: w.runs_on ?? null,
      items: w.items.map((it) => ({
        exercise: it.exercise?.trim() || null, label: it.label?.trim() || null, block: it.block?.trim() || 'A',
        sets: it.sets ?? null, reps: it.reps ?? null, duration_s: it.duration_s ?? null, distance_m: it.distance_m ?? null,
        target_weight_kg: it.target_weight_kg ?? null, target_zone: it.target_zone ?? null, rest_s: it.rest_s ?? null, note: it.note?.trim() || null,
      })),
    });
  });
  const wKnown = (n: string) => haveW.has(key(n)) || newW.has(key(n));

  // Pläne
  const newP = new Set<string>();
  const outP: TransferPlan[] = [];
  plans.forEach((pl, i) => {
    const at = `Plan ${i + 1}${pl && isStr(pl.name, 80) ? ` „${pl.name}“` : ''}`;
    if (!pl || typeof pl !== 'object') { errors.push(`${at}: kein Objekt.`); return; }
    if (!isStr(pl.name, 80)) { errors.push(`${at}: Name fehlt.`); return; }
    if (haveP.has(key(pl.name)) || newP.has(key(pl.name))) errors.push(`${at}: Einen Plan mit diesem Namen gibt es schon.`);
    newP.add(key(pl.name));
    if (pl.valid_from != null && !DATE.test(pl.valid_from)) errors.push(`${at}: valid_from als JJJJ-MM-TT.`);
    if (pl.valid_to != null && !DATE.test(pl.valid_to)) errors.push(`${at}: valid_to als JJJJ-MM-TT.`);
    if (pl.valid_from && pl.valid_to && pl.valid_from > pl.valid_to) errors.push(`${at}: valid_from liegt nach valid_to.`);
    if (!Array.isArray(pl.workouts) || pl.workouts.length === 0) { errors.push(`${at}: braucht mindestens ein Workout.`); return; }
    for (const n of pl.workouts) if (typeof n !== 'string' || !wKnown(n)) errors.push(`${at}: Workout „${String(n)}“ gibt es nicht.`);
    outP.push({ name: pl.name.trim(), valid_from: pl.valid_from ?? null, valid_to: pl.valid_to ?? null, workouts: pl.workouts.map((n) => String(n).trim()) });
  });

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    payload: { exercises: outEx, workouts: outW, plans: outP },
    summary: { newExercises: outEx.map((x) => x.name), workouts: outW.map((w) => w.name), plans: outP.map((p) => p.name) },
  };
}

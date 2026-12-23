// Workouts am Handy anpassen: was geändert werden darf und welche Werte gültig sind. Rein, getestet.
// Gilt für den Editor unter Workouts (dauerhaft) und für „Anpassen“ im laufenden Training (nur diese Einheit).
import type { Workout, WorkoutItem } from './types.ts';

/** Felder einer Übung, die der Editor ändert. Übung selbst (exercise_id/label) nur im Workout-Editor, nicht im Training. */
export type ItemEdit = Pick<WorkoutItem, 'exercise_id' | 'label' | 'block' | 'sets' | 'reps' | 'duration_s' | 'distance_m'
  | 'target_weight_kg' | 'target_zone' | 'rest_s' | 'note'>;

export interface WorkoutEdit {
  name: string;
  rounds: number | null;
  rest_between_rounds_s: number | null;
  items: ItemEdit[];
}

/** Bearbeitbar ist, was Coach selbst führt. Garmin-Lauf, Ausfahrt und SmartRow-Presets laufen auf dem Gerät (Grundidee). */
export const isEditable = (w: Pick<Workout, 'runs_on'>) => w.runs_on === null || w.runs_on === undefined;

export const LIMITS = {
  rounds: [1, 20], sets: [1, 20], reps: [1, 200], duration_s: [5, 3 * 3600], distance_m: [10, 50_000],
  weight: [0.5, 400], rest_s: [0, 900], round_rest_s: [0, 900],
} as const;

const inRange = (v: number | null, [lo, hi]: readonly [number, number]) => v === null || (Number.isFinite(v) && v >= lo && v <= hi);

/** Fehler als kurze deutsche Sätze; leer = gültig. */
export function validateEdit(e: WorkoutEdit, w: Pick<Workout, 'format' | 'runs_on'>): string[] {
  const out: string[] = [];
  if (!isEditable(w)) out.push('Läuft auf dem Gerät: dort anpassen, nicht in Coach');
  if (!e.name.trim()) out.push('Name fehlt');
  if (e.name.length > 80) out.push('Name zu lang (höchstens 80 Zeichen)');
  if (e.items.length === 0) out.push('Mindestens eine Übung');
  if (e.items.length > 40) out.push('Höchstens 40 Übungen');
  const roundsFormat = w.format === 'flow' || w.format === 'circuit' || w.format === 'emom';
  if (roundsFormat && (e.rounds === null || !Number.isInteger(e.rounds) || !inRange(e.rounds, LIMITS.rounds))) out.push('Runden: 1 bis 20');
  if (!inRange(e.rest_between_rounds_s, LIMITS.round_rest_s)) out.push('Rundenpause: 0 bis 15 Minuten');
  e.items.forEach((it, i) => {
    const n = `Übung ${i + 1}`;
    if (it.exercise_id === null && !it.label?.trim()) out.push(`${n}: Name fehlt`);
    if (it.sets !== null && !Number.isInteger(it.sets)) out.push(`${n}: Sätze ganzzahlig`);
    if (it.reps !== null && !Number.isInteger(it.reps)) out.push(`${n}: Wiederholungen ganzzahlig`);
    if (!inRange(it.sets, LIMITS.sets)) out.push(`${n}: Sätze 1 bis 20`);
    if (!inRange(it.reps, LIMITS.reps)) out.push(`${n}: Wiederholungen 1 bis 200`);
    if (!inRange(it.duration_s, LIMITS.duration_s)) out.push(`${n}: Dauer 5 s bis 3 h`);
    if (!inRange(it.distance_m, LIMITS.distance_m)) out.push(`${n}: Strecke 10 m bis 50 km`);
    if (!inRange(it.target_weight_kg, LIMITS.weight)) out.push(`${n}: Gewicht 0,5 bis 400 kg`);
    if (!inRange(it.rest_s, LIMITS.rest_s)) out.push(`${n}: Pause 0 bis 15 Minuten`);
    if (it.reps === null && it.duration_s === null && it.distance_m === null && !it.label?.trim() && it.exercise_id !== null && w.format !== 'strength') {
      out.push(`${n}: Wiederholungen, Dauer oder Strecke angeben`);
    }
    if (w.format === 'emom') {
      if (it.reps === null && it.distance_m === null) out.push(`${n}: Wiederholungen angeben (EMOM)`);
      if (it.duration_s !== null && (it.duration_s < 10 || it.duration_s > 600)) out.push(`${n}: Intervall 10 s bis 10 Minuten`);
    }
    if (it.note && it.note.length > 160) out.push(`${n}: Notiz zu lang (höchstens 160 Zeichen)`);
  });
  return out;
}

/** Edit aus einem Workout (Ausgangszustand des Editors). */
export function editOf(w: Workout): WorkoutEdit {
  return {
    name: w.name, rounds: w.rounds, rest_between_rounds_s: w.rest_between_rounds_s,
    items: [...w.items].sort((a, b) => a.position - b.position).map((it) => ({
      exercise_id: it.exercise_id, label: it.label, block: it.block, sets: it.sets, reps: it.reps, duration_s: it.duration_s,
      distance_m: it.distance_m, target_weight_kg: it.target_weight_kg, target_zone: it.target_zone, rest_s: it.rest_s, note: it.note,
    })),
  };
}

/** Edit auf ein Workout anwenden (neue Positionen 1..n). Für das laufende Training und für die Vorschau. */
export function applyEdit(w: Workout, e: WorkoutEdit): Workout {
  return {
    ...w, name: e.name.trim(), rounds: e.rounds, rest_between_rounds_s: e.rest_between_rounds_s,
    items: e.items.map((it, i) => ({ ...it, id: w.items[i]?.id ?? -(i + 1), position: i + 1, label: it.label?.trim() || null, note: it.note?.trim() || null })),
  };
}

/** Im laufenden Training nur Zahlen und Notizen: Reihenfolge und Anzahl der Übungen bleiben, damit der Fortschritt stimmt. */
export function sameShape(a: WorkoutEdit, b: WorkoutEdit): boolean {
  return a.items.length === b.items.length && a.items.every((it, i) => it.exercise_id === b.items[i].exercise_id && (it.label ?? '') === (b.items[i].label ?? ''));
}

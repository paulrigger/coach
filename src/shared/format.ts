// Ableitung der Laufreihenfolge aus einem Workout. Rein, getestet.
import type { Workout, WorkoutItem } from './types.ts';

export interface Step {
  /** Index des Items im Workout (für Entries). */
  position: number;
  block: string;
  name: string;
  reps: number | null;
  durationS: number | null;
  distanceM: number | null;
  targetZone: string | null;
  targetWeightKg: number | null;
  /** Nummer der Wiederholung dieses Items (1-basiert). */
  set: number;
  /** Runde des Workouts (1-basiert), bei Flow/Zirkel. */
  round: number;
  /** Pausenschritt zwischen zwei Sätzen (nur geführt). */
  rest?: boolean;
}

export function itemName(item: WorkoutItem, exerciseNames: Map<number, string>): string {
  if (item.label) return item.label;
  if (item.exercise_id !== null && exerciseNames.has(item.exercise_id)) return exerciseNames.get(item.exercise_id)!;
  return 'Übung';
}

/** Items einmal als Liste (Studioplan, Flow-Runde). */
export function flatSteps(w: Workout, names: Map<number, string>): Step[] {
  const out: Step[] = [];
  for (const it of w.items) {
    out.push({
      position: it.position,
      block: it.block,
      name: itemName(it, names),
      reps: it.reps,
      durationS: it.duration_s,
      distanceM: it.distance_m,
      targetZone: it.target_zone,
      targetWeightKg: it.target_weight_kg,
      set: 1,
      round: 1,
    });
  }
  return out;
}

/** Geführt: jede Items-Wiederholung (sets) ist ein Schritt; zwischen Sätzen mit rest_s eine Pause. */
export function guidedSteps(w: Workout, names: Map<number, string>): Step[] {
  const out: Step[] = [];
  for (const it of w.items) {
    const n = it.sets ?? 1;
    for (let s = 1; s <= n; s++) {
      out.push({ ...stepOf(it, names), set: s, round: 1 });
      if (it.rest_s && s < n) {
        out.push({ ...stepOf(it, names), name: 'Pause', reps: null, durationS: it.rest_s, distanceM: null, targetZone: null, targetWeightKg: null, set: s, round: 1, rest: true });
      }
    }
  }
  return out;
}

/** Zirkel/Flow: die ganze Liste je Runde, `rounds` mal. */
export function roundSteps(w: Workout, names: Map<number, string>): Step[] {
  const rounds = w.rounds ?? 1;
  const out: Step[] = [];
  for (let r = 1; r <= rounds; r++) {
    for (const it of w.items) out.push({ ...stepOf(it, names), set: 1, round: r });
  }
  return out;
}

function stepOf(it: WorkoutItem, names: Map<number, string>): Omit<Step, 'set' | 'round'> {
  return {
    position: it.position,
    block: it.block,
    name: itemName(it, names),
    reps: it.reps,
    durationS: it.duration_s,
    distanceM: it.distance_m,
    targetZone: it.target_zone,
    targetWeightKg: it.target_weight_kg,
  };
}

/** Anzeige „5 × 10“ bzw. „40 s“ bzw. „500 m“. */
export function targetText(s: Pick<Step, 'reps' | 'durationS' | 'distanceM'>): string {
  if (s.distanceM) return `${s.distanceM} m`;
  if (s.durationS) return s.durationS >= 60 && s.durationS % 60 === 0 ? `${s.durationS / 60} min` : `${s.durationS} s`;
  if (s.reps) return `${s.reps}`;
  return '';
}

/** Suchbegriff für YouTube: Übung + Gerät, damit z. B. „Rows“ als Kettlebell-Row gefunden wird. */
export function searchTerm(name: string, equipmentNames: string[]): string {
  const extra = equipmentNames.filter((n) => n !== 'Fitnessstudio');
  return [name, ...extra, 'technique'].join(' ');
}

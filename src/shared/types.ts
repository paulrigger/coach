export type Category = 'cardio' | 'rowing' | 'strength' | 'kettlebell' | 'hyrox' | 'bodyweight' | 'mobility';
/** emom: „every minute on the minute“: jede Übung startet zu Beginn ihres Intervalls (duration_s, Standard 60 s),
 *  Wiederholungen darin, Rest des Intervalls ist Pause; `rounds` Runden. Läuft nach Uhr weiter. */
export type Format = 'strength' | 'flow' | 'circuit' | 'guided' | 'emom';
export type Intensity = 'easy' | 'moderate' | 'hard';
/** Tageslage auf dem Heute-Screen. */
export type DayLocation = 'studio' | 'home' | 'away';
/** Ort eines Workouts: gym/home/away, `any` = überall. */
export type WorkoutLocation = 'gym' | 'home' | 'away' | 'any';
export type EquipmentLocation = 'gym' | 'home' | 'away';
export type WorkoutStatus = 'draft' | 'active' | 'paused';
export type Source = 'seed' | 'manual' | 'claude';
/** Wo das Training läuft: Garmin-Uhr (Tagesvorschlag), SmartRow, MyWhoosh, frei (Ausfahrt ohne Vorgaben) – oder null = in Coach selbst. */
export type RunsOn = 'garmin' | 'smartrow' | 'mywhoosh' | 'free';

/** Gerätearten. Die Art entscheidet z. B., ob ein Gerät mitnehmbar ist (Auto) und ob es ein Indoor-Rad für MyWhoosh ist. */
export const EQUIPMENT_CATEGORIES = {
  kettlebell: 'Kettlebell', bands: 'Bänder', rings: 'Ringe', bar: 'Stange', rower: 'Rudergerät',
  bike: 'Indoor-Rad', road: 'Rennrad', gravel: 'Gravel', mtb: 'MTB', shoes: 'Laufschuhe', gym: 'Studio', custom: 'Sonstiges',
} as const;
export type EquipmentCategory = keyof typeof EQUIPMENT_CATEGORIES;

export interface Equipment {
  id: number;
  name: string;
  category: string;
  location: EquipmentLocation;
  weights_kg: number[];
  active: boolean;
  /** Kann ich es mitnehmen (Dabei-Auswahl unterwegs)? null = automatisch nach Ort und Art. */
  portable: boolean | null;
}

export interface Exercise {
  id: number;
  name: string;
  location: 'gym' | 'home' | 'both';
  is_unilateral: boolean;
  cues: string[];
  common_mistakes: string[];
  video_url: string | null;
  video_checked_at: string | null;
  /** 3-Sekunden-Beschreibung: was passiert, in einem Satz. */
  summary: string | null;
  equipment_ids: number[];
}

export interface WorkoutItem {
  id: number;
  position: number;
  block: string;
  exercise_id: number | null;
  /** Anzeigename, wenn keine Übung verknüpft ist oder er abweicht (z. B. „Rudern 500 m“). */
  label: string | null;
  sets: number | null;
  reps: number | null;
  duration_s: number | null;
  distance_m: number | null;
  target_weight_kg: number | null;
  target_zone: string | null;
  rest_s: number | null;
  note: string | null;
}

export interface Workout {
  id: number;
  name: string;
  category: Category;
  format: Format;
  location: WorkoutLocation;
  intensity: Intensity;
  est_minutes: number;
  rounds: number | null;
  rest_between_rounds_s: number | null;
  status: WorkoutStatus;
  source: Source;
  created_at: string;
  items: WorkoutItem[];
  /** Alle Geräte, die die Übungen des Workouts brauchen. */
  equipment_ids: number[];
  /** Hinweis, wie das Training im Gerät startet (z. B. SmartRow-Preset, Garmin-Tagesvorschlag). */
  hint: string | null;
  /** Gerät/App, auf dem das Training läuft. null = Coach führt selbst durch. */
  runs_on: RunsOn | null;
}

export interface Bootstrap {
  equipment: Equipment[];
  exercises: Exercise[];
  workouts: Workout[];
}

/** Ein Trainingsdurchlauf. Wird lokal in IndexedDB geführt und idempotent an den Server gesendet. */
export interface SessionEntry {
  uuid: string;
  item_position: number | null;
  round_or_set: number | null;
  kind: 'set' | 'round' | 'station' | 'step' | 'rest';
  reps: number | null;
  weight_kg: number | null;
  duration_s: number | null;
  completed_at: string;
}

export interface SessionPayload {
  uuid: string;
  workout_id: number;
  workout_snapshot: Workout;
  started_at: string;
  finished_at: string | null;
  rpe: number | null;
  rating: 'up' | 'down' | null;
  /** Wie gut hat es sich angefühlt: 1–5 Sterne. */
  stars: number | null;
  note: string | null;
  entries: SessionEntry[];
}

/** Belastungsfokus aus Garmin (Trainingsstatus, 4 Wochen): Ist-Last und Zielbereich je Stufe. */
export type LoadKey = 'anaerobic' | 'aerobicHigh' | 'aerobicLow';
export interface LoadFocus {
  key: LoadKey;
  label: string;
  load: number;
  min: number;
  max: number;
  status: 'below' | 'within' | 'above';
}

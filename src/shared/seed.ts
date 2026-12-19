// Startdaten: Geräte, Übungen, Workouts. Nur beim ersten Start in die DB geschrieben.
import type { Equipment, Exercise, Workout, WorkoutItem, WorkoutLocation, Category, Format, Intensity, WorkoutStatus } from './types.ts';

export const SEED_EQUIPMENT: Omit<Equipment, 'id'>[] = [
  { name: 'Kettlebells', category: 'kettlebell', location: 'home', weights_kg: [12, 14, 16, 18, 20], active: true },
  { name: 'Klimmzugstange', category: 'bar', location: 'home', weights_kg: [], active: true },
  { name: 'Terrabänder', category: 'bands', location: 'home', weights_kg: [], active: true },
  { name: 'Turnringe', category: 'rings', location: 'home', weights_kg: [], active: true },
  { name: 'WaterRower', category: 'rower', location: 'home', weights_kg: [], active: true },
  { name: 'Kickr Core', category: 'bike', location: 'home', weights_kg: [], active: true },
  { name: 'Gravelbike', category: 'gravel', location: 'away', weights_kg: [], active: true },
  { name: 'Mountainbike', category: 'mtb', location: 'away', weights_kg: [], active: true },
  { name: 'Fitnessstudio', category: 'gym', location: 'gym', weights_kg: [], active: true },
];

type ExSeed = { name: string; location: Exercise['location']; unilateral?: boolean; cues: string[]; mistakes: string[]; equip: string[] };

export const SEED_EXERCISES: ExSeed[] = [
  { name: 'Rows', location: 'home', cues: ['Rücken gerade, Brust stolz', 'Ellbogen eng am Körper', 'Schulterblatt hinten kurz halten'], mistakes: ['Schwung aus der Hüfte', 'Schulter hochziehen'], equip: ['Kettlebells'] },
  { name: 'Cleans', location: 'home', cues: ['Hüftimpuls statt Armzug', 'Kugel eng am Körper führen', 'Weich in Rack-Position fangen'], mistakes: ['Kugel schlägt aufs Handgelenk', 'Arm zieht zu früh'], equip: ['Kettlebells'] },
  { name: 'Swings', location: 'home', cues: ['Explosiver Hip Hinge', 'Knie nur leicht beugen', 'Oben Bauch & Po fest'], mistakes: ['In die Kniebeuge fallen', 'Ins Hohlkreuz gehen'], equip: ['Kettlebells'] },
  { name: 'Goblet Squats', location: 'home', cues: ['Ellbogen zwischen die Knie', 'Fersen fest am Boden', 'Oberkörper aufrecht halten'], mistakes: ['Knie fallen nach innen', 'Rundrücken unten'], equip: ['Kettlebells'] },
  { name: 'Biceps Curls', location: 'home', cues: ['Oberarme ruhig am Rumpf', 'Kontrolliert ablassen', 'Griff fest umschließen'], mistakes: ['Zurücklehnen für Schwung'], equip: ['Kettlebells'] },
  { name: 'Triceps Extensions', location: 'home', cues: ['Ellbogen zeigen nach oben', 'Rippen tief halten', 'Langsam absenken'], mistakes: ['Hohlkreuz beim Strecken', 'Ellbogen wandern auseinander'], equip: ['Kettlebells'] },
  { name: 'Pullover', location: 'home', cues: ['Leichter Bauchdruck halten', 'Arme lang, minimal gebeugt', 'Aus dem Lat zurückziehen'], mistakes: ['Unterer Rücken hebt ab'], equip: ['Kettlebells'] },
  { name: 'Halos (abwechselnd)', location: 'home', cues: ['Kugel eng um den Kopf', 'Rumpf komplett stabil', 'Richtung sauber wechseln'], mistakes: ['Kopf weicht aus', 'Zu hohes Tempo'], equip: ['Kettlebells'] },
  { name: 'Liegestütze', location: 'both', cues: ['Körper eine gerade Linie', 'Hände unter den Schultern', 'Ellbogen ca. 45°'], mistakes: ['Hüfte hängt durch'], equip: [] },
  { name: 'Ausfallschritte mit Kettlebell', location: 'home', cues: ['Oberkörper aufrecht', 'Vorderes Knie über dem Fuß', 'Gewicht gleichmäßig verteilen'], mistakes: ['Knie knallt auf den Boden', 'Rumpf kippt nach vorn'], equip: ['Kettlebells'] },
  { name: 'Ausfallschritte (Eigengewicht)', location: 'both', cues: ['Schritt lang genug wählen', 'Hinteres Knie Richtung Boden', 'Mit Rumpf aufrecht bleiben'], mistakes: ['Vorderes Knie zu weit vor'], equip: [] },
  { name: 'Rudern (WaterRower)', location: 'home', cues: ['Beine zuerst, dann Rumpf, dann Arme', 'Rücken gerade, Rumpf stabil', 'Erholung kontrolliert'], mistakes: ['Arme zuerst', 'Rundrücken am Griff'], equip: ['WaterRower'] },
  { name: 'Ring Rows', location: 'home', cues: ['Körper gerade wie ein Brett', 'Brust Richtung Ringe', 'Ellbogen am Körper'], mistakes: ['Hüfte knickt ab', 'Zu früh Schwung'], equip: ['Turnringe'] },
  { name: 'Terraband Pull-Aparts', location: 'home', cues: ['Arme gestreckt auf Schulterhöhe', 'Schulterblätter zusammenziehen', 'Langsam zurück'], mistakes: ['Schultern hochziehen'], equip: ['Terrabänder'] },
  { name: 'Dead Hang', location: 'home', cues: ['Schultern aktiv nach unten', 'Griff locker, Körper ruhig', 'Weiter atmen'], mistakes: ['Schultern hochgezogen hängen'], equip: ['Klimmzugstange'] },
  { name: 'Kettlebell marschieren', location: 'home', cues: ['KB hoch am Brustkorb', 'Aufrechter Oberkörper', 'Kurze, feste Schritte'], mistakes: ['KB pendelt'], equip: ['Kettlebells'] },
  { name: 'Unterarmstütz', location: 'both', cues: ['Ellbogen unter den Schultern', 'Bauch und Po spannen', 'Gerade Linie von Kopf bis Ferse'], mistakes: ['Hüfte sackt ab'], equip: [] },
  { name: 'Radfahren Intervall', location: 'home', cues: ['Kadenz 85–95', 'Zone nach Puls, nicht nach Gefühl', 'Intervall sauber zu Ende fahren'], mistakes: ['Zu schnell, zu hart'], equip: ['Kickr Core'] },
  { name: 'Gravel locker', location: 'both', cues: ['Lockere Trittfrequenz', 'Puls in Zone 2', 'Pausen nur bei Bedarf'], mistakes: ['Zu schnell gestartet'], equip: ['Gravelbike'] },
  { name: 'Hüftbeuger-Dehnung', location: 'both', cues: ['Becken nach vorn kippen', 'Ruhig atmen, 40 s halten', 'Seite wechseln'], mistakes: ['Hohlkreuz'], equip: [] },
  { name: 'Cat-Cow', location: 'both', cues: ['Wirbel für Wirbel bewegen', 'Bewegung aus der Atmung', 'Nacken locker'], mistakes: ['Hohlkreuz ohne Bewegung'], equip: [] },
];

export const SEED_WORKOUT_NOTE = 'Entwurf: nur King Leonidas ist aktiv.';

interface ItemSeed {
  ex: string; // Übungsname oder ''
  label?: string;
  block?: string;
  sets?: number; reps?: number; duration_s?: number; distance_m?: number; rest_s?: number; zone?: string; note?: string;
}
interface WorkoutSeed {
  name: string; category: Category; format: Format; location: WorkoutLocation; intensity: Intensity;
  est: number; rounds?: number; rest?: number; status: WorkoutStatus; items: ItemSeed[];
}

export const SEED_WORKOUTS: WorkoutSeed[] = [
  {
    name: 'King Leonidas', category: 'kettlebell', format: 'flow', location: 'home', intensity: 'hard', est: 35, rounds: 5, rest: 150, status: 'active',
    items: [
      { ex: 'Rows', reps: 5 }, { ex: 'Cleans', reps: 5 }, { ex: 'Swings', reps: 5 }, { ex: 'Goblet Squats', reps: 5 },
      { ex: 'Biceps Curls', reps: 5 }, { ex: 'Triceps Extensions', reps: 5 }, { ex: 'Pullover', reps: 5 },
      { ex: 'Halos (abwechselnd)', reps: 10 }, { ex: 'Liegestütze', reps: 10 },
    ],
  },
  {
    name: 'Hyrox zuhause', category: 'hyrox', format: 'circuit', location: 'home', intensity: 'hard', est: 40, rounds: 4, rest: 120, status: 'draft',
    items: [
      { ex: 'Rudern (WaterRower)', label: 'Rudern', distance_m: 500 }, { ex: 'Swings', label: 'Kettlebell Swings', reps: 20 },
      { ex: 'Ausfallschritte mit Kettlebell', label: 'Ausfallschritte mit Kettlebell', reps: 20, note: '20 gesamt' },
      { ex: 'Ring Rows', reps: 12 }, { ex: 'Goblet Squats', reps: 20 }, { ex: 'Kettlebell marschieren', label: 'Kettlebell halten, am Platz marschieren', duration_s: 60 },
    ],
  },
  {
    name: 'Locker zuhause', category: 'cardio', format: 'guided', location: 'home', intensity: 'easy', est: 35, status: 'draft',
    items: [
      { ex: 'Rudern (WaterRower)', label: 'Rudern locker', duration_s: 1200, zone: 'Z2' },
      { ex: 'Terraband Pull-Aparts', reps: 15, sets: 2 }, { ex: 'Dead Hang', duration_s: 30, sets: 2 }, { ex: 'Halos (abwechselnd)', reps: 10, sets: 2, note: 'leicht' },
    ],
  },
  {
    name: 'Kraft zuhause Kettlebell', category: 'strength', format: 'strength', location: 'home', intensity: 'moderate', est: 40, status: 'draft',
    items: [
      { ex: 'Goblet Squats', reps: 8, sets: 3, rest_s: 90 }, { ex: 'Rows', reps: 10, sets: 3, rest_s: 90 }, { ex: 'Liegestütze', reps: 8, sets: 3, rest_s: 90 },
    ],
  },
  {
    name: 'Kraft zuhause Ringe', category: 'strength', format: 'strength', location: 'home', intensity: 'moderate', est: 40, status: 'draft',
    items: [
      { ex: 'Ring Rows', reps: 10, sets: 3, rest_s: 90 }, { ex: 'Liegestütze', reps: 10, sets: 3, rest_s: 90 }, { ex: 'Pullover', reps: 10, sets: 3, rest_s: 90 },
    ],
  },
  {
    name: 'Studioplan (Platzhalter)', category: 'strength', format: 'strength', location: 'gym', intensity: 'moderate', est: 45, status: 'draft', items: [],
  },
  {
    name: 'KB Basis', category: 'kettlebell', format: 'flow', location: 'home', intensity: 'moderate', est: 25, rounds: 3, rest: 90, status: 'draft',
    items: [{ ex: 'Swings', reps: 10 }, { ex: 'Goblet Squats', reps: 10 }, { ex: 'Rows', reps: 10 }],
  },
  {
    name: 'KB Halos und Carry', category: 'kettlebell', format: 'flow', location: 'home', intensity: 'easy', est: 20, rounds: 3, rest: 60, status: 'draft',
    items: [{ ex: 'Halos (abwechselnd)', reps: 8 }, { ex: 'Kettlebell marschieren', duration_s: 40 }, { ex: 'Pullover', reps: 8 }],
  },
  {
    name: 'Hyrox light zuhause', category: 'hyrox', format: 'circuit', location: 'home', intensity: 'moderate', est: 30, rounds: 3, rest: 90, status: 'draft',
    items: [{ ex: 'Rudern (WaterRower)', label: 'Rudern', distance_m: 250 }, { ex: 'Swings', label: 'Kettlebell Swings', reps: 15 }, { ex: 'Goblet Squats', reps: 15 }, { ex: 'Ring Rows', reps: 8 }],
  },
  {
    name: 'Hyrox kurz zuhause', category: 'hyrox', format: 'circuit', location: 'home', intensity: 'easy', est: 20, rounds: 2, rest: 60, status: 'draft',
    items: [{ ex: 'Rudern (WaterRower)', label: 'Rudern', distance_m: 250 }, { ex: 'Swings', label: 'Kettlebell Swings', reps: 10 }, { ex: 'Ring Rows', reps: 6 }],
  },
  {
    name: 'Eigengewicht Circuit', category: 'bodyweight', format: 'circuit', location: 'any', intensity: 'moderate', est: 25, rounds: 4, rest: 60, status: 'draft',
    items: [{ ex: 'Liegestütze', reps: 10 }, { ex: 'Ausfallschritte (Eigengewicht)', reps: 12 }, { ex: 'Unterarmstütz', duration_s: 40 }],
  },
  {
    name: 'Eigengewicht locker', category: 'bodyweight', format: 'strength', location: 'any', intensity: 'easy', est: 20, status: 'draft',
    items: [{ ex: 'Liegestütze', reps: 8, sets: 2, rest_s: 60 }, { ex: 'Unterarmstütz', duration_s: 30, sets: 2, rest_s: 60 }],
  },
  {
    name: 'Eigengewicht hart', category: 'bodyweight', format: 'circuit', location: 'any', intensity: 'hard', est: 30, rounds: 5, rest: 45, status: 'draft',
    items: [{ ex: 'Liegestütze', reps: 15 }, { ex: 'Ausfallschritte (Eigengewicht)', reps: 16 }, { ex: 'Unterarmstütz', duration_s: 45 }],
  },
  {
    name: 'Rudern Intervalle zuhause', category: 'cardio', format: 'guided', location: 'home', intensity: 'moderate', est: 30, status: 'draft',
    items: [{ ex: 'Rudern (WaterRower)', label: 'Rudern 3 min hart', duration_s: 180, sets: 5, zone: 'Z4', rest_s: 120 }],
  },
  {
    name: 'Kickr Intervalle zuhause', category: 'cardio', format: 'guided', location: 'home', intensity: 'hard', est: 30, status: 'draft',
    items: [{ ex: 'Radfahren Intervall', label: 'Radfahren 5 min', duration_s: 300, sets: 4, zone: 'Z4', rest_s: 180 }],
  },
  {
    name: 'Gravel locker unterwegs', category: 'cardio', format: 'guided', location: 'away', intensity: 'easy', est: 40, status: 'draft',
    items: [{ ex: 'Gravel locker', label: 'Gravel locker 40 min', duration_s: 2400, zone: 'Z2' }],
  },
  {
    name: 'Mobility Hüfte und Rücken', category: 'mobility', format: 'guided', location: 'any', intensity: 'easy', est: 15, status: 'draft',
    items: [{ ex: 'Hüftbeuger-Dehnung', duration_s: 40, sets: 2 }, { ex: 'Cat-Cow', reps: 10, sets: 2 }],
  },
  {
    name: 'Mobility Schulter', category: 'mobility', format: 'guided', location: 'home', intensity: 'easy', est: 15, status: 'draft',
    items: [{ ex: 'Terraband Pull-Aparts', reps: 15, sets: 2 }, { ex: 'Dead Hang', duration_s: 30, sets: 2 }],
  },
  {
    name: 'Mobility Abend', category: 'mobility', format: 'guided', location: 'any', intensity: 'easy', est: 20, status: 'draft',
    items: [{ ex: 'Hüftbeuger-Dehnung', duration_s: 60, sets: 1 }, { ex: 'Cat-Cow', reps: 10, sets: 2 }, { ex: 'Dead Hang', duration_s: 30, sets: 1 }],
  },
];

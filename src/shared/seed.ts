// Startdaten: Geräte, Übungen, Workouts. Nur beim ersten Start in die DB geschrieben.
import type { Equipment, Exercise, Workout, WorkoutItem, WorkoutLocation, Category, Format, Intensity, WorkoutStatus, RunsOn } from './types.ts';

export const SEED_EQUIPMENT: Omit<Equipment, 'id' | 'portable'>[] = [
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

type ExSeed = { name: string; summary: string; location: Exercise['location']; unilateral?: boolean; cues: string[]; mistakes: string[]; equip: string[] };

/** 3-Sekunden-Beschreibung je Übung (Startwerte). */
export const SEED_SUMMARY: Record<string, string> = {
  "Rows": "Kettlebell in einer Hand, Hüfte flach, Kugel zur Hüfte ziehen und kontrolliert absenken.",
  "Cleans": "Kugel aus dem Schwung hoch in die Rack-Position führen, weich fangen, dann zurück nach unten.",
  "Swings": "Hüfte nach hinten schieben, Kugel zwischen den Beinen, Hüftstreckung schwingt sie bis Brusthöhe.",
  "Goblet Squats": "Kugel vor der Brust halten, tief in die Hocke, Ellbogen innen an den Knien, aufrecht zurück.",
  "Biceps Curls": "Ellbogen fixiert am Rumpf, Kugel zur Schulter curlen und langsam wieder ablassen.",
  "Triceps Extensions": "Kugel hinter dem Kopf, Ellbogen zeigen nach oben, Arme strecken und langsam zurück.",
  "Pullover": "Liegend Kugel über der Brust, Arme leicht gebeugt nach hinten absenken, dann zurückziehen.",
  "Halos (abwechselnd)": "Kugel mit einer Hand am Griff um den Kopf kreisen, Richtung wechseln, Rumpf bleibt still.",
  "Liegestütze": "Körper gerade wie ein Brett, Brust zum Boden, Ellbogen schräg nach hinten, kraftvoll hochdrücken.",
  "Ausfallschritte mit Kettlebell": "Kugel in einer Hand, großer Schritt nach vorn, hinteres Knie zum Boden, zurück in den Stand.",
  "Ausfallschritte (Eigengewicht)": "Großer Schritt nach vorn, hinteres Knie fast am Boden, zurück in den Stand.",
  "Rudern (WaterRower)": "Beine drücken, Rumpf nach hinten, Arme zum Bauch ziehen, dann in umgekehrter Reihenfolge zurück.",
  "Ring Rows": "Unter den Ringen Körper gerade, Brust zu den Ringen ziehen, langsam zurück strecken.",
  "Terraband Pull-Aparts": "Band auf Brusthöhe auseinanderziehen, Schulterblätter zusammen, langsam zurück lassen.",
  "Dead Hang": "An der Stange hängen, Schultern aktiv nach unten, Körper ruhig, locker weiteratmen.",
  "Kettlebell marschieren": "Kugel vor der Brust halten, auf der Stelle marschieren, Oberkörper bleibt aufrecht.",
  "Unterarmstütz": "Auf den Unterarmen, Körper eine Linie, Bauch und Po angespannt halten.",
  "Radfahren Intervall": "Intervall im vorgegebenen Puls fahren, Kadenz hoch halten, Pause locker rollen.",
  "Gravel locker": "Locker in Zone 2 fahren, gleichmäßige Trittfrequenz, ein Gespräch ist möglich.",
  "Hüftbeuger-Dehnung": "Ausfallposition, Becken nach vorn kippen, Hüfte sinken lassen, 40 Sekunden halten.",
  "Cat-Cow": "Auf allen Vieren Rücken im Atemrhythmus abwechselnd runden und in die Mulde senken.",
  "Glute Bridge": "Rückenlage, Füße aufgestellt, Becken heben bis Knie, Hüfte und Schulter eine Linie bilden, langsam ablassen.",
  "Ausfallschritt mit Rotation": "Tiefer Ausfallschritt, Hand innen neben den Fuß, Oberkörper zum vorderen Bein aufdrehen, Arm zur Decke.",
  "90/90 Hüftrotation": "Sitzend, beide Beine 90 Grad gebeugt, Knie abwechselnd zur anderen Seite kippen, Oberkörper aufrecht.",
  "Kindhaltung": "Knie breit, Po zu den Fersen, Arme lang nach vorn, ruhig in den unteren Rücken atmen.",
  "BWS-Rotation": "Vierfüßlerstand, eine Hand an den Hinterkopf, Ellbogen nach unten führen, dann zur Decke aufdrehen.",
  "Wandengel": "Rücken an der Wand, Arme im U an der Wand, langsam nach oben schieben und wieder zurück.",
  "Band Dislocates": "Band breit greifen, mit gestreckten Armen über den Kopf nach hinten führen und zurück."
};

const BASE_EXERCISES: ExSeed[] = [
  { name: 'Rows', summary: "Kettlebell in einer Hand, Hüfte flach, Kugel zur Hüfte ziehen und kontrolliert absenken.", location: 'home', cues: ['Rücken gerade, Brust stolz', 'Ellbogen eng am Körper', 'Schulterblatt hinten kurz halten'], mistakes: ['Schwung aus der Hüfte', 'Schulter hochziehen'], equip: ['Kettlebells'] },
  { name: 'Cleans', summary: "Kugel aus dem Schwung hoch in die Rack-Position führen, weich fangen, dann zurück nach unten.", location: 'home', cues: ['Hüftimpuls statt Armzug', 'Kugel eng am Körper führen', 'Weich in Rack-Position fangen'], mistakes: ['Kugel schlägt aufs Handgelenk', 'Arm zieht zu früh'], equip: ['Kettlebells'] },
  { name: 'Swings', summary: "Hüfte nach hinten schieben, Kugel zwischen den Beinen, Hüftstreckung schwingt sie bis Brusthöhe.", location: 'home', cues: ['Explosiver Hip Hinge', 'Knie nur leicht beugen', 'Oben Bauch & Po fest'], mistakes: ['In die Kniebeuge fallen', 'Ins Hohlkreuz gehen'], equip: ['Kettlebells'] },
  { name: 'Goblet Squats', summary: "Kugel vor der Brust halten, tief in die Hocke, Ellbogen innen an den Knien, aufrecht zurück.", location: 'home', cues: ['Ellbogen zwischen die Knie', 'Fersen fest am Boden', 'Oberkörper aufrecht halten'], mistakes: ['Knie fallen nach innen', 'Rundrücken unten'], equip: ['Kettlebells'] },
  { name: 'Biceps Curls', summary: "Ellbogen fixiert am Rumpf, Kugel zur Schulter curlen und langsam wieder ablassen.", location: 'home', cues: ['Oberarme ruhig am Rumpf', 'Kontrolliert ablassen', 'Griff fest umschließen'], mistakes: ['Zurücklehnen für Schwung'], equip: ['Kettlebells'] },
  { name: 'Triceps Extensions', summary: "Kugel hinter dem Kopf, Ellbogen zeigen nach oben, Arme strecken und langsam zurück.", location: 'home', cues: ['Ellbogen zeigen nach oben', 'Rippen tief halten', 'Langsam absenken'], mistakes: ['Hohlkreuz beim Strecken', 'Ellbogen wandern auseinander'], equip: ['Kettlebells'] },
  { name: 'Pullover', summary: "Liegend Kugel über der Brust, Arme leicht gebeugt nach hinten absenken, dann zurückziehen.", location: 'home', cues: ['Leichter Bauchdruck halten', 'Arme lang, minimal gebeugt', 'Aus dem Lat zurückziehen'], mistakes: ['Unterer Rücken hebt ab'], equip: ['Kettlebells'] },
  { name: 'Halos (abwechselnd)', summary: "Kugel mit einer Hand am Griff um den Kopf kreisen, Richtung wechseln, Rumpf bleibt still.", location: 'home', cues: ['Kugel eng um den Kopf', 'Rumpf komplett stabil', 'Richtung sauber wechseln'], mistakes: ['Kopf weicht aus', 'Zu hohes Tempo'], equip: ['Kettlebells'] },
  { name: 'Liegestütze', summary: "Körper gerade wie ein Brett, Brust zum Boden, Ellbogen schräg nach hinten, kraftvoll hochdrücken.", location: 'both', cues: ['Körper eine gerade Linie', 'Hände unter den Schultern', 'Ellbogen ca. 45°'], mistakes: ['Hüfte hängt durch'], equip: [] },
  { name: 'Ausfallschritte mit Kettlebell', summary: "Kugel in einer Hand, großer Schritt nach vorn, hinteres Knie zum Boden, zurück in den Stand.", location: 'home', cues: ['Oberkörper aufrecht', 'Vorderes Knie über dem Fuß', 'Gewicht gleichmäßig verteilen'], mistakes: ['Knie knallt auf den Boden', 'Rumpf kippt nach vorn'], equip: ['Kettlebells'] },
  { name: 'Ausfallschritte (Eigengewicht)', summary: "Großer Schritt nach vorn, hinteres Knie fast am Boden, zurück in den Stand.", location: 'both', cues: ['Schritt lang genug wählen', 'Hinteres Knie Richtung Boden', 'Mit Rumpf aufrecht bleiben'], mistakes: ['Vorderes Knie zu weit vor'], equip: [] },
  { name: 'Rudern (WaterRower)', summary: "Beine drücken, Rumpf nach hinten, Arme zum Bauch ziehen, dann in umgekehrter Reihenfolge zurück.", location: 'home', cues: ['Beine zuerst, dann Rumpf, dann Arme', 'Rücken gerade, Rumpf stabil', 'Erholung kontrolliert'], mistakes: ['Arme zuerst', 'Rundrücken am Griff'], equip: ['WaterRower'] },
  { name: 'Ring Rows', summary: "Unter den Ringen Körper gerade, Brust zu den Ringen ziehen, langsam zurück strecken.", location: 'home', cues: ['Körper gerade wie ein Brett', 'Brust Richtung Ringe', 'Ellbogen am Körper'], mistakes: ['Hüfte knickt ab', 'Zu früh Schwung'], equip: ['Turnringe'] },
  { name: 'Terraband Pull-Aparts', summary: "Band auf Brusthöhe auseinanderziehen, Schulterblätter zusammen, langsam zurück lassen.", location: 'home', cues: ['Arme gestreckt auf Schulterhöhe', 'Schulterblätter zusammenziehen', 'Langsam zurück'], mistakes: ['Schultern hochziehen'], equip: ['Terrabänder'] },
  { name: 'Dead Hang', summary: "An der Stange hängen, Schultern aktiv nach unten, Körper ruhig, locker weiteratmen.", location: 'home', cues: ['Schultern aktiv nach unten', 'Griff locker, Körper ruhig', 'Weiter atmen'], mistakes: ['Schultern hochgezogen hängen'], equip: ['Klimmzugstange'] },
  { name: 'Kettlebell marschieren', summary: "Kugel vor der Brust halten, auf der Stelle marschieren, Oberkörper bleibt aufrecht.", location: 'home', cues: ['KB hoch am Brustkorb', 'Aufrechter Oberkörper', 'Kurze, feste Schritte'], mistakes: ['KB pendelt'], equip: ['Kettlebells'] },
  { name: 'Unterarmstütz', summary: "Auf den Unterarmen, Körper eine Linie, Bauch und Po angespannt halten.", location: 'both', cues: ['Ellbogen unter den Schultern', 'Bauch und Po spannen', 'Gerade Linie von Kopf bis Ferse'], mistakes: ['Hüfte sackt ab'], equip: [] },
  { name: 'Radfahren Intervall', summary: "Intervall im vorgegebenen Puls fahren, Kadenz hoch halten, Pause locker rollen.", location: 'home', cues: ['Kadenz 85–95', 'Zone nach Puls, nicht nach Gefühl', 'Intervall sauber zu Ende fahren'], mistakes: ['Zu schnell, zu hart'], equip: ['Kickr Core'] },
  { name: 'Gravel locker', summary: "Locker in Zone 2 fahren, gleichmäßige Trittfrequenz, ein Gespräch ist möglich.", location: 'both', cues: ['Lockere Trittfrequenz', 'Puls in Zone 2', 'Pausen nur bei Bedarf'], mistakes: ['Zu schnell gestartet'], equip: ['Gravelbike'] },
  { name: 'Hüftbeuger-Dehnung', summary: "Ausfallposition, Becken nach vorn kippen, Hüfte sinken lassen, 40 Sekunden halten.", location: 'both', cues: ['Becken nach vorn kippen', 'Ruhig atmen, 40 s halten', 'Seite wechseln'], mistakes: ['Hohlkreuz'], equip: [] },
  { name: 'Cat-Cow', summary: "Auf allen Vieren Rücken im Atemrhythmus abwechselnd runden und in die Mulde senken.", location: 'both', cues: ['Wirbel für Wirbel bewegen', 'Bewegung aus der Atmung', 'Nacken locker'], mistakes: ['Hohlkreuz ohne Bewegung'], equip: [] },
];

export const SEED_WORKOUT_NOTE = 'Entwurf: nur King Leonidas ist aktiv.';

interface ItemSeed {
  ex: string; // Übungsname oder ''
  label?: string;
  block?: string;
  sets?: number; reps?: number; duration_s?: number; distance_m?: number; rest_s?: number; zone?: string; note?: string;
}
export interface WorkoutSeed {
  name: string; category: Category; format: Format; location: WorkoutLocation; intensity: Intensity;
  est: number; rounds?: number; rest?: number; status: WorkoutStatus; items: ItemSeed[]; hint?: string; runsOn?: RunsOn;
}

const BASE_WORKOUTS: WorkoutSeed[] = [
  {
    name: 'King Leonidas', category: 'kettlebell', format: 'flow', location: 'home', intensity: 'hard', est: 35, rounds: 5, rest: 120, status: 'active',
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
      { ex: 'Ausfallschritte mit Kettlebell', label: 'Ausfallschritte mit Kettlebell', reps: 20, note: 'beide Beine zusammen' },
      { ex: 'Ring Rows', reps: 12 }, { ex: 'Goblet Squats', reps: 20 }, { ex: 'Kettlebell marschieren', label: 'Kettlebell halten, am Platz marschieren', duration_s: 60 },
    ],
  },
  {
    name: 'Locker zuhause', category: 'cardio', format: 'guided', location: 'home', intensity: 'easy', est: 35, status: 'draft',
    items: [
      { ex: 'Rudern (WaterRower)', label: 'Rudern locker', duration_s: 1200, zone: 'Z2' },
      { ex: 'Terraband Pull-Aparts', reps: 15, sets: 2, rest_s: 30 }, { ex: 'Dead Hang', duration_s: 30, sets: 2, rest_s: 60 }, { ex: 'Halos (abwechselnd)', reps: 10, sets: 2, rest_s: 30, note: 'leicht' },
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
    name: 'Hyrox light zuhause', category: 'hyrox', format: 'circuit', location: 'home', intensity: 'moderate', est: 30, rounds: 3, rest: 90, status: 'draft',
    items: [{ ex: 'Rudern (WaterRower)', label: 'Rudern', distance_m: 250 }, { ex: 'Swings', label: 'Kettlebell Swings', reps: 15 }, { ex: 'Goblet Squats', reps: 15 }, { ex: 'Ring Rows', reps: 8 }],
  },
  {
    name: 'Eigengewicht Circuit', category: 'bodyweight', format: 'circuit', location: 'any', intensity: 'moderate', est: 25, rounds: 4, rest: 60, status: 'draft',
    items: [{ ex: 'Liegestütze', reps: 10 }, { ex: 'Ausfallschritte (Eigengewicht)', reps: 12 }, { ex: 'Unterarmstütz', duration_s: 40 }],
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
];

/** Isolierte Rudereinheiten (WaterRower / SmartRow), keine Kombi-Workouts. Ziele: Zeit, Strecke, Schlagzahl, Splits.
 *  Wird per Marke einmal in bestehende Datenbanken nachgetragen (db.ts „rowing-v1“). */
export const SEED_ROWING: WorkoutSeed[] = [
  {
    name: 'Rudern locker 20 min', category: 'rowing', runsOn: 'smartrow', hint: "Kein Preset in SmartRow. Als Zeitfahrt mit 20:00 starten.", format: 'guided', location: 'home', intensity: 'easy', est: 22, status: 'active',
    items: [{ ex: 'Rudern (WaterRower)', label: 'Rudern locker', duration_s: 1200, zone: 'Z2', note: '18–20 Schläge/min, Atem ruhig, Rücken gerade' }],
  },
  {
    name: 'Rudern Grundlage 40 min', category: 'rowing', runsOn: 'smartrow', hint: "Kein Preset in SmartRow. Als Zeitfahrt mit 40:00 starten.", format: 'guided', location: 'home', intensity: 'easy', est: 42, status: 'active',
    items: [{ ex: 'Rudern (WaterRower)', label: 'Rudern gleichmäßig', duration_s: 2400, zone: 'Z2', note: '20–22 Schläge/min, Splits konstant halten' }],
  },
  {
    name: 'Rudern 5 × 2:00', category: 'rowing', runsOn: 'smartrow', hint: "Exakt in SmartRow: Intermediate › 04 „02:00 on / 01:00 rest (x5)“.", format: 'guided', location: 'home', intensity: 'moderate', est: 20, status: 'active',
    items: [{ ex: 'Rudern (WaterRower)', label: 'Rudern 2:00 zügig', duration_s: 120, sets: 5, rest_s: 60, zone: 'Z4', note: '24–26 Schläge/min, in der Pause locker weiterrudern' }],
  },
  {
    name: 'Rudern Hoch Aerob 6 × 2:30', category: 'rowing', runsOn: 'smartrow', hint: "Exakt in SmartRow: Intermediate › 03 „02:30 / 01:00 min rest (x6)“.", format: 'guided', location: 'home', intensity: 'moderate', est: 30, status: 'active',
    items: [{ ex: 'Rudern (WaterRower)', label: 'Rudern 2:30 hart', duration_s: 150, sets: 6, rest_s: 60, zone: 'Z4', note: '24–26 Schläge/min, in der Pause locker weiterrudern' }],
  },
  {
    name: 'Rudern 6 × 500 m', category: 'rowing', runsOn: 'smartrow', hint: "Exakt in SmartRow: SR Favorites › 05 „500m / 01:00 rest (x6)“.", format: 'guided', location: 'home', intensity: 'hard', est: 22, status: 'active',
    items: [{ ex: 'Rudern (WaterRower)', label: 'Rudern 500 m schnell', distance_m: 500, sets: 6, rest_s: 60, zone: 'Z4', note: 'Gleichmäßiger Split, letzte 100 m nicht überziehen' }],
  },
  {
    name: 'Rudern Pyramide 1–4–1 min', category: 'rowing', runsOn: 'smartrow', hint: "Kein Preset in SmartRow (die Pyramiden dort sind Schlag-, Kalorien- oder Distanz-Pyramiden). Pausiert, bis ein passendes Preset feststeht.", format: 'guided', location: 'home', intensity: 'hard', est: 35, status: 'paused',
    items: [
      { ex: 'Rudern (WaterRower)', label: 'Rudern 1 min', duration_s: 60, zone: 'Z4', rest_s: 60 },
      { ex: 'Rudern (WaterRower)', label: 'Rudern 2 min', duration_s: 120, zone: 'Z4', rest_s: 60 },
      { ex: 'Rudern (WaterRower)', label: 'Rudern 3 min', duration_s: 180, zone: 'Z4', rest_s: 60 },
      { ex: 'Rudern (WaterRower)', label: 'Rudern 4 min', duration_s: 240, zone: 'Z4', rest_s: 90 },
      { ex: 'Rudern (WaterRower)', label: 'Rudern 3 min', duration_s: 180, zone: 'Z4', rest_s: 60 },
      { ex: 'Rudern (WaterRower)', label: 'Rudern 2 min', duration_s: 120, zone: 'Z4', rest_s: 60 },
      { ex: 'Rudern (WaterRower)', label: 'Rudern 1 min', duration_s: 60, zone: 'Z4' },
    ],
  },
];

/** Laufen: Pace und Länge entscheidet der Garmin-Tagesvorschlag auf der Uhr. Coach entscheidet nur, ob Laufen heute passt.
 *  Gerät „Laufschuhe“, Übung „Laufen“, eine Einheit. Nachgetragen per db.ts „running-v1“, alte Läufe weg per „running-v2“. */
export const GARMIN_RUN_HINT = 'Auf der Uhr: Laufen › Tagesvorschlag starten. Pace und Dauer gibt Garmin vor.';
export const SEED_RUNNING = {
  equipment: { name: 'Laufschuhe', category: 'shoes', location: 'away' as const },
  exercises: [
    { name: 'Laufen', summary: 'Tagesvorschlag der Uhr laufen. Pace und Dauer gibt Garmin vor.', location: 'both' as const,
      cues: ['Uhr: Laufen › Tagesvorschlag', 'Vorgaben der Uhr folgen', 'Danach hier abhaken'], mistakes: ['Schneller als vorgegeben'] },
  ],
  workouts: [
    {
      // est = großzügige Schätzung nur für die Tageslicht-Regel (lieber zu früh nicht mehr vorschlagen als im Dunkeln laufen);
      // die echte Dauer kommt von Garmin.
      name: 'Laufen', category: 'cardio', format: 'guided', location: 'away', intensity: 'easy', est: 60, status: 'active',
      runsOn: 'garmin', hint: GARMIN_RUN_HINT,
      items: [{ ex: 'Laufen', label: 'Laufen nach Tagesvorschlag der Uhr' }],
    },
  ] as WorkoutSeed[],
};

/** Frühere Laufeinheiten mit fester Pace/Intervallen (running-v1). Werden durch den Garmin-Tagesvorschlag ersetzt. */
export const RETIRED_RUNS = ['Lauf locker 30 min', 'Lauf Fahrtspiel 6 × 1 min'];

/** Rudereinheiten ohne exaktes SmartRow-Preset (Grundidee: nichts im Builder anlegen). rowing-v2 ersetzt bzw. pausiert sie. */
export const RETIRED_ROWING = ['Rudern Schwelle 4 × 4 min', 'Rudern 4 × 500 m'];
export const PAUSED_ROWING = ['Rudern Pyramide 1–4–1 min'];

/** Ausfahrten: ohne Vorgaben (keine Watt, keine Zone, keine Dauer). Coach sagt nur, dass es heute passt und bis wann es hell ist.
 *  est = Schätzung nur für die Tageslicht-Regel. Eingetragen per db.ts „rides-v1“, eine Übung je Rad (Übung → Gerät). */
export const RIDE_HINT = 'Ausfahrt ohne Vorgaben. Länge nach Lust und Tageslicht.';
export const SEED_RIDES: { bike: 'road' | 'gravel' | 'mtb'; exercise: string; workout: WorkoutSeed }[] = [
  { bike: 'road', exercise: 'Ausfahrt Rennrad', workout: {
    name: 'Ausfahrt Rennrad', category: 'cardio', format: 'guided', location: 'away', intensity: 'easy', est: 90, status: 'active',
    runsOn: 'free', hint: RIDE_HINT, items: [{ ex: 'Ausfahrt Rennrad', label: 'Ausfahrt' }] } },
  { bike: 'gravel', exercise: 'Ausfahrt Gravel', workout: {
    name: 'Ausfahrt Gravel', category: 'cardio', format: 'guided', location: 'away', intensity: 'easy', est: 60, status: 'active',
    runsOn: 'free', hint: RIDE_HINT, items: [{ ex: 'Ausfahrt Gravel', label: 'Ausfahrt' }] } },
  { bike: 'mtb', exercise: 'Ausfahrt MTB', workout: {
    name: 'Ausfahrt MTB', category: 'cardio', format: 'guided', location: 'away', intensity: 'easy', est: 60, status: 'active',
    runsOn: 'free', hint: RIDE_HINT, items: [{ ex: 'Ausfahrt MTB', label: 'Ausfahrt' }] } },
];
/** Frühere Rad-Einheit mit Vorgabe (40 min Z2), widerspricht „Ausfahrt ist Ausfahrt“. */
export const RETIRED_RIDES = ['Gravel locker unterwegs'];

/** Klarheit Sätze/Pausen (db.ts „structure-v1“): fehlende Pausen zwischen Sätzen und „je Seite“ in bestehende Datenbanken.
 *  [Workout, Position, rest_s, note] – nur Seed-Workouts. */
export const STRUCTURE_FIXES: [string, number, number | null, string | null][] = [
  ['Locker zuhause', 2, 30, null], ['Locker zuhause', 3, 60, null], ['Locker zuhause', 4, 30, 'leicht'],
  ['Hyrox zuhause', 3, null, 'beide Beine zusammen'],
  ['Rudern 5 × 2:00', 1, 60, '24–26 Schläge/min, in der Pause locker weiterrudern'],
  ['Rudern Hoch Aerob 6 × 2:30', 1, 60, '24–26 Schläge/min, in der Pause locker weiterrudern'],
];

/** Neue Übungen (content-v1): Mobility und Eigengewicht, ohne Sprünge und ohne Laufen. */
export const NEW_EXERCISES: ExSeed[] = [
  { name: 'Glute Bridge', summary: 'Rückenlage, Füße aufgestellt, Becken heben bis Knie, Hüfte und Schulter eine Linie bilden, langsam ablassen.',
    location: 'both', cues: ['Fersen in den Boden drücken', 'Oben den Po anspannen', 'Rippen unten lassen'], mistakes: ['Hohlkreuz oben'], equip: [] },
  { name: 'Ausfallschritt mit Rotation', summary: 'Tiefer Ausfallschritt, Hand innen neben den Fuß, Oberkörper zum vorderen Bein aufdrehen, Arm zur Decke.',
    location: 'both', unilateral: true, cues: ['Hinteres Bein lang', 'Blick folgt der Hand', 'Ruhig weiteratmen'], mistakes: ['Hüfte kippt weg'], equip: [] },
  { name: '90/90 Hüftrotation', summary: 'Sitzend, beide Beine 90 Grad gebeugt, Knie abwechselnd zur anderen Seite kippen, Oberkörper aufrecht.',
    location: 'both', cues: ['Aufrecht sitzen', 'Langsam wechseln', 'Hände dürfen hinten stützen'], mistakes: ['Rundrücken'], equip: [] },
  { name: 'Kindhaltung', summary: 'Knie breit, Po zu den Fersen, Arme lang nach vorn, ruhig in den unteren Rücken atmen.',
    location: 'both', cues: ['Arme lang nach vorn', 'Stirn ablegen', 'Tief in den Bauch atmen'], mistakes: ['Schultern hochgezogen'], equip: [] },
  { name: 'BWS-Rotation', summary: 'Vierfüßlerstand, eine Hand an den Hinterkopf, Ellbogen nach unten führen, dann zur Decke aufdrehen.',
    location: 'both', unilateral: true, cues: ['Becken bleibt still', 'Beim Aufdrehen ausatmen', 'Blick folgt dem Ellbogen'], mistakes: ['Drehung aus der Hüfte'], equip: [] },
  { name: 'Wandengel', summary: 'Rücken an der Wand, Arme im U an der Wand, langsam nach oben schieben und wieder zurück.',
    location: 'both', cues: ['Unterer Rücken an der Wand', 'Handrücken bleiben an der Wand', 'Langsam bewegen'], mistakes: ['Hohlkreuz'], equip: [] },
  { name: 'Band Dislocates', summary: 'Band breit greifen, mit gestreckten Armen über den Kopf nach hinten führen und zurück.',
    location: 'home', cues: ['Arme gestreckt', 'Griff breit genug wählen', 'Rippen unten lassen'], mistakes: ['Schultern ziehen hoch'], equip: ['Terrabänder'] },
];

/** Überarbeitete Workouts (content-v1): vorher unter 10 min, jetzt mit sinnvollem Umfang. Minuten = estimateMinutes. */
export const REVISED_WORKOUTS: WorkoutSeed[] = [
  {
    name: 'KB Basis', category: 'kettlebell', format: 'flow', location: 'home', intensity: 'moderate', est: 17, rounds: 4, rest: 90, status: 'draft',
    items: [{ ex: 'Swings', reps: 15 }, { ex: 'Goblet Squats', reps: 10 }, { ex: 'Rows', reps: 8, note: 'je Seite' }, { ex: 'Halos (abwechselnd)', reps: 8 }, { ex: 'Liegestütze', reps: 8 }],
  },
  {
    name: 'KB Halos und Carry', category: 'kettlebell', format: 'flow', location: 'home', intensity: 'easy', est: 15, rounds: 4, rest: 60, status: 'draft',
    items: [{ ex: 'Halos (abwechselnd)', reps: 10 }, { ex: 'Kettlebell marschieren', duration_s: 60 }, { ex: 'Pullover', reps: 10 }, { ex: 'Glute Bridge', reps: 12 }],
  },
  {
    name: 'Eigengewicht locker', category: 'bodyweight', format: 'strength', location: 'any', intensity: 'easy', est: 15, status: 'draft',
    items: [
      { ex: 'Liegestütze', reps: 8, sets: 3, rest_s: 60 }, { ex: 'Ausfallschritte (Eigengewicht)', reps: 8, sets: 3, rest_s: 60, note: 'je Seite' },
      { ex: 'Glute Bridge', reps: 12, sets: 3, rest_s: 45 }, { ex: 'Unterarmstütz', duration_s: 30, sets: 3, rest_s: 45 },
    ],
  },
  {
    name: 'Mobility Hüfte und Rücken', category: 'mobility', format: 'guided', location: 'any', intensity: 'easy', est: 12, status: 'draft',
    items: [
      { ex: 'Cat-Cow', reps: 10, sets: 2, rest_s: 20 },
      { ex: 'Ausfallschritt mit Rotation', reps: 5, sets: 2, rest_s: 20, note: 'je Seite' },
      { ex: 'Hüftbeuger-Dehnung', duration_s: 40, sets: 2, rest_s: 10, note: 'je Seite' },
      { ex: '90/90 Hüftrotation', reps: 8, sets: 2, rest_s: 20 },
      { ex: 'Glute Bridge', reps: 12, sets: 2, rest_s: 30 },
      { ex: 'Kindhaltung', duration_s: 60 },
    ],
  },
  {
    name: 'Mobility Schulter', category: 'mobility', format: 'guided', location: 'home', intensity: 'easy', est: 12, status: 'draft',
    items: [
      { ex: 'Terraband Pull-Aparts', reps: 15, sets: 2, rest_s: 30 },
      { ex: 'Band Dislocates', reps: 10, sets: 2, rest_s: 30 },
      { ex: 'Wandengel', reps: 10, sets: 2, rest_s: 30 },
      { ex: 'BWS-Rotation', reps: 6, sets: 2, rest_s: 20, note: 'je Seite' },
      { ex: 'Dead Hang', duration_s: 30, sets: 2, rest_s: 60 },
    ],
  },
];
/** Unter 10 min und nur ein Doppel anderer Workouts: entfernt (mit Verlauf: pausiert). */
export const REMOVED_WORKOUTS = ['Hyrox kurz zuhause', 'Mobility Abend'];

export const SEED_WORKOUTS: WorkoutSeed[] = [...BASE_WORKOUTS, ...REVISED_WORKOUTS];
export const SEED_EXERCISES: ExSeed[] = [...BASE_EXERCISES, ...NEW_EXERCISES];

/** EMOM aus dem Reel (23.12.2026): ganzer Rücken ohne Klimmzug, eine Kettlebell, 20 Minuten. Migration emom-ruecken-v1. */
export const EMOM_EXERCISES: ExSeed[] = [
  { name: 'Gorilla Rows', summary: 'Breiter Stand, Hüfte weit nach hinten, Rücken lang; Kugel vor den Füßen abwechselnd einarmig zur Hüfte ziehen.',
    location: 'home', unilateral: true, cues: ['Hüfte hinten, Rücken flach', 'Ellbogen nah am Körper zur Hüfte', 'Nicht aufdrehen'], mistakes: ['Runder Rücken', 'Aus dem Bizeps ziehen'], equip: ['Kettlebells'] },
  { name: 'Pullover im Knien', summary: 'Kniend, Kugel mit beiden Händen an den Hörnern vor der Hüfte; mit langen Armen bogenförmig über Kopf und zurück, Rippen unten.',
    location: 'home', cues: ['Bauch fest, Rippen unten', 'Arme lang, leicht gebeugt', 'Aus dem Lat zurückziehen'], mistakes: ['Hohlkreuz über Kopf', 'Schwung aus der Hüfte'], equip: ['Kettlebells'] },
];

export const EMOM_RUECKEN: WorkoutSeed = {
  name: 'Rücken EMOM', category: 'kettlebell', format: 'emom', location: 'home', intensity: 'moderate', est: 20, rounds: 5, status: 'active',
  items: [
    { ex: 'Gorilla Rows', reps: 10, note: '5 je Seite' },
    { ex: 'Pullover im Knien', reps: 10 },
    { ex: 'Swings', reps: 15 },
    { ex: 'Halos (abwechselnd)', reps: 10, note: '5 je Seite' },
  ],
};

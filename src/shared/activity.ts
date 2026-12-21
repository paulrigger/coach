// Garmin-Aktivitäten in Coach: Zeit, Bezeichnung, Zuordnung zur Rotation, harte Einheit. Rein, getestet.
import { RULES, isHardSession } from './rules.ts';

/** Garmin-Startzeit „2026-12-18 17:42:18“ ist Wiener Ortszeit → UTC-Millisekunden. */
export function garminStartMs(s: string): number {
  const asUtc = Date.parse(s.replace(' ', 'T') + 'Z');
  const local = new Date(asUtc);
  const wall = Date.parse(
    new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Vienna', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(local).replace(' ', 'T') + 'Z');
  return asUtc - (wall - asUtc);
}

const LABEL: Record<string, string> = {
  running: 'Laufen', trail_running: 'Trailrun', treadmill_running: 'Laufband', road_biking: 'Rennrad', gravel_cycling: 'Gravel',
  mountain_biking: 'MTB', cycling: 'Radfahren', indoor_cycling: 'Indoor-Rad', virtual_ride: 'Indoor-Rad', indoor_rowing: 'Indoor-Rudern',
  rowing: 'Rudern', hiking: 'Wandern', walking: 'Gehen', lap_swimming: 'Schwimmen', open_water_swimming: 'Freiwasser',
  strength_training: 'Kraft',
};
/** Bezeichnung für den Verlauf: Typ auf Deutsch, sonst der Garmin-Name. */
export const activityLabel = (type: string | null, name: string | null) => (type && LABEL[type]) || name || 'Aktivität';

/** Welche Coach-Einheit eine Uhr-Aktivität „erledigt“ (Rotation). Allgemeines „cycling“ (Alltagsfahrten) zählt bewusst nicht. */
export function rotationKey(type: string | null): 'run' | 'road' | 'gravel' | 'mtb' | null {
  switch (type) {
    case 'running': case 'trail_running': case 'treadmill_running': return 'run';
    case 'road_biking': return 'road';
    case 'gravel_cycling': return 'gravel';
    case 'mountain_biking': return 'mtb';
    default: return null;
  }
}

/** Ereignis für die Regel „letzte harte Einheit“: Coach-Training (RPE, Puls der zugeordneten Aktivität) oder Uhr-Aktivität (Puls). */
export interface HardEvent { endMs: number; rpe: number | null; avgHr: number | null }

/** Stunden seit der letzten harten Einheit (RPE ≥ 8 oder Ø-Puls ≥ Schwelle), null = keine. Zukünftige Zeiten zählen nicht. */
export function hoursSinceLastHard(events: HardEvent[], nowMs: number, rules = RULES): number | null {
  let best: number | null = null;
  for (const e of events) {
    if (e.endMs > nowMs || !isHardSession({ rpe: e.rpe, avgHr: e.avgHr }, rules)) continue;
    const h = (nowMs - e.endMs) / 3600_000;
    if (best === null || h < best) best = h;
  }
  return best;
}

/** Kategorie einer Uhr-Aktivität für Farbe und Legende (Kalender im Verlauf). */
export function activityCategory(type: string | null): 'cardio' | 'rowing' | 'strength' | 'mobility' {
  switch (type) {
    case 'indoor_rowing': case 'rowing': return 'rowing';
    case 'other': case 'strength_training': return 'strength';
    case 'yoga': case 'pilates': case 'breathwork': return 'mobility';
    default: return 'cardio';
  }
}

/** Kalendertag in Wiener Zeit: „2026-12-21“. */
export const viennaDay = (iso: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Vienna', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));

/** Monatsraster ab Montag: Wochen mit Tagen („2026-12-01“) bzw. null für Leerfelder. */
export function monthGrid(year: number, month: number): (string | null)[][] {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7; // Montag = 0
  const cells: (string | null)[] = [...Array(lead).fill(null)];
  for (let d = 1; d <= days; d++) cells.push(`${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  while (cells.length % 7) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

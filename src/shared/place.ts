// Welche Geräte und Workouts passen an welchem Ort? Rein, getestet.
// Zuhause ist alles da (außer Studio). Unterwegs nur, was ich dabei habe. Im Studio die Studio-Geräte plus Mitgebrachtes.
import type { DayLocation, Equipment, Workout } from './types.ts';

/** Kategorien, die man mitnehmen kann, auch wenn das Gerät zuhause steht. */
const PORTABLE_CATEGORIES = new Set(['kettlebell', 'bands', 'rings', 'shoes', 'road', 'gravel', 'mtb']);

/** Automatische Einschätzung: unterwegs-Geräte und typische Mitnehm-Kategorien. */
export const autoPortable = (e: Pick<Equipment, 'category' | 'location'>) =>
  e.location !== 'gym' && (e.location === 'away' || PORTABLE_CATEGORIES.has(e.category));

/** Mitnehmbar: eigene Einstellung, sonst automatisch. Studio-Geräte nie. */
export const isPortable = (e: Pick<Equipment, 'category' | 'location'> & { portable?: boolean | null }) =>
  e.location !== 'gym' && (e.portable ?? autoPortable(e));

/** Aktive Geräte, die am Ort verfügbar sind. `carry` = was ich dabei habe (nur unterwegs/Studio relevant). */
export function usableEquipment(eq: Equipment[], location: DayLocation, carry: number[]): Set<number> {
  const carried = new Set(carry);
  return new Set(eq.filter((e) => {
    if (!e.active) return false;
    if (location === 'home') return e.location !== 'gym';
    if (location === 'studio') return e.location === 'gym' || (carried.has(e.id) && isPortable(e));
    return carried.has(e.id) && isPortable(e);
  }).map((e) => e.id));
}

/** Passt das Workout an den Ort (ohne Wetter)? Studio-Workouts nur im Studio, sonst entscheiden die Geräte. */
export function workoutFits(w: Pick<Workout, 'location' | 'items' | 'equipment_ids'>, location: DayLocation, usable: Set<number>): boolean {
  if (w.items.length === 0) return false;
  if (w.location === 'gym' && location !== 'studio') return false;
  return w.equipment_ids.every((id) => usable.has(id));
}

/** Draußen-Einheit (braucht Wetter und Tageslicht). */
export const isOutdoor = (w: Pick<Workout, 'location'>) => w.location === 'away';

/** Stabiler Schlüssel der Dabei-Auswahl für den Tagescache. */
export const carryKey = (location: DayLocation, carry: number[]) =>
  location === 'home' ? '' : [...new Set(carry)].sort((a, b) => a - b).join(',');

// Manuell erfasste Einheiten (Ski, Klettern, Wandern …), die nicht auf der Uhr laufen. Rein, getestet.

export const MANUAL_KINDS = ['ski', 'climb', 'hike', 'other'] as const;
export type ManualKind = (typeof MANUAL_KINDS)[number];

export const MANUAL_LABEL: Record<ManualKind, string> = { ski: 'Skifahren', climb: 'Klettern', hike: 'Wandern', other: 'Sonstiges' };

/** Kategorie für Farbe im Kalender (wie bei Coach-Trainings). */
export const MANUAL_CAT: Record<ManualKind, string> = { ski: 'cardio', climb: 'bodyweight', hike: 'cardio', other: 'mobility' };

export interface ManualInput {
  /** Wiener Tag, YYYY-MM-DD. */
  date: string;
  kind: ManualKind;
  minutes: number;
  /** Anstrengung 1–10 (RPE), null = unbekannt. */
  rpe: number | null;
  note: string | null;
}

/** Prüft Eingaben. Bei Teil-Updates (partial) dürfen Felder fehlen. Liefert Fehlertexte, leer = gültig. */
export function validateManual(i: Partial<ManualInput>, partial = false): string[] {
  const errors: string[] = [];
  if (i.date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(i.date)) errors.push('date: Format YYYY-MM-DD');
  if (i.kind !== undefined && !(MANUAL_KINDS as readonly string[]).includes(i.kind)) errors.push(`kind: ${MANUAL_KINDS.join(', ')}`);
  if (i.minutes !== undefined && (!Number.isInteger(i.minutes) || i.minutes < 1 || i.minutes > 1440)) errors.push('minutes: ganze Zahl 1–1440');
  if (i.rpe !== undefined && i.rpe !== null && (!Number.isInteger(i.rpe) || i.rpe < 1 || i.rpe > 10)) errors.push('rpe: ganze Zahl 1–10 oder leer');
  if (i.note !== undefined && i.note !== null && String(i.note).length > 300) errors.push('note: höchstens 300 Zeichen');
  if (!partial) {
    if (i.date === undefined) errors.push('date fehlt');
    if (i.kind === undefined) errors.push('kind fehlt');
    if (i.minutes === undefined) errors.push('minutes fehlt');
  }
  return errors;
}


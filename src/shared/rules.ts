// Tagesregeln als reine Funktionen. Alle Schwellen stehen hier, nicht in Komponenten.
// Das sind Startwerte zum Nachjustieren, keine Garmin-Vorgaben.
import type { Intensity, LoadFocus } from './types.ts';

export type Level = 'pause' | Intensity;
const ORDER: Level[] = ['pause', 'easy', 'moderate', 'hard'];

export const RULES = {
  readinessHard: 70,
  readinessModerate: 50,
  /** Unter diesem Wert darf die Empfehlung „Pause“ sein. */
  readinessPause: 30,
  sleepMin: 60,
  hardGapH: 24,
  recoveryMaxH: 24,
  garminStaleH: 24,
  /** RPE ab dem eine Einheit als „hart“ gilt. */
  hardRpe: 8,
  /** Ø-Puls der ganzen Einheit (Garmin-Aktivität), ab dem sie als „hart“ gilt. 150 ≈ 89 % der Laktatschwelle (168 bpm, Garmin 25.11.2026).
   *  Gilt zusätzlich zu RPE ≥ hardRpe. null = aus. */
  hardHrAvg: 150 as number | null,
} as const;

export interface DayInputs {
  /** Garmin-Werte, null wenn nicht vorhanden. */
  readiness: number | null;
  sleepScore: number | null;
  recoveryTimeH: number | null;
  /** Alter der Garmin-Daten in Stunden, null = nie geladen. */
  garminAgeH: number | null;
  /** Stunden seit der letzten harten Einheit, null = keine. */
  lastHardHoursAgo: number | null;
  /** Belastungsfokus aus Garmin, null = nicht vorhanden. */
  loadBalance?: LoadFocus[] | null;
}

export interface DayLimit {
  maxLevel: Level;
  /** Begründungen in Klartext, z. B. „Readiness 42“. */
  reasons: string[];
  /** Kennzeichnungen: no-garmin | stale | no-readiness. */
  flags: string[];
  /** Hoch-Aerob zu gering: eine Ausdauer-Einheit mit hoher aerober Belastung hervorheben. */
  focusHighAerobic: boolean;
  /** Eingaben, die tatsächlich gewirkt haben (für inputs_json). */
  used: Partial<DayInputs>;
}

const capTo = (current: Level, cap: Level): Level =>
  ORDER.indexOf(cap) < ORDER.indexOf(current) ? cap : current;

export function dailyLimit(input: DayInputs, rules = RULES): DayLimit {
  let max: Level = 'hard';
  const reasons: string[] = [];
  const flags: string[] = [];
  const used: Partial<DayInputs> = {};

  const hasGarmin = input.garminAgeH !== null;
  const stale = hasGarmin && input.garminAgeH! > rules.garminStaleH;
  if (!hasGarmin) flags.push('no-garmin');
  if (stale) flags.push('stale');
  // Veraltete oder fehlende Garmin-Werte: Readiness/Schlaf/Erholung werden nicht verwendet.
  const fresh = hasGarmin && !stale;

  if (fresh && input.readiness !== null) {
    used.readiness = input.readiness;
    const r = input.readiness;
    if (r < rules.readinessPause) max = capTo(max, 'pause');
    else if (r < rules.readinessModerate) max = capTo(max, 'easy');
    else if (r < rules.readinessHard) max = capTo(max, 'moderate');
    if (r < rules.readinessHard) reasons.push(`Readiness ${r}`);
  } else if (fresh) {
    flags.push('no-readiness');
  }

  if (fresh && input.sleepScore !== null) {
    used.sleepScore = input.sleepScore;
    if (input.sleepScore < rules.sleepMin) {
      max = capTo(max, 'moderate');
      reasons.push(`Schlaf ${input.sleepScore}`);
    }
  }

  if (input.lastHardHoursAgo !== null && input.lastHardHoursAgo < rules.hardGapH) {
    used.lastHardHoursAgo = input.lastHardHoursAgo;
    max = capTo(max, 'moderate');
    reasons.push(`letzte harte Einheit vor ${Math.round(input.lastHardHoursAgo)} h`);
  }

  if (fresh && input.recoveryTimeH !== null && input.recoveryTimeH > rules.recoveryMaxH) {
    used.recoveryTimeH = input.recoveryTimeH;
    max = capTo(max, 'easy');
    reasons.push(`Erholungszeit ${input.recoveryTimeH} h`);
  }

  // Belastungsfokus: nur mit frischen Garmin-Werten. Anaerob über dem Ziel → nicht hart.
  let focusHighAerobic = false;
  const lb = input.loadBalance ?? null;
  if (fresh && lb) {
    used.loadBalance = lb;
    const hi = lb.find((l) => l.key === 'aerobicHigh');
    if (hi && hi.status === 'below') {
      focusHighAerobic = true;
      reasons.push('Hoch Aerob zu gering');
    }
    const an = lb.find((l) => l.key === 'anaerobic');
    if (an && an.status === 'above') {
      max = capTo(max, 'moderate');
      reasons.push('Anaerob über Ziel');
    }
  }

  return { maxLevel: max, reasons, flags, focusHighAerobic, used };
}

export const LEVEL_LABEL: Record<Level, string> = {
  pause: 'Pause',
  easy: 'locker',
  moderate: 'moderat',
  hard: 'hart',
};

/** Ist eine Einheit mit dem Level erlaubt? */
export function allowed(level: Intensity, max: Level): boolean {
  return ORDER.indexOf(level) <= ORDER.indexOf(max);
}

/** Eine abgeschlossene Einheit gilt als hart, wenn RPE oder Ø-Puls darüber liegen. */
export function isHardSession(s: { rpe: number | null; avgHr?: number | null }, rules = RULES): boolean {
  if (s.rpe !== null && s.rpe >= rules.hardRpe) return true;
  if (rules.hardHrAvg !== null && s.avgHr != null && s.avgHr >= rules.hardHrAvg) return true;
  return false;
}

/** Ein Satz Begründung mit Zahlen, z. B. „Readiness 78, Schlaf 84: heute hart“. */
export function reasonSentence(limit: DayLimit): string {
  const parts: string[] = [];
  if (limit.used.readiness !== undefined) parts.push(`Readiness ${limit.used.readiness}`);
  if (limit.used.sleepScore !== undefined) parts.push(`Schlaf ${limit.used.sleepScore}`);
  if (limit.used.lastHardHoursAgo !== undefined) parts.push(`harte Einheit vor ${Math.round(limit.used.lastHardHoursAgo!)} h`);
  if (limit.used.recoveryTimeH !== undefined) parts.push(`Erholung ${limit.used.recoveryTimeH} h`);
  if (limit.focusHighAerobic) parts.push('Hoch Aerob zu gering');
  const an = limit.used.loadBalance?.find((l) => l.key === 'anaerobic');
  if (an && an.status === 'above') parts.push('Anaerob über Ziel');
  const verdict = `heute ${LEVEL_LABEL[limit.maxLevel]}`;
  if (limit.flags.includes('no-garmin')) {
    return `Ohne Garmin-Daten: nur eigener Verlauf, ${verdict}`;
  }
  if (limit.flags.includes('stale')) {
    return `Garmin-Daten älter als 24 h: ohne Readiness, ${verdict}`;
  }
  if (parts.length === 0) return `Readiness und Schlaf im Normalbereich: ${verdict}`;
  return `${parts.join(', ')}: ${verdict}`;
}

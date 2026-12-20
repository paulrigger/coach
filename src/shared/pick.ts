// Auswahl der 3–4 Karten für den Heute-Screen. Rein, deterministisch bei gegebenem rng.
import { allowed, type Level } from './rules.ts';
import type { Category, Intensity } from './types.ts';

export interface Candidate {
  id: number;
  category: Category;
  intensity: Intensity;
  /** Letzte Durchführung in ms, null = nie. */
  lastDoneMs: number | null;
}

export interface Card extends Candidate {
  highlighted: boolean;
  tooHard: boolean;
}

/** Ist das ein lockerer Gegenpol (Cardio locker oder Mobility)? */
export const isEasyOption = (c: Candidate) =>
  c.intensity === 'easy' && (c.category === 'cardio' || c.category === 'rowing' || c.category === 'mobility');

export function pickCards(
  candidates: Candidate[],
  maxLevel: Level,
  opts: { excludeId?: number | null; rng?: () => number; count?: number; focusHighAerobic?: boolean } = {},
): { cards: Card[]; highlightId: number | null } {
  const count = opts.count ?? 4;
  const rng = opts.rng ?? Math.random;
  const pool = candidates.filter((c) => c.id !== opts.excludeId);

  // Passend zum Tageslevel zuerst (sonst z. B. ein Rudern „hart“ an einem Ruhetag vor der Auswahl).
  // Innerhalb: länger nicht dran = zuerst; nie gemacht = ganz vorne. Gleichstand würfeln.
  const fitRank = (c: Candidate) => (maxLevel !== 'pause' && allowed(c.intensity, maxLevel) ? 0 : 1);
  const ranked = pool
    .map((c) => ({ c, f: fitRank(c), k: c.lastDoneMs ?? -Infinity, r: rng() }))
    .sort((a, b) => a.f - b.f || (a.k === b.k ? a.r - b.r : a.k - b.k))
    .map((x) => x.c);

  // Eine Karte je Kategorie, danach auffüllen.
  let picked: Candidate[] = [];
  const seenCat = new Set<Category>();
  for (const c of ranked) {
    if (picked.length >= count) break;
    if (!seenCat.has(c.category)) {
      picked.push(c);
      seenCat.add(c.category);
    }
  }
  for (const c of ranked) {
    if (picked.length >= count) break;
    if (!picked.includes(c)) picked.push(c);
  }

  // Mindestens eine lockere Option.
  if (!picked.some(isEasyOption)) {
    const easy = ranked.find((c) => isEasyOption(c) && !picked.includes(c));
    if (easy && picked.length > 0) picked[picked.length - 1] = easy;
  }

  // Hoch Aerob zu gering: eine passende Ausdauer-Einheit mit hoher aerober Belastung nach vorn (Empfehlung).
  if (opts.focusHighAerobic && maxLevel !== 'pause') {
    const want = (c: Candidate) => (c.category === 'cardio' || c.category === 'rowing') && c.intensity !== 'easy' && allowed(c.intensity, maxLevel);
    let w = picked.find(want);
    if (!w) {
      const extra = ranked.find((c) => want(c) && !picked.includes(c));
      if (extra && picked.length > 0) {
        // die letzte Karte weichen, außer sie ist die einzige lockere Option
        const idx = [...picked.keys()].reverse().find((i) => !isEasyOption(picked[i]) || picked.filter(isEasyOption).length > 1);
        if (idx !== undefined) { picked[idx] = extra; w = extra; }
      }
    }
    if (w) picked = [w, ...picked.filter((c) => c !== w)];
  }

  // Empfehlung: erste passende Karte. Bei Pause keine Hervorhebung einer harten Einheit.
  const fit = picked.find((c) => maxLevel !== 'pause' && allowed(c.intensity, maxLevel));
  const highlightId = fit ? fit.id : null;

  const cards: Card[] = picked.map((c) => ({
    ...c,
    highlighted: c.id === highlightId,
    tooHard: !allowed(c.intensity, maxLevel),
  }));
  return { cards, highlightId };
}

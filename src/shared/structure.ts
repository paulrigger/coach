// Einheitliche Ablauf-Texte. Rein, getestet. Begriffe überall gleich:
// - Runde: alle Übungen einmal nacheinander (Flow, Zirkel). Pause nach jeder Runde (nicht nach der letzten).
// - Satz:  dieselbe Übung mehrmals (Kraft, Intervalle, geführt). Pause zwischen den Sätzen (Kraft: nach jedem Satz).
// Jede Zeile nennt Sätze, Vorgabe und Pause ausdrücklich – auch „ohne Pause“.
import type { Workout, WorkoutItem } from './types.ts';
import { fmtDuration } from './format.ts';

type W = Pick<Workout, 'format' | 'rounds' | 'rest_between_rounds_s' | 'items' | 'runs_on'>;
type I = Pick<WorkoutItem, 'sets' | 'reps' | 'duration_s' | 'distance_m' | 'rest_s' | 'target_zone' | 'note'>;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Vorgabe einer Wiederholung: „8 Wdh.“, „40 s“, „2 min 30 s“, „500 m“. Leer, wenn nichts vorgegeben. */
export function targetOf(it: Pick<I, 'reps' | 'duration_s' | 'distance_m'>): string {
  if (it.distance_m) return `${it.distance_m} m`;
  if (it.duration_s) return fmtDuration(it.duration_s);
  if (it.reps) return `${it.reps} Wdh.`;
  return '';
}

/** Kopfzeile „Ablauf“: wie das Workout aufgebaut ist. */
export function structureLine(w: W): string {
  if (w.runs_on === 'garmin') return 'Pace und Dauer gibt die Uhr vor';
  if (w.runs_on === 'free') return 'Ausfahrt ohne Vorgaben';
  if (w.format === 'flow' || w.format === 'circuit') {
    const r = w.rounds ?? 1;
    const what = w.format === 'flow' ? 'Übungen' : 'Stationen';
    const pause = r === 1 ? '' : w.rest_between_rounds_s ? `Pause ${fmtDuration(w.rest_between_rounds_s)} nach jeder Runde` : 'ohne Pause zwischen den Runden';
    return [plural(r, 'Runde', 'Runden'), `${what} direkt hintereinander`, pause].filter(Boolean).join(' · ');
  }
  if (w.format === 'strength') return 'Übung für Übung: alle Sätze einer Übung, dann die nächste';
  const multi = w.items.some((it) => (it.sets ?? 1) > 1);
  if (multi && w.items.length === 1) return 'Intervalle: Satz, Pause, nächster Satz';
  return multi ? 'Schritt für Schritt: alle Sätze einer Übung, dann die nächste' : 'Schritt für Schritt';
}

/** Zeile je Übung im Ablauf: Sätze × Vorgabe · Pause · Zone · Hinweis. */
export function itemLine(w: Pick<W, 'format' | 'runs_on'>, it: I): string {
  if (w.runs_on === 'garmin' || w.runs_on === 'free') return it.note ?? '';
  const target = targetOf(it);
  const sets = it.sets ?? 1;
  const parts: string[] = [];
  if (sets > 1) parts.push(`${sets} Sätze × ${target || 'nach Vorgabe'}`);
  else if (target) parts.push(target);
  if (sets > 1) {
    if (it.rest_s) parts.push(w.format === 'strength' ? `Pause ${fmtDuration(it.rest_s)} nach jedem Satz` : `Pause ${fmtDuration(it.rest_s)} zwischen den Sätzen`);
    else parts.push('ohne Pause');
  } else if (it.rest_s) {
    parts.push(`danach Pause ${fmtDuration(it.rest_s)}`);
  } else if (w.format === 'strength') {
    parts.push('1 Satz');
  }
  if (it.target_zone) parts.push(`Zone ${it.target_zone.replace(/^Z/, '')}`);
  if (it.note) parts.push(it.note);
  return parts.join(' · ');
}

/** Pausenzeile am Ende der Übungsliste bei Runden (Flow/Zirkel), sonst null. */
export function roundPauseLine(w: Pick<W, 'format' | 'rounds' | 'rest_between_rounds_s'>): string | null {
  if (w.format !== 'flow' && w.format !== 'circuit') return null;
  const r = w.rounds ?? 1;
  if (r <= 1) return null;
  return w.rest_between_rounds_s
    ? `Pause ${fmtDuration(w.rest_between_rounds_s)} · dann nächste Runde`
    : `Ohne Pause in die nächste Runde`;
}

/** Kurzform für die Kachel: „5 RUNDEN“, „6 SÄTZE“, „3 ÜBUNGEN × 3 SÄTZE“. Leer, wenn nichts Sinnvolles. */
export function structureShort(w: W): string {
  if (w.runs_on === 'garmin' || w.runs_on === 'free' || w.items.length === 0) return '';
  if (w.format === 'flow' || w.format === 'circuit') return plural(w.rounds ?? 1, 'Runde', 'Runden');
  const sets = [...new Set(w.items.map((it) => it.sets ?? 1))];
  if (w.items.length === 1) return sets[0] > 1 ? `${sets[0]} Sätze` : '';
  const ex = w.format === 'guided' ? plural(w.items.length, 'Schritt', 'Schritte') : plural(w.items.length, 'Übung', 'Übungen');
  return sets.length === 1 && sets[0] > 1 ? `${ex} × ${sets[0]} Sätze` : ex;
}

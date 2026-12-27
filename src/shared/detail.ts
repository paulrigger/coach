// Detailansicht einer abgeschlossenen Einheit: Runden, Stationen, Summen (rein, getestet).

/** Eintrag aus session_entries, so wie er gespeichert ist. */
export interface DetailEntry {
  item_position: number | null;
  round_or_set: number | null;
  kind: string;
  reps: number | null;
  weight_kg: number | null;
  duration_s: number | null;
  completed_at: string;
}

export interface DetailStation {
  name: string;
  /** Ziel aus dem Workout (z. B. „500 m“, „20“, „1 min“), leer wenn keins. */
  target: string | null;
  reps: number | null;
  weightKg: number | null;
  durationS: number | null;
  completedAt: string;
}

export interface DetailRound {
  round: number;
  /** Pause davor (Sekunden), falls eine gemessen wurde. */
  pauseBeforeS: number | null;
  stations: DetailStation[];
  /** Summe der Stationsdauern in dieser Runde (ohne Pause). */
  workS: number;
  reps: number;
}

export interface GarminInfo {
  name: string | null;
  type: string | null;
  start: string;
  durationS: number | null;
  avgHr: number | null;
  maxHr: number | null;
  calories: number | null;
  steps: number | null;
  distanceM: number | null;
}

export interface SessionDetail {
  uuid: string;
  name: string;
  category: string;
  format: string;
  started_at: string;
  finished_at: string | null;
  rpe: number | null;
  stars: number | null;
  note: string | null;
  totals: {
    /** Gesamtzeit Start bis Ende (Sekunden). */
    wallS: number | null;
    /** Summe aller Stationen (Sekunden). */
    workS: number;
    /** Summe aller gemessenen Pausen (Sekunden). */
    restS: number;
    reps: number;
    stations: number;
  };
  rounds: DetailRound[];
  garmin: GarminInfo | null;
}

/** Einträge zu Runden gruppieren. Eine Pause (kind 'rest') gehört zur Runde, die danach kommt. */
export function groupRounds(entries: DetailEntry[], label: (position: number | null) => { name: string; target: string | null }): DetailRound[] {
  const byRound = new Map<number, DetailRound>();
  const get = (r: number) => {
    let x = byRound.get(r);
    if (!x) { x = { round: r, pauseBeforeS: null, stations: [], workS: 0, reps: 0 }; byRound.set(r, x); }
    return x;
  };
  for (const e of entries) {
    const r = e.round_or_set ?? 1;
    if (e.kind === 'rest') {
      get(r).pauseBeforeS = e.duration_s !== null ? Math.round(e.duration_s) : null;
      continue;
    }
    const round = get(r);
    const l = label(e.item_position);
    round.stations.push({
      name: l.name, target: l.target, reps: e.reps, weightKg: e.weight_kg,
      durationS: e.duration_s !== null ? Math.round(e.duration_s) : null, completedAt: e.completed_at,
    });
    round.workS += e.duration_s ?? 0;
    round.reps += e.reps ?? 0;
  }
  return [...byRound.values()].sort((a, b) => a.round - b.round).map((r) => ({ ...r, workS: Math.round(r.workS) }));
}

/** Summen über alle Runden. */
export function totalsOf(rounds: DetailRound[], startedAt: string, finishedAt: string | null) {
  const workS = rounds.reduce((a, r) => a + r.workS, 0);
  const restS = rounds.reduce((a, r) => a + (r.pauseBeforeS ?? 0), 0);
  return {
    wallS: finishedAt ? Math.round((Date.parse(finishedAt) - Date.parse(startedAt)) / 1000) : null,
    workS: Math.round(workS),
    restS: Math.round(restS),
    reps: rounds.reduce((a, r) => a + r.reps, 0),
    stations: rounds.reduce((a, r) => a + r.stations.length, 0),
  };
}

import { useEffect, useState } from 'react';
import { api } from '../lib/api.ts';
import { sessions as store } from '../lib/idb.ts';
import type { SessionRecord } from '../lib/sessions.ts';
import { clock, fmtDateTime } from '../lib/util.ts';
import { isHardSession } from '../../../src/shared/rules.ts';

interface Row {
  uuid: string; name: string; started_at: string; finished_at: string | null; rpe: number | null; rating: 'up' | 'down' | null; synced: boolean; entries: number;
  avgHr?: number | null;
  /** Aktivität nur auf der Uhr (nicht über Coach): Typ-Bezeichnung und Garmin-Name. */
  garmin?: { label: string; name: string | null; hard: boolean };
}

/** Verlauf: lokale Einheiten (auch ohne Netz) plus Server-Liste. */
export function History({ refreshKey }: { refreshKey: number }) {
  const [rows, setRows] = useState<Row[]>([]);
  useEffect(() => {
    let alive = true;
    (async () => {
      const local = (await store.all()).map((r: SessionRecord) => ({
        uuid: r.uuid, name: r.workout_snapshot.name, started_at: r.started_at, finished_at: r.finished_at,
        rpe: r.rpe, rating: r.rating, synced: r.synced, entries: r.entries.length,
      }));
      const byId = new Map<string, Row>(local.map((r) => [r.uuid, r]));
      try {
        for (const s of await api.listServerSessions()) {
          const known = byId.get(s.uuid);
          if (!known) {
            byId.set(s.uuid, { uuid: s.uuid, name: s.workout_snapshot.name, started_at: s.started_at, finished_at: s.finished_at, rpe: s.rpe, rating: s.rating, synced: true, entries: 0, avgHr: s.avg_hr ?? null });
          } else known.avgHr = s.avg_hr ?? null;
        }
        for (const a of await api.activities(60)) {
          byId.set(`g:${a.id}`, {
            uuid: `g:${a.id}`, name: a.label, started_at: a.started_at,
            finished_at: a.duration_s != null ? new Date(Date.parse(a.started_at) + a.duration_s * 1000).toISOString() : null,
            rpe: null, rating: null, synced: true, entries: 0, avgHr: a.avg_hr, garmin: { label: a.label, name: a.name, hard: a.hard },
          });
        }
      } catch { /* offline: nur lokale Einheiten */ }
      if (alive) setRows([...byId.values()].sort((a, b) => (a.started_at < b.started_at ? 1 : -1)));
    })();
    return () => { alive = false; };
  }, [refreshKey]);

  return (
    <div className="screen">
      <div className="section-head mono label">VERLAUF · {rows.length}</div>
      {rows.length === 0 && <p className="pad dim">Noch keine Einheit erfasst.</p>}
      {rows.map((r) => {
        const dur = r.finished_at ? (Date.parse(r.finished_at) - Date.parse(r.started_at)) / 1000 : null;
        return (
          <div key={r.uuid} className={`hrow ${r.garmin ? 'hrow-garmin' : ''}`}>
            <span className="mono small">{fmtDateTime(r.started_at)}{r.garmin && <span className="hrow-tag">GARMIN</span>}{(r.garmin ? r.garmin.hard : r.finished_at && isHardSession({ rpe: r.rpe, avgHr: r.avgHr ?? null })) && <span className="hrow-tag warn">HART</span>}</span>
            <span className="display hrow-title">{r.name}</span>
            {r.garmin?.name && r.garmin.name !== r.name && <span className="mono small dim">{r.garmin.name}</span>}
            <span className="mono small dim">
              {dur !== null ? clock(dur) : r.garmin ? '' : 'LÄUFT'}{r.avgHr ? ` · Ø ${Math.round(r.avgHr)} BPM` : ''}
              {r.rpe ? ` · RPE ${r.rpe}` : ''}{r.rating === 'up' ? ' · ▲' : r.rating === 'down' ? ' · ▼' : ''}
              {r.finished_at && !r.synced ? ' · NICHT SYNCHRON' : ''}
            </span>
          </div>
        );
      })}
    </div>
  );
}

import { useEffect, useState } from 'react';
import { api } from '../lib/api.ts';
import { sessions as store } from '../lib/idb.ts';
import type { SessionRecord } from '../lib/sessions.ts';
import { clock, fmtDateTime } from '../lib/util.ts';

interface Row { uuid: string; name: string; started_at: string; finished_at: string | null; rpe: number | null; rating: 'up' | 'down' | null; synced: boolean; entries: number }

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
          if (!byId.has(s.uuid)) {
            byId.set(s.uuid, { uuid: s.uuid, name: s.workout_snapshot.name, started_at: s.started_at, finished_at: s.finished_at, rpe: s.rpe, rating: s.rating, synced: true, entries: 0 });
          }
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
          <div key={r.uuid} className="hrow">
            <span className="mono small">{fmtDateTime(r.started_at)}</span>
            <span className="display hrow-title">{r.name}</span>
            <span className="mono small dim">
              {dur !== null ? clock(dur) : 'LÄUFT'}{r.rpe ? ` · RPE ${r.rpe}` : ''}{r.rating === 'up' ? ' · ▲' : r.rating === 'down' ? ' · ▼' : ''}
              {r.finished_at && !r.synced ? ' · NICHT SYNCHRON' : ''}
            </span>
          </div>
        );
      })}
    </div>
  );
}

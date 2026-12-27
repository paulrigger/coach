import { useEffect, useState } from 'react';
import { api } from '../lib/api.ts';
import { clock, fmtDateTime } from '../lib/util.ts';
import type { SessionDetail as Detail } from '../../../src/shared/detail.ts';

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Vienna' });

/** Eine abgeschlossene Einheit im Detail: Summen, Uhr, Runden mit Stationen. */
export function SessionDetail({ uuid, onBack }: { uuid: string; onBack: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setD(null); setErr(null);
    api.sessionDetail(uuid)
      .then((x) => { if (alive) setD(x); })
      .catch(() => { if (alive) setErr('Details nur mit Verbindung zum Server.'); });
    return () => { alive = false; };
  }, [uuid]);

  return (
    <div className="screen detail">
      <button className="link mono small" onClick={onBack}>← VERLAUF</button>
      {err && <p className="pad mono small warn">{err}</p>}
      {!d && !err && <p className="pad dim">Lade …</p>}
      {d && <>
        <h2 className="display detail-title">{d.name}</h2>
        <p className="mono small dim">
          {fmtDateTime(d.started_at)}{d.finished_at ? `–${hhmm(d.finished_at)}` : ' · LÄUFT'}
          {d.rpe ? ` · RPE ${d.rpe}` : ''}{d.stars ? ` · ${'★'.repeat(d.stars)}` : ''}
        </p>

        <div className="detail-kpis">
          <Kpi label="Gesamtzeit" value={d.totals.wallS !== null ? clock(d.totals.wallS) : '–'} />
          <Kpi label="Arbeit" value={d.totals.workS ? clock(d.totals.workS) : '–'} />
          <Kpi label="Pausen" value={d.totals.restS ? clock(d.totals.restS) : '–'} />
          <Kpi label="Wiederholungen" value={d.totals.reps ? String(d.totals.reps) : '–'} />
          <Kpi label="Stationen" value={String(d.totals.stations)} />
          <Kpi label="Runden" value={String(d.rounds.length)} />
          <Kpi label="Anstrengung (RPE)" value={d.rpe ? `${d.rpe} / 10` : '–'} />
          <Kpi label="Bewertung" value={d.stars ? `${'★'.repeat(d.stars)}` : '–'} />
        </div>

        {d.garmin && (
          <section className="detail-block">
            <h3 className="mono label">UHR · {d.garmin.name ?? d.garmin.type ?? 'Aktivität'}</h3>
            <div className="detail-kpis">
              <Kpi label="Dauer" value={d.garmin.durationS ? clock(d.garmin.durationS) : '–'} />
              <Kpi label="Ø Puls" value={d.garmin.avgHr ? `${Math.round(d.garmin.avgHr)}` : '–'} />
              <Kpi label="Max Puls" value={d.garmin.maxHr ? `${Math.round(d.garmin.maxHr)}` : '–'} />
              <Kpi label="Kalorien" value={d.garmin.calories ? `${d.garmin.calories}` : '–'} />
              <Kpi label="Schritte" value={d.garmin.steps ? `${d.garmin.steps}` : '–'} />
              {d.garmin.distanceM ? <Kpi label="Distanz" value={`${(d.garmin.distanceM / 1000).toFixed(2)} km`} /> : null}
            </div>
          </section>
        )}

        {d.note && <p className="detail-note small">„{d.note}“</p>}

        <section className="detail-block">
          <h3 className="mono label">SÄTZE</h3>
          {d.rounds.length === 0 && <p className="dim small">Keine Sätze gespeichert.</p>}
          {d.rounds.map((r) => (
            <div key={r.round} className="detail-round">
              <div className="mono small dim">
                RUNDE {r.round}{r.pauseBeforeS ? ` · PAUSE DAVOR ${clock(r.pauseBeforeS)}` : ''}
                {r.workS ? ` · ARBEIT ${clock(r.workS)}` : ''}{r.reps ? ` · ${r.reps} WDH` : ''}
              </div>
              {r.stations.map((s, i) => (
                <div key={i} className="detail-station">
                  <span className="display">{s.name}</span>
                  <span className="mono small">
                    {[s.reps ? `${s.reps} WDH` : null, s.weightKg ? `${s.weightKg} kg` : null, s.durationS ? clock(s.durationS) : null]
                      .filter(Boolean).join(' · ') || '–'}
                  </span>
                </div>
              ))}
            </div>
          ))}
        </section>
      </>}
    </div>
  );
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <div className="detail-kpi">
      <span className="mono small dim">{label}</span>
      <span className="display detail-value">{value}</span>
    </div>
  );
}

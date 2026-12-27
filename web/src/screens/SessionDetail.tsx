import { Fragment, useEffect, useState } from 'react';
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
          {d.rounds.length > 0 && <Sets rounds={d.rounds} />}
          {d.rounds.some((r) => r.stations.some((s) => / m$/.test(s.target ?? ''))) && (
            <p className="mono small dim">Gemessen werden Zeit und Wiederholungen. Gerudert wurden Meter nicht erfasst, das Ziel steht bei der Übung.</p>
          )}
        </section>
      </>}
    </div>
  );
}

/** Runden nebeneinander: Übungen in Zeilen, je Runde eine Spalte, unten Arbeit, Pause und Wiederholungen. */
function Sets({ rounds }: { rounds: Detail['rounds'] }) {
  const count = Math.max(...rounds.map((r) => r.stations.length));
  const rowsIdx = Array.from({ length: count }, (_, i) => i);
  const nameAt = (i: number) => rounds.map((r) => r.stations[i]).find(Boolean);
  const grid = { gridTemplateColumns: `minmax(0, 1.5fr) repeat(${rounds.length}, minmax(0, 1fr))` };
  return (
    <div className="sets-table" style={grid}>
      <span className="mono small dim">ÜBUNG</span>
      {rounds.map((r) => <span key={r.round} className="mono small dim sets-num">RUNDE {r.round}</span>)}
      {rowsIdx.map((i) => {
        const n = nameAt(i);
        return (
          <Fragment key={i}>
            <span className="sets-name">
              <span className="display">{n?.name ?? '–'}</span>
              {n?.target && <span className="mono small dim">Ziel {n.target}</span>}
            </span>
            {rounds.map((r) => {
              const s = r.stations[i];
              return (
                <span key={r.round} className="mono sets-num">
                  {s ? <>{s.durationS ? clock(s.durationS) : '–'}{s.reps ? <span className="dim small"> · {s.reps}</span> : null}</> : '–'}
                </span>
              );
            })}
          </Fragment>
        );
      })}
      <span className="mono small sets-sum">ARBEIT</span>
      {rounds.map((r) => <span key={r.round} className="mono sets-num sets-sum">{clock(r.workS)}</span>)}
      <span className="mono small sets-sum">PAUSE DAVOR</span>
      {rounds.map((r) => <span key={r.round} className="mono sets-num sets-sum">{r.pauseBeforeS ? clock(r.pauseBeforeS) : '–'}</span>)}
      <span className="mono small sets-sum">WDH</span>
      {rounds.map((r) => <span key={r.round} className="mono sets-num sets-sum">{r.reps || '–'}</span>)}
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

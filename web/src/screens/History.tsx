import { useEffect, useState } from 'react';
import { api } from '../lib/api.ts';
import { sessions as store } from '../lib/idb.ts';
import type { SessionRecord } from '../lib/sessions.ts';
import { clock, fmtDateTime } from '../lib/util.ts';
import { isHardSession } from '../../../src/shared/rules.ts';
import { activityCategory, viennaDay } from '../../../src/shared/activity.ts';
import { MANUAL_CAT, MANUAL_LABEL } from '../../../src/shared/manual.ts';
import { MonthCalendar } from './MonthCalendar.tsx';
import { SessionDetail } from './SessionDetail.tsx';

interface Row {
  uuid: string; name: string; started_at: string; finished_at: string | null; rpe: number | null; rating: 'up' | 'down' | null; stars?: number | null; synced: boolean; entries: number;
  avgHr?: number | null;
  /** Notiz zum Training und was der tägliche Notizen-Job daraus gemacht hat. */
  note?: string | null;
  noteResult?: string | null;
  /** Kategorie für Farbe im Kalender. */
  cat: string;
  /** Aktivität nur auf der Uhr (nicht über Coach): Typ-Bezeichnung und Garmin-Name. */
  garmin?: { label: string; name: string | null; hard: boolean };
  /** Manuell erfasst (App oder Coach-Chat): nur Datum, Dauer und Anstrengung; Korrektur über den Chat. */
  manual?: boolean;
}

/** Verlauf: lokale Einheiten (auch ohne Netz) plus Server-Liste. */
export function History({ refreshKey }: { refreshKey: number }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [day, setDay] = useState<string | null>(null);
  const today = viennaDay(new Date().toISOString());
  useEffect(() => {
    let alive = true;
    (async () => {
      const local = (await store.all()).map((r: SessionRecord) => ({
        uuid: r.uuid, name: r.workout_snapshot.name, started_at: r.started_at, finished_at: r.finished_at,
        rpe: r.rpe, rating: r.rating, stars: r.stars, synced: r.synced, entries: r.entries.length, cat: r.workout_snapshot.category, note: r.note as string | null,
      }));
      const byId = new Map<string, Row>(local.map((r) => [r.uuid, r]));
      try {
        for (const s of await api.listServerSessions()) {
          const known = byId.get(s.uuid);
          if (!known) {
            byId.set(s.uuid, { uuid: s.uuid, name: s.workout_snapshot.name, started_at: s.started_at, finished_at: s.finished_at, rpe: s.rpe, rating: s.rating, stars: s.stars, synced: true, entries: 0, avgHr: s.avg_hr ?? null, cat: s.workout_snapshot.category ?? 'cardio', note: s.note ?? null, noteResult: s.note_result ?? null });
          } else { known.avgHr = s.avg_hr ?? null; known.noteResult = s.note_result ?? null; known.note = known.note ?? s.note ?? null; }
        }
        for (const m of await api.manual(365)) {
          byId.set(`m:${m.id}`, {
            uuid: `m:${m.id}`, name: `${MANUAL_LABEL[m.kind]} · ${m.minutes} MIN${m.rpe !== null ? ` · RPE ${m.rpe}` : ''}`,
            started_at: `${m.date}T12:00:00Z`, finished_at: null, rpe: m.rpe, rating: null, synced: true, entries: 0, avgHr: null,
            note: m.note, cat: MANUAL_CAT[m.kind], manual: true,
          });
        }
        for (const a of await api.activities(365)) {
          byId.set(`g:${a.id}`, {
            uuid: `g:${a.id}`, name: a.label, started_at: a.started_at,
            finished_at: a.duration_s != null ? new Date(Date.parse(a.started_at) + a.duration_s * 1000).toISOString() : null,
            rpe: null, rating: null, synced: true, entries: 0, avgHr: a.avg_hr, garmin: { label: a.label, name: a.name, hard: a.hard }, cat: activityCategory(a.type),
          });
        }
      } catch { /* offline: nur lokale Einheiten */ }
      if (alive) setRows([...byId.values()].sort((a, b) => (a.started_at < b.started_at ? 1 : -1)));
    })();
    return () => { alive = false; };
  }, [refreshKey]);

  const [msg, setMsg] = useState<string | null>(null);
  /** Einheit löschen: Server (falls schon synchronisiert) und Gerät. Garmin-Aktivitäten bleiben (kommen beim Abgleich zurück). */
  async function remove(r: Row) {
    if (!window.confirm(`„${r.name}“ vom ${fmtDateTime(r.started_at)} löschen?\n\nDie Einheit mit allen Sätzen ist danach weg.`)) return;
    setMsg(null);
    try {
      if (r.synced) {
        try { await api.deleteSession(r.uuid); } catch (e) {
          // 404 = auf dem Server schon weg: trotzdem lokal aufräumen
          if (!(e instanceof Error && e.message === 'not found')) { setMsg('Löschen nur mit Verbindung möglich'); return; }
        }
      }
      await store.delete(r.uuid);
      setRows((rs) => rs.filter((x) => x.uuid !== r.uuid));
    } catch { setMsg('Löschen fehlgeschlagen'); }
  }

  const shown = day ? rows.filter((r) => viennaDay(r.started_at) === day) : rows;
  // Detail einer Einheit (nur Coach-Einheiten, die auf dem Server liegen; Uhr-Aktivitäten haben keine Sätze)
  const [open, setOpen] = useState<string | null>(null);
  if (open) return <SessionDetail uuid={open} onBack={() => setOpen(null)} />;
  return (
    <div className="screen">
      <MonthCalendar marks={rows.map((r) => ({ day: viennaDay(r.started_at), cat: r.cat }))} today={today} selected={day} onSelect={setDay} />
      <div className="section-head mono label hist-head">
        {day ? <><span>{day.split('-').reverse().join('.')} · {shown.length}</span>
          <button className="link mono small" onClick={() => setDay(null)}>ALLE ANZEIGEN ×</button></> : <span>VERLAUF · {rows.length}</span>}
      </div>
      {msg && <p className="pad mono small warn">{msg}</p>}
      {rows.length === 0 && <p className="pad dim">Noch keine Einheit erfasst.</p>}
      {shown.map((r) => {
        const dur = r.finished_at ? (Date.parse(r.finished_at) - Date.parse(r.started_at)) / 1000 : null;
        return (
          <div key={r.uuid} className={`hrow ${r.garmin ? 'hrow-garmin' : ''} ${!r.garmin && !r.manual && r.synced ? 'hrow-open' : ''}`}
            style={{ borderLeft: `4px solid var(--accent-${r.cat})` }}
            onClick={!r.garmin && !r.manual && r.synced ? () => setOpen(r.uuid) : undefined}
            role={!r.garmin && !r.manual && r.synced ? 'button' : undefined}>
            <span className="mono small">{r.manual ? `${r.started_at.slice(8, 10)}.${r.started_at.slice(5, 7)}.${r.started_at.slice(0, 4)}` : fmtDateTime(r.started_at)}{r.garmin && <span className="hrow-tag">GARMIN</span>}{r.manual && <span className="hrow-tag">MANUELL</span>}{(r.garmin ? r.garmin.hard : r.finished_at && isHardSession({ rpe: r.rpe, avgHr: r.avgHr ?? null })) && <span className="hrow-tag warn">HART</span>}</span>
            <span className="display hrow-title">{r.name}</span>
            {r.garmin?.name && r.garmin.name !== r.name && <span className="mono small dim">{r.garmin.name}</span>}
            <span className="mono small dim">
              {dur !== null ? clock(dur) : r.garmin ? '' : 'LÄUFT'}{r.avgHr ? ` · Ø ${Math.round(r.avgHr)} BPM` : ''}
              {r.rpe ? ` · RPE ${r.rpe}` : ''}{r.rating === 'up' ? ' · ▲' : r.rating === 'down' ? ' · ▼' : ''}{r.stars ? ` · ${'★'.repeat(r.stars)}` : ''}
              {r.finished_at && !r.synced ? ' · NICHT SYNCHRON' : ''}
            </span>
            {r.note && <span className="hrow-note small">„{r.note}“</span>}
            {r.noteResult && <span className="mono small hrow-result">↳ {r.noteResult}</span>}
            {!r.garmin && !r.manual && <button className="link mono small danger-link" onClick={(e) => { e.stopPropagation(); void remove(r); }}>LÖSCHEN</button>}
          </div>
        );
      })}
    </div>
  );
}

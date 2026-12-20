import { useEffect, useState } from 'react';
import type { Bootstrap, Workout } from '../../../src/shared/types.ts';
import { api, type Suggestion, type WeatherInfo } from '../lib/api.ts';
import { ageText, CAT_LABEL, FORMAT_LABEL, INTENSITY_BARS, INTENSITY_LABEL } from '../lib/util.ts';
import { wmoLabel } from '../../../src/shared/weather.ts';
import type { SessionRecord } from '../lib/sessions.ts';

interface Props {
  boot: Bootstrap & { cached: boolean };
  open: (w: Workout) => void;
  resume: SessionRecord | null;
  onResume: () => void;
  refreshKey: number;
}

/** Belastungsfokus aus Garmin: Ist-Last je Stufe gegen den Zielbereich (4 Wochen). */
function GarminPanel({ s, cachedNote }: { s: Suggestion; cachedNote: string }) {
  const word = { below: 'ZU GERING', within: 'IM ZIEL', above: 'ZU HOCH' } as const;
  const g = s.garmin;
  const items = g.load;
  const Metric = ({ label, value }: { label: string; value: string }) => (
    <span className="garmin-metric">
      <span className="mono label">{label}</span>
      <span className="display">{value}</span>
    </span>
  );
  return (
    <section className={`garmin-panel ${g.stale || !g.available ? 'stale' : ''}`}>
      <div className="garmin-head mono">
        <span>{ageText(g.ageH)}{g.stale ? ' · ÄLTER ALS 24 H' : ''}</span>
        {cachedNote && <span className="dim">{cachedNote}</span>}
      </div>
      <div className="garmin-metrics">
        <Metric label="READINESS" value={g.readiness === null ? '—' : String(Math.round(g.readiness))} />
        <Metric label="SCHLAF" value={g.sleepScore === null ? '—' : String(Math.round(g.sleepScore))} />
        <Metric label="ERHOLUNG" value={g.recoveryTimeH === null ? '—' : `${Math.round(g.recoveryTimeH)} h`} />
      </div>
      <p className="garmin-reason">{s.reason}.</p>
      {items && (
        <div className="load-focus">
          <span className="mono label">BELASTUNGSFOKUS · 4 WOCHEN</span>
          {items.map((l) => {
            const scale = Math.max(l.max, l.load) * 1.1 || 1;
            const at = (x: number) => `${Math.min(100, (x / scale) * 100)}%`;
            return (
              <div className="load-row" key={l.key}>
                <span className="load-name">{l.label}</span>
                <span className="mono load-val">{Math.round(l.load)}</span>
                <span className="load-bar" role="img" aria-label={`${l.label} ${Math.round(l.load)}, Ziel ${l.min} bis ${l.max}`}>
                  <span className="load-target" style={{ left: at(l.min), width: `calc(${at(l.max)} - ${at(l.min)})` }} />
                  <span className={`load-fill ${l.status}`} style={{ width: at(l.load) }} />
                </span>
                <span className={`mono small load-state ${l.status}`}>{word[l.status]}</span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

/** Wetter-Leiste im Stil der App: Temperatur groß, Tageslicht und ob Draußen passt. */
function WeatherPanel({ wx }: { wx: WeatherInfo }) {
  if (!wx.configured || !wx.data) return null;
  const d = wx.data;
  const wl = wmoLabel(d.code);
  const minLeft = Math.max(0, Math.round((d.sunsetMs - Date.now()) / 60_000));
  const light = minLeft >= 60 ? `NOCH ${Math.floor(minLeft / 60)} H ${minLeft % 60} MIN` : `NOCH ${minLeft} MIN`;
  const clock = (ms: number) => new Date(ms).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Vienna' });
  const ok = wx.outdoor.ok;
  return (
    <section className={`weather-panel ${ok ? 'ok' : ''}`} aria-label="Wetter">
      <div className="weather-main">
        <span className="display weather-temp">{Math.round(d.tempC)}°</span>
        <span className="mono weather-desc">{wl.label}<br />WIND {Math.round(d.windKmh)} KM/H · REGEN {d.precipProbPct} %</span>
      </div>
      <div className="weather-light mono">SONNENUNTERGANG {clock(d.sunsetMs)} · {light}</div>
      <div className="weather-verdict mono">{ok ? 'DRAUSSEN OK' : `DRAUSSEN NEIN · ${wx.outdoor.reasons.join(' · ').toUpperCase()}`}</div>
    </section>
  );
}

/** Vorschläge hängen nur noch an den aktiven Geräten, nicht am Ort. */
const SUGGEST_LOCATION = 'home' as const;

export function Today({ boot, open, resume, onResume, refreshKey }: Props) {
  const [s, setS] = useState<Suggestion | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [wx, setWx] = useState<WeatherInfo | null>(null);

  const load = async (reroll = false) => {
    setBusy(true);
    setErr(null);
    try {
      setS(await api.suggestions(SUGGEST_LOCATION, reroll));
    } catch (e) {
      setErr(e instanceof Error && e.message !== 'offline' ? e.message : 'Keine Verbindung und kein Vorschlag auf dem Gerät');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void load(false);
    api.weather().then(setWx).catch(() => setWx(null));
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [refreshKey]);

  const highlight = s?.cards.find((c) => c.highlighted);
  const others = s?.cards.filter((c) => !c.highlighted) ?? [];
  const cardWorkout = (c: { workout: Workout | null }) => c.workout;
  const equipmentName = (id: number) => boot.equipment.find((e) => e.id === id)?.name ?? '';

  return (
    <div className="screen today">
      {s && <GarminPanel s={s} cachedNote={boot.cached || s.cached ? 'OFFLINE · STAND VOM GERÄT' : ''} />}
      {wx && <WeatherPanel wx={wx} />}

      {resume && (
        <button className="resume" onClick={onResume}>
          <span className="mono label">TRAINING LÄUFT</span>
          <span className="display">{resume.workout_snapshot.name} fortsetzen →</span>
        </button>
      )}

      {err && <p className="pad mono small warn">{err}</p>}

      {s && s.cards.length === 0 && (
        <p className="pad">Heute passt nichts. Prüfe die Geräte unter Einstellungen, oder lege einen Entwurf unter Workouts „Neu“ aktiv.</p>
      )}

      {s && s.level === 'pause' && (
        <p className="pad mono small">{s.reason}. Heute keine harte Einheit.</p>
      )}

      {highlight && cardWorkout(highlight) && (
        <button className="hero" onClick={() => open(highlight.workout!)}>
          <span className="mono label hero-label">01 / EMPFEHLUNG</span>
          <span className="display hero-title">{highlight.workout!.name}</span>
          <span className="hero-foot mono">
            <span>{INTENSITY_BARS[highlight.workout!.intensity]} {INTENSITY_LABEL[highlight.workout!.intensity]}</span>
            <span>{CAT_LABEL[highlight.workout!.category]} · {highlight.workout!.est_minutes} MIN</span>
            <span className="go">STARTEN →</span>
          </span>
        </button>
      )}


      <div className="alts">
        {others.map((c, i) => {
          const w = cardWorkout(c);
          if (!w) return null;
          return (
            <button key={c.id} className="alt" onClick={() => open(w)}>
              <span className="mono dim">{String(i + 2).padStart(2, '0')}</span>
              <span className="alt-main">
                <span className="display alt-title">{w.name}</span>
                <span className="mono small dim">
                  {CAT_LABEL[w.category]} · {FORMAT_LABEL[w.format]} · {w.est_minutes} MIN · {INTENSITY_BARS[w.intensity]} {INTENSITY_LABEL[w.intensity]}
                </span>
                <span className="mono small dim">{w.equipment_ids.map(equipmentName).filter(Boolean).join(' · ') || 'EIGENGEWICHT'}</span>
              </span>
              {c.tooHard && <span className="tag mono">HEUTE EHER ZU HART</span>}
              <span className="mono arrow">→</span>
            </button>
          );
        })}
      </div>

      <button className="link mono reroll" onClick={() => load(true)} disabled={busy}>↻ ANDERE VORSCHLÄGE</button>
    </div>
  );
}

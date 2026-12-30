import { useEffect, useState } from 'react';
import type { Bootstrap, Workout } from '../../../src/shared/types.ts';
import { api, type DoneToday, type Suggestion, type WeatherInfo } from '../lib/api.ts';
import { SessionDetail } from './SessionDetail.tsx';
import { confirmCarry, loadPlace, setManual, type PlaceState } from '../lib/place.ts';
import { isPortable } from '../../../src/shared/place.ts';
import type { DayLocation } from '../../../src/shared/types.ts';
import { ageText, CAT_LABEL, FORMAT_LABEL, INTENSITY_BARS, INTENSITY_LABEL, RUNS_ON_LABEL } from '../lib/util.ts';
import { wmoLabel } from '../../../src/shared/weather.ts';
import { structureShort } from '../../../src/shared/structure.ts';
import { RainIcon, SunsetIcon, sunsetShort, WxIcon } from '../lib/wx.tsx';
import type { SessionRecord } from '../lib/sessions.ts';

interface Props {
  boot: Bootstrap & { cached: boolean };
  open: (w: Workout) => void;
  resume: SessionRecord | null;
  onResume: () => void;
  refreshKey: number;
  wx: WeatherInfo | null;
  onWxRefresh: () => Promise<void>;
}

/** Garmin kompakt: eine Zeile mit den drei Werten. Antippen klappt Begründung und Belastungsfokus auf. */
function GarminPanel({ s, cachedNote, onRefresh }: { s: Suggestion; cachedNote: string; onRefresh: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const refresh = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.garminRefresh();
      setMsg(r.status === 'ok' ? `Aktualisiert · ${r.activities} Aktivitäten, ${r.matched} zugeordnet`
        : r.status === 'off' ? 'Garmin ist aus' : 'Keine neuen Daten');
      onRefresh();
    } catch {
      setMsg('Aktualisieren nur mit Verbindung');
    } finally {
      setBusy(false);
    }
  };
  const word = { below: 'ZU GERING', within: 'IM ZIEL', above: 'ZU HOCH' } as const;
  const g = s.garmin;
  const items = g.load;
  const num = (v: number | null, unit = '') => (v === null ? '—' : `${Math.round(v)}${unit}`);
  const off = items?.find((l) => l.status !== 'within');
  return (
    <section className={`panel garmin-panel ${g.stale || !g.available ? 'stale' : ''} ${open ? 'open' : ''}`}>
      <div className="panel-head">
      <button className="panel-row mono" onClick={() => setOpen(!open)} aria-expanded={open}>
        {g.available ? (
          <span className="panel-vals">
            <span><span className="dim">READY</span> {num(g.readiness)}</span>
            <span><span className="dim">SCHLAF</span> {num(g.sleepScore)}</span>
            <span><span className="dim">ERH.</span> {num(g.recoveryTimeH, ' H')}</span>
            {off && <span className={`load-state ${off.status}`}>●</span>}
          </span>
        ) : <span className="panel-vals">KEINE GARMIN-DATEN</span>}
        <span className="panel-toggle">{open ? '−' : '+'}</span>
      </button>
      <button className="panel-refresh" onClick={refresh} disabled={busy} aria-label="Garmin aktualisieren" title="Garmin aktualisieren">{busy ? '…' : '↻'}</button>
      </div>
      {open && (
        <div className="panel-more">
          {(g.available || cachedNote) && (
            <div className="garmin-head mono small">
              <span>{g.available ? `${ageText(g.ageH)}${g.stale ? ' · ÄLTER ALS 24 H' : ''}` : ''}</span>
              {cachedNote && <span className="dim">{cachedNote}</span>}
            </div>
          )}
          {msg && <p className="mono small dim">{msg}</p>}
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
        </div>
      )}
    </section>
  );
}

/** Wetter kompakt: Symbol, Temperatur, Regen, Draußen-Urteil. Antippen zeigt den Rest des Tages stündlich. */
function WeatherPanel({ wx, onRefresh }: { wx: WeatherInfo; onRefresh: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!wx.data) return null;
  const d = wx.data;
  const wl = wmoLabel(d.code);
  const clock = (ms: number) => new Date(ms).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Vienna' });
  const hour = (ms: number) => new Intl.DateTimeFormat('de-AT', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Vienna' })
    .formatToParts(new Date(ms)).find((x) => x.type === 'hour')?.value ?? '';
  const ok = wx.outdoor.ok;
  const hours = d.hours ?? [];
  return (
    <section className={`panel weather-panel ${ok ? 'ok' : ''} ${open ? 'open' : ''}`}>
      <div className="panel-head">
      <button className="panel-row mono" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="panel-vals">
          <span className="wx-chip"><WxIcon kind={wl.icon} /> {Math.round(d.tempC)}°</span>
          <span className="wx-chip"><SunsetIcon /> {sunsetShort(d)}</span>
          <span className="wx-chip" aria-label={`Regen ${d.precipProbPct} Prozent`}><RainIcon /> {d.precipProbPct}%</span>
          <span className="weather-verdict">{ok ? 'DRAUSSEN OK' : 'DRAUSSEN NEIN'}</span>
        </span>
        <span className="panel-toggle">{open ? '−' : '+'}</span>
      </button>
      <button className="panel-refresh" disabled={busy} aria-label="Wetter aktualisieren" title="Wetter aktualisieren"
        onClick={async () => { setBusy(true); try { await onRefresh(); } finally { setBusy(false); } }}>{busy ? '…' : '↻'}</button>
      </div>
      {open && (
        <div className="panel-more">
          <div className="mono small">{wl.label} · WIND {Math.round(d.windKmh)} KM/H{!ok ? ` · ${wx.outdoor.reasons.join(' · ').toUpperCase()}` : ''}</div>
          <div className="mono small">{wx.place.name.toUpperCase()} · SONNE {clock(d.sunriseMs)}–{clock(d.sunsetMs)}</div>
          {hours.length > 0 && (
            <div className="wx-hours" role="table" aria-label="Wetter heute stündlich">
              {hours.map((h) => (
                <div className="wx-hour mono" role="row" key={h.t}>
                  <span className="wx-h">{hour(h.t)}</span>
                  <WxIcon kind={wmoLabel(h.code).icon} size={16} />
                  <span className="wx-t">{Math.round(h.tempC)}°</span>
                  <span className="wx-rain" aria-label={`Regen ${h.precipProbPct} Prozent`}>
                    <span className="wx-rain-bar" style={{ height: `${Math.max(2, h.precipProbPct * 0.28)}px` }} />
                  </span>
                  <span className="wx-p">{h.precipProbPct}%</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/** Bis wann es für Draußen hell genug ist: Sonnenuntergang minus Puffer (wie in der Draußen-Regel). */
function lightUntil(wx: WeatherInfo | null): string | null {
  if (!wx?.data) return null;
  const t = wx.data.sunsetMs - 30 * 60_000;
  return new Date(t).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Vienna' });
}

/** Meta-Zeile einer Kachel. Garmin-Lauf und Ausfahrt ohne Dauer und Intensität (die gibt Coach nicht vor). */
function metaText(w: Workout, wx: WeatherInfo | null, withCat = true): string {
  const light = w.location === 'away' ? lightUntil(wx) : null;
  const base = w.runs_on === 'garmin' ? `${withCat ? `${CAT_LABEL[w.category]} · ` : ''}PACE UND DAUER: GARMIN`
    : w.runs_on === 'free' ? 'AUSFAHRT'
    : `${CAT_LABEL[w.category]} · ${structureShort(w).toUpperCase() || FORMAT_LABEL[w.format]} · ${w.est_minutes} MIN · ${INTENSITY_BARS[w.intensity]} ${INTENSITY_LABEL[w.intensity]}`;
  return light ? `${base} · LICHT BIS ${light}` : base;
}

const PATS = ['Haken dran.', 'Sauber erledigt.', 'Stark gemacht.', 'Das zählt.', 'Erledigt. Gut so.', 'Wieder einer mehr.'];
const CAT_VAR: Record<string, string> = {
  kettlebell: 'var(--accent-kettlebell)', hyrox: 'var(--accent-hyrox)', cardio: 'var(--accent-cardio)', mobility: 'var(--accent-mobility)',
  strength: 'var(--accent-strength)', bodyweight: 'var(--accent-bodyweight)', rowing: 'var(--accent-rowing)',
};
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Vienna' });

/** Heute erledigt: Schulterklopfen im CD (Papierfläche, gezeichneter Haken), was gemacht wurde, und ob die Uhr mitlief. */
function DoneCard({ done, onOpen }: { done: DoneToday[]; onOpen?: (uuid: string) => void }) {
  const day = Math.floor(Date.now() / 86_400_000);
  const pat = PATS[(day + done.length) % PATS.length];
  const minutes = done.reduce((a, d) => a + d.minutes, 0);
  // Nur endgültig ohne Uhr zählt. „ausstehend“ = Uhr noch nicht synchronisiert, das ist kein Fehlen.
  const noWatch = done.filter((d) => d.watch === 'none');
  return (
    <section className="done-card" aria-label="Heute erledigt">
      <div className="done-top">
        <svg className="done-check" width="56" height="56" viewBox="0 0 56 56" aria-hidden="true">
          <rect x="1.5" y="1.5" width="53" height="53" fill="none" stroke="currentColor" strokeWidth="3" />
          <path className="done-tick" d="M14 29 L24 39 L43 18" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="square" />
        </svg>
        <span className="done-head">
          <span className="mono label">HEUTE ERLEDIGT{done.length > 1 ? ` · ${done.length} TRAININGS` : ''} · {minutes} MIN</span>
          <span className="display done-pat">{pat}</span>
        </span>
      </div>
      <ul className="done-list">
        {done.map((d) => (
          <li key={d.uuid} className={`done-row ${onOpen && d.workout_id ? 'done-open' : ''}`} style={{ borderLeftColor: CAT_VAR[d.category] ?? 'var(--text-on-paper)' }}
            onClick={onOpen && d.workout_id ? () => onOpen(d.uuid) : undefined} role={onOpen && d.workout_id ? 'button' : undefined}>
            <span className="display done-name">{d.name}</span>
            <span className="mono small">
              {[d.watch === 'manual' ? null : `${hhmm(d.started_at)}–${hhmm(d.finished_at)}`, `${d.minutes} MIN`, d.rpe !== null ? `RPE ${d.rpe}` : null,
                d.stars ? '★'.repeat(d.stars) : null, d.hard ? 'HART' : null].filter(Boolean).join(' · ')}
            </span>
            <span className={`mono small done-watch ${d.watch === 'linked' ? 'ok' : d.watch === 'none' ? 'no' : ''}`}>
              {d.watch === 'linked' ? `MIT UHR${d.avg_hr ? ` · Ø ${d.avg_hr} BPM` : ''}`
                : d.watch === 'manual' ? 'MANUELL · OHNE UHR'
                : d.watch === 'pending' ? 'UHR AUSSTEHEND · WIRD NACH SYNC ZUGEORDNET' : 'OHNE UHR AUFGEZEICHNET'}
            </span>
            {onOpen && d.workout_id ? <span className="mono small done-more">DETAILS →</span> : null}
          </li>
        ))}
      </ul>
      {noWatch.length > 0 && (
        <p className="done-note small">
          {noWatch.length === 1 ? 'Dieses Training fehlt' : 'Diese Trainings fehlen'} in der Garmin-Belastung (Belastungsfokus, Erholungszeit).
          Coach rechnet {noWatch.length === 1 ? 'es' : 'sie'} trotzdem ein: {noWatch.some((d) => d.hard) ? 'zählt als harte Einheit, ' : ''}
          {noWatch.length === 1 ? 'das Workout kommt' : 'die Workouts kommen'} nicht gleich wieder dran, und die nächsten Vorschläge sind kleiner.
        </p>
      )}
    </section>
  );
}

const LOC_LABEL: Record<DayLocation, string> = { home: 'ZUHAUSE', away: 'UNTERWEGS', studio: 'STUDIO' };

/** Ort umschalten. Unter dem Umschalter steht, woher der Ort kommt (Heimnetz erkannt oder von Hand). */
function LocationBar({ place, onPick }: { place: PlaceState; onPick: (l: DayLocation | 'auto') => void }) {
  const how = place.how === 'manual' ? 'HEUTE VON HAND GEWÄHLT' : place.how === 'offline' ? 'OFFLINE · LETZTER STAND'
    : place.location === 'home' ? 'HEIMNETZ ERKANNT' : 'NICHT IM HEIMNETZ';
  return (
    <>
      <div className="loc-switch" role="group" aria-label="Ort">
        {(['home', 'away', 'studio'] as const).map((l) => (
          <button key={l} className={place.location === l ? 'on' : ''} aria-pressed={place.location === l} onClick={() => onPick(l)}>{LOC_LABEL[l]}</button>
        ))}
      </div>
      <div className="loc-how mono small dim">
        <span>{how}</span>
        {place.how === 'manual' && <button className="link small" onClick={() => onPick('auto')}>AUTOMATISCH</button>}
      </div>
    </>
  );
}

/** Kleine Aufforderung unterwegs: Was habe ich dabei? Ohne Auswahl = nur Eigengewicht. */
function CarryPrompt({ boot, initial, confirmed, onDone, onEdit }: {
  boot: Props['boot']; initial: number[]; confirmed: boolean; onDone: (ids: number[]) => void; onEdit: () => void;
}) {
  const portable = boot.equipment.filter((e) => e.active && isPortable(e));
  const [sel, setSel] = useState<number[]>(initial.filter((id) => portable.some((e) => e.id === id)));
  if (confirmed) {
    const names = portable.filter((e) => initial.includes(e.id)).map((e) => e.name.toUpperCase());
    return (
      <div className="carry-line mono small">
        <span>DABEI: {names.length ? names.join(' · ') : 'NUR EIGENGEWICHT'}</span>
        <button className="link small" onClick={onEdit}>ÄNDERN</button>
      </div>
    );
  }
  const toggle = (id: number) => setSel((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]));
  return (
    <section className="carry-prompt" aria-label="Was hast du dabei?">
      <span className="mono label">UNTERWEGS · WAS HAST DU DABEI?</span>
      <div className="carry-chips">
        {portable.map((e) => (
          <button key={e.id} className={`chip ${sel.includes(e.id) ? 'on' : ''}`} aria-pressed={sel.includes(e.id)} onClick={() => toggle(e.id)}>
            {e.name}
          </button>
        ))}
      </div>
      <button className="btn btn-paper" onClick={() => onDone(sel)}>{sel.length ? 'VORSCHLÄGE ZEIGEN →' : 'NUR EIGENGEWICHT →'}</button>
    </section>
  );
}

export function Today({ boot, open, resume, onResume, refreshKey, wx, onWxRefresh }: Props) {
  const [s, setS] = useState<Suggestion | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [place, setPlace] = useState<PlaceState | null>(null);
  const [more, setMore] = useState(false);
  const [detail, setDetail] = useState<string | null>(null);

  // Unterwegs erst nach der Dabei-Auswahl Vorschläge holen.
  const needsCarry = (p: PlaceState) => p.location === 'away' && !p.carryConfirmed;
  const carryFor = (p: PlaceState) => (p.location === 'home' ? [] : p.carry);

  const load = async (reroll = false, p: PlaceState | null = place) => {
    if (!p || needsCarry(p)) { setS(null); return; }
    setBusy(true);
    setErr(null);
    try {
      setS(await api.suggestions(p.location, reroll, carryFor(p)));
    } catch (e) {
      setErr(e instanceof Error && e.message !== 'offline' ? e.message : 'Keine Verbindung und kein Vorschlag auf dem Gerät');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void loadPlace().then((p) => { setPlace(p); void load(false, p); });
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [refreshKey]);

  const pick = async (l: DayLocation | 'auto') => {
    await setManual(l);
    const p = await loadPlace();
    setPlace(p);
    void load(false, p);
  };
  const doneCarry = async (ids: number[]) => {
    await confirmCarry(ids);
    const p = { ...place!, carry: ids, carryConfirmed: true };
    setPlace(p);
    void load(false, p);
  };
  const editCarry = () => { setPlace({ ...place!, carryConfirmed: false }); setS(null); };

  const done = s?.done ?? [];
  const showCards = done.length === 0 || more;
  const highlight = s?.cards.find((c) => c.highlighted);
  const others = s?.cards.filter((c) => !c.highlighted) ?? [];
  const cardWorkout = (c: { workout: Workout | null }) => c.workout;
  const equipmentName = (id: number) => boot.equipment.find((e) => e.id === id)?.name ?? '';

  if (detail) return <SessionDetail uuid={detail} onBack={() => setDetail(null)} />;

  return (
    <div className="screen today">
      {place && <div className="place-block"><LocationBar place={place} onPick={pick} />
        {place.location === 'away' && (
          <CarryPrompt key={String(place.carryConfirmed)} boot={boot} initial={place.carry} confirmed={place.carryConfirmed} onDone={doneCarry} onEdit={editCarry} />
        )}</div>}
      {s && <GarminPanel s={s} cachedNote={boot.cached || s.cached ? 'OFFLINE · STAND VOM GERÄT' : ''} onRefresh={() => void load()} />}
      {wx && <WeatherPanel wx={wx} onRefresh={onWxRefresh} />}

      {resume && (
        <button className="resume" onClick={onResume}>
          <span className="mono label">TRAINING LÄUFT</span>
          <span className="display">{resume.workout_snapshot.name} fortsetzen →</span>
        </button>
      )}

      {err && <p className="pad mono small warn">{err}</p>}

      {done.length > 0 && <DoneCard done={done} onOpen={setDetail} />}
      {done.length > 0 && s && s.cards.length > 0 && (
        <button className="more-toggle" onClick={() => setMore(!more)} aria-expanded={more}>
          <span className="mono label">NOCH WAS KLEINES?</span>
          <span className="mono small dim">{s.level === 'easy' || s.level === 'pause' ? 'NUR NOCH LOCKER' : 'HÖCHSTENS MITTEL'} · {s.cards.length} VORSCHLÄGE</span>
          <span className="panel-toggle mono">{more ? '−' : '+'}</span>
        </button>
      )}

      {s && s.cards.length === 0 && done.length === 0 && (
        <p className="pad">{place?.location === 'away'
          ? 'Unterwegs passt nichts. Wähle mehr unter „Dabei“, oder aktiviere unter Workouts eine Einheit mit Eigengewicht.'
          : 'Heute passt nichts. Prüfe die Geräte unter Einstellungen, oder lege einen Entwurf unter Workouts „Neu“ aktiv.'}</p>
      )}

      {s && s.level === 'pause' && done.length === 0 && (
        <p className="pad mono small">{s.reason}. Heute keine harte Einheit.</p>
      )}

      {showCards && highlight && cardWorkout(highlight) && (
        <button className="hero" onClick={() => open(highlight.workout!)}>
          <span className="mono label hero-label">01 / {done.length ? 'NOCH DRIN' : 'EMPFEHLUNG'}</span>
          <span className="display hero-title">{highlight.workout!.name}</span>
          {highlight.workout!.runs_on && <span className="mono runs-on">{RUNS_ON_LABEL[highlight.workout!.runs_on]}</span>}
          <span className="hero-foot mono">
            {highlight.workout!.runs_on === 'garmin' || highlight.workout!.runs_on === 'free' ? (
              <span>{metaText(highlight.workout!, wx, false)}</span>
            ) : (<>
              <span>{INTENSITY_BARS[highlight.workout!.intensity]} {INTENSITY_LABEL[highlight.workout!.intensity]}</span>
              <span>{[CAT_LABEL[highlight.workout!.category], structureShort(highlight.workout!).toUpperCase(), `${highlight.workout!.est_minutes} MIN`].filter(Boolean).join(' · ')}</span>
            </>)}
            <span className="go">STARTEN →</span>
          </span>
        </button>
      )}


      {showCards && <div className="alts">
        {others.map((c, i) => {
          const w = cardWorkout(c);
          if (!w) return null;
          return (
            <button key={c.id} className="alt" onClick={() => open(w)}>
              <span className="mono dim">{String(i + 2).padStart(2, '0')}</span>
              <span className="alt-main">
                <span className="display alt-title">{w.name}</span>
                {w.runs_on && <span className="mono runs-on">{RUNS_ON_LABEL[w.runs_on]}</span>}
                <span className="mono small dim">
                  {metaText(w, wx)}
                </span>
                <span className="mono small dim">{w.equipment_ids.map(equipmentName).filter(Boolean).join(' · ') || 'EIGENGEWICHT'}</span>
              </span>
              {c.tooHard && <span className="tag mono">HEUTE EHER ZU HART</span>}
              <span className="mono arrow">→</span>
            </button>
          );
        })}
      </div>}

      {s && showCards && <button className="link mono reroll" onClick={() => load(true)} disabled={busy}>↻ ANDERE VORSCHLÄGE</button>}
    </div>
  );
}

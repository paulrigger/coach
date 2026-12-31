import { useEffect, useState } from 'react';
import { EQUIPMENT_CATEGORIES, type Bootstrap, type Equipment, type EquipmentCategory } from '../../../src/shared/types.ts';
import { api, type GeoResult, type MyWhooshStatus, type WeatherPlace } from '../lib/api.ts';
import { autoPortable, isPortable } from '../../../src/shared/place.ts';
import { audioPrefs, musicPref, type MusicMode, germanVoices, speak, speakWith, unlockAudio, voicePref } from '../lib/device.ts';
import { VoiceProbe } from './VoiceProbe.tsx';

/** Standort fürs Wetter: Ort suchen (Open-Meteo), antippen, gespeichert. Standard ist Lustenau. */
function WeatherPlaceSection({ offline, onSaved }: { offline: boolean; onSaved: () => void }) {
  const [place, setPlace] = useState<WeatherPlace | null>(null);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<GeoResult[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api.settings().then((r) => setPlace(r.weatherPlace)).catch(() => {}); }, []);

  const search = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setErr(null);
    try {
      const r = await api.geocode(q);
      setHits(r.results);
    } catch { setErr('Suche nur mit Verbindung'); }
  };
  const choose = async (g: GeoResult) => {
    setErr(null);
    try {
      const r = await api.setWeatherPlace({ name: g.name, lat: g.lat, lon: g.lon });
      setPlace(r.weatherPlace);
      setHits(null);
      setQ('');
      onSaved();
    } catch { setErr('Speichern nur mit Verbindung'); }
  };
  const srcText = place?.source === 'default' ? 'STANDARD' : place?.source === 'env' ? 'AUS .ENV' : 'GEWÄHLT';

  return (
    <section className="stack pad settings-block">
      <div className="mono label">WETTER-STANDORT</div>
      <div className="place-now">
        <span className="display">{place?.name ?? '…'}</span>
        {place && <span className="mono small dim">{srcText} · {place.lat.toFixed(2)}, {place.lon.toFixed(2)}</span>}
      </div>
      <form className="place-search" onSubmit={search}>
        <input placeholder="Ort suchen, z. B. Dornbirn" value={q} onChange={(e) => setQ(e.target.value)} disabled={offline} />
        <button className="btn btn-small btn-ghost" type="submit" disabled={offline || q.trim().length < 2}>SUCHEN</button>
      </form>
      {err && <p className="mono small warn">{err}</p>}
      {hits && hits.length === 0 && <p className="mono small dim">Kein Ort gefunden.</p>}
      {hits && hits.length > 0 && (
        <div className="place-hits">
          {hits.map((g) => (
            <button key={`${g.lat},${g.lon}`} className="place-hit" onClick={() => choose(g)}>
              <span className="display">{g.name}</span>
              <span className="mono small dim">{g.detail}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

/** MyWhoosh-Zugang für den Upload von Radeinheiten. Gespeichert auf dem Server; die .env bleibt als Ersatz. */
function MyWhooshSection({ offline }: { offline: boolean }) {
  const [st, setSt] = useState<MyWhooshStatus | null>(null);
  const [user, setUser] = useState('');
  const [pass, setPass] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.myWhoosh().then(setSt).catch(() => {}); }, []);

  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    setMsg(null);
    try { setMsg(await fn()); } catch (e) { setMsg(e instanceof Error ? e.message : 'Fehler'); } finally { setBusy(false); }
  };
  const save = () => run(async () => {
    setSt(await api.setMyWhoosh({ username: user, password: pass }));
    setUser('');
    setPass('');
    return 'Gespeichert.';
  });
  const test = () => run(async () => { await api.testMyWhoosh(); return 'Anmeldung funktioniert.'; });
  const remove = () => run(async () => {
    setSt(await api.setMyWhoosh({ username: '', password: '' }));
    return 'Entfernt. Gilt wieder die .env, falls dort etwas steht.';
  });
  const srcText = st?.source === 'setting' ? 'GESPEICHERT' : st?.source === 'env' ? 'AUS .ENV' : 'NICHT EINGETRAGEN';

  return (
    <section className="stack pad settings-block">
      <div className="mono label">MYWHOOSH</div>
      <div className="place-now">
        <span className="display">{st?.username ?? '—'}</span>
        <span className="mono small dim">{srcText}</span>
      </div>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <input placeholder="Benutzername / E-Mail" value={user} onChange={(e) => setUser(e.target.value)}
          autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} disabled={offline || busy} />
        <input type="password" placeholder="Passwort" value={pass} onChange={(e) => setPass(e.target.value)}
          autoComplete="current-password" disabled={offline || busy} />
        <button className="btn btn-small btn-ghost" type="submit" disabled={offline || busy || !user.trim() || !pass}>SPEICHERN</button>
      </form>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <button className="link mono" onClick={test} disabled={offline || busy || !st?.configured}>▶ ANMELDUNG PRÜFEN</button>
        {st?.source === 'setting' && <button className="link mono danger-link" onClick={remove} disabled={offline || busy}>ENTFERNEN</button>}
      </div>
      {msg && <p className="mono small dim">{msg}</p>}
      <p className="mono small dim">Das Passwort wird nur auf dem Server gespeichert und nie wieder angezeigt.</p>
    </section>
  );
}

interface Props { boot: Bootstrap & { cached: boolean }; reload: () => void; onLogout: () => void }

/** Stimme für Ansagen: die deutschen Stimmen des Geräts. Antippen speichert und spielt einen Satz. */
function VoicePicker({ disabled }: { disabled: boolean }) {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => germanVoices());
  const [uri, setUri] = useState(voicePref.uri);
  useEffect(() => {
    if (!('speechSynthesis' in window)) return;
    const refresh = () => setVoices(germanVoices());
    window.speechSynthesis.addEventListener('voiceschanged', refresh);
    refresh();
    return () => window.speechSynthesis.removeEventListener('voiceschanged', refresh);
  }, []);
  const pick = (u: string) => {
    unlockAudio();
    voicePref.set(u);
    setUri(u);
    const v = voices.find((x) => x.voiceURI === u) ?? null;
    speakWith(v, 'Pause, 1 Minute. Danach: Kettlebell Swings, 20 Wiederholungen');
  };
  // Gleiche Namen bekommen Zusatz: Sprache und Nummer, damit jede Stimme eigen ist.
  const labels = new Map<string, string>();
  for (const v of voices) {
    const same = voices.filter((x) => x.name === v.name);
    const lang = v.lang !== 'de-DE' ? ` · ${v.lang}` : '';
    labels.set(v.voiceURI, `${v.name}${lang}${same.length > 1 ? ` ${same.indexOf(v) + 1}` : ''}`);
  }
  return (
    <div className="stack">
      <div className="mono label">STIMME</div>
      {voices.length === 0 && <p className="mono small dim">Keine deutsche Stimme gefunden. Auf dem iPhone unter Einstellungen → Bedienungshilfen → Gesprochene Inhalte → Stimmen nachladen.</p>}
      <div className="row-gap wrap">
        <button className={`chip mono ${uri === '' ? 'on' : ''}`} disabled={disabled} onClick={() => pick('')}>AUTOMATISCH</button>
        {voices.map((v) => (
          <button key={v.voiceURI} className={`chip mono ${uri === v.voiceURI ? 'on' : ''}`} disabled={disabled} onClick={() => pick(v.voiceURI)}>
            {(labels.get(v.voiceURI) ?? v.name).toUpperCase()}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Ton und Ansagen im Training, im Gerät gespeichert. „Probe“ spielt eine Ansage ab (entsperrt dabei die Sprache). */
function AudioSection() {
  const [sound, setSound] = useState(audioPrefs.sound);
  const [voice, setVoice] = useState(audioPrefs.voice);
  const toggle = (k: 'sound' | 'voice', on: boolean) => { audioPrefs.set(k, on); (k === 'sound' ? setSound : setVoice)(on); };
  const [music, setMusic] = useState<MusicMode>(musicPref.mode);
  const pickMusic = (m: MusicMode) => { musicPref.set(m); setMusic(m); };
  const probe = () => { unlockAudio(); speak('Pause, 1 Minute. Danach: Kettlebell Swings, 20 Wiederholungen'); };
  return (
    <section className="stack pad settings-block">
      <div className="mono label">TON IM TRAINING</div>
      <div className="erow">
        <span className="erow-name"><span className="display">Ansagen</span>
          <span className="mono small dim">NÄCHSTE ÜBUNG · AB 2 MIN: HALBZEIT, NOCH 10 SEKUNDEN</span></span>
        <button className={`btn btn-small ${voice ? 'btn-paper' : ''}`} aria-pressed={voice} onClick={() => toggle('voice', !voice)}>{voice ? 'AN' : 'AUS'}</button>
      </div>
      <div className="erow">
        <span className="erow-name"><span className="display">Signalton</span>
          <span className="mono small dim">PIEP 3-2-1 UND AM ENDE VON PAUSE UND SCHRITT</span></span>
        <button className={`btn btn-small ${sound ? 'btn-paper' : ''}`} aria-pressed={sound} onClick={() => toggle('sound', !sound)}>{sound ? 'AN' : 'AUS'}</button>
      </div>
      <div className="erow">
        <span className="erow-name"><span className="display">Musik bei Ansagen</span>
          <span className="mono small dim">{music === 'duck' ? 'LEISER · ANSAGE FOLGT DEM STUMM-SCHALTER' : 'PAUSIEREN · ANSAGE AUCH BEI STUMMEM IPHONE'}</span></span>
        <span style={{ display: 'flex', gap: 6 }}>
          <button className={`btn btn-small ${music === 'duck' ? 'btn-paper' : ''}`} aria-pressed={music === 'duck'} onClick={() => pickMusic('duck')}>LEISER</button>
          <button className={`btn btn-small ${music === 'pause' ? 'btn-paper' : ''}`} aria-pressed={music === 'pause'} onClick={() => pickMusic('pause')}>PAUSE</button>
        </span>
      </div>
      <VoicePicker disabled={!voice} />
      <button className="link mono" onClick={probe} disabled={!voice}>▶ ANSAGE PROBEHÖREN</button>
      <EnglishVoices />
      <p className="mono small dim">Nur mit Coach im Vordergrund und Display an. Nach jeder Ansage gibt Coach den Ton wieder frei, Spotify spielt weiter.</p>
    </section>
  );
}

/** Englische Teststimmen (Piper, auf dem Server): derselbe Satz, um sie am iPhone zu vergleichen. */
const EN_VOICES = [
  { id: 'en-lessac', label: 'Lessac (US)' },
  { id: 'en-amy', label: 'Amy (US)' },
  { id: 'en-ryan', label: 'Ryan (US, hoch)' },
  { id: 'en-alan', label: 'Alan (GB)' },
] as const;
const EN_SAMPLE = 'Rest, one minute thirty. Then: kettlebell swings, twenty reps.';

function EnglishVoices() {
  const [msg, setMsg] = useState<string | null>(null);
  const play = (id: string) => {
    unlockAudio();
    setMsg(null);
    const a = new Audio(`/api/speech?text=${encodeURIComponent(EN_SAMPLE)}&voice=${id}`);
    a.onerror = () => setMsg('Diese Stimme ist auf dem Server noch nicht installiert.');
    void a.play().catch(() => setMsg('Abspielen nicht möglich.'));
  };
  return (
    <div className="stack">
      <div className="mono small dim">ENGLISCHE STIMMEN · ZUM VERGLEICH</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {EN_VOICES.map((v) => (
          <button key={v.id} className="chip mono" onClick={() => play(v.id)}>▶ {v.label.toUpperCase()}</button>
        ))}
      </div>
      {msg && <p className="mono small dim">{msg}</p>}
    </div>
  );
}

const LOC_TEXT = { home: 'ZUHAUSE', gym: 'STUDIO', away: 'UNTERWEGS' } as const;

/** Gerät bearbeiten: Name, Standort, mitnehmbar, Gewichte. Speichern schickt alles auf einmal. */
function EquipmentEditor({ e, onSave, onCancel, disabled }: {
  e: Equipment; disabled: boolean;
  onSave: (body: { name: string; category: string; location: Equipment['location']; portable: boolean | null; weights_kg: number[] }) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(e.name);
  const [cat, setCat] = useState<string>(e.category in EQUIPMENT_CATEGORIES ? e.category : 'custom');
  const [loc, setLoc] = useState<Equipment['location']>(e.location);
  const [portable, setPortable] = useState<'auto' | 'yes' | 'no'>(e.portable === null ? 'auto' : e.portable ? 'yes' : 'no');
  const [kg, setKg] = useState(e.weights_kg.join(', '));
  const auto = autoPortable({ category: cat, location: loc });
  const save = (ev: React.FormEvent) => {
    ev.preventDefault();
    const weights = kg.split(',').map((x) => Number(x.trim().replace(',', '.'))).filter((x) => x > 0);
    onSave({ name: name.trim(), category: cat, location: loc, portable: portable === 'auto' ? null : portable === 'yes', weights_kg: weights });
  };
  return (
    <form className="eedit stack" onSubmit={save}>
      <label className="mono label">NAME<input value={name} onChange={(ev) => setName(ev.target.value)} required /></label>
      <label className="mono label">ART
        <select value={cat} onChange={(ev) => setCat(ev.target.value)}>
          {(Object.keys(EQUIPMENT_CATEGORIES) as EquipmentCategory[]).map((k) => <option key={k} value={k}>{EQUIPMENT_CATEGORIES[k]}</option>)}
        </select>
      </label>
      <div className="mono label">STANDORT</div>
      <div className="seg" role="group" aria-label="Standort">
        {(['home', 'away', 'gym'] as const).map((l) => (
          <button type="button" key={l} className={`chip wide ${loc === l ? 'on' : ''}`} aria-pressed={loc === l} onClick={() => setLoc(l)}>{LOC_TEXT[l]}</button>
        ))}
      </div>
      {loc !== 'gym' && (<>
        <div className="mono label">MOBIL · UNTERWEGS ZUR AUSWAHL</div>
        <div className="seg" role="group" aria-label="Mobil">
          {([['auto', `AUTO (${auto ? 'JA' : 'NEIN'})`], ['yes', 'JA'], ['no', 'NEIN']] as const).map(([k, t]) => (
            <button type="button" key={k} className={`chip wide ${portable === k ? 'on' : ''}`} aria-pressed={portable === k} onClick={() => setPortable(k)}>{t}</button>
          ))}
        </div>
      </>)}
      <label className="mono label">GEWICHTE KG (KOMMA, LEER = KEINE)<input value={kg} onChange={(ev) => setKg(ev.target.value)} inputMode="decimal" placeholder="z. B. 12, 16, 20" /></label>
      <div className="row-gap">
        <button className="btn btn-ghost" type="button" onClick={onCancel}>ABBRECHEN</button>
        <button className="btn btn-paper" type="submit" disabled={disabled || !name.trim()}>SPEICHERN</button>
      </div>
    </form>
  );
}

export function Settings({ boot, reload, onLogout }: Props) {
  const [err, setErr] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [newLoc, setNewLoc] = useState<'home' | 'gym' | 'away'>('home');
  const [newCat, setNewCat] = useState<EquipmentCategory>('custom');
  const [newKg, setNewKg] = useState('');
  const [editId, setEditId] = useState<number | null>(null);
  const offline = boot.cached;

  const run = async (fn: () => Promise<unknown>) => {
    setErr(null);
    try { await fn(); reload(); } catch (e) {
      setErr(e instanceof Error && e.message !== 'offline' ? e.message : 'Nur mit Verbindung änderbar');
    }
  };


  const add = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const weights = newKg.split(',').map((x) => Number(x.trim())).filter((x) => x > 0);
    await run(() => api.addEquipment({ name: newName.trim(), category: newCat, location: newLoc, weights_kg: weights }));
    setNewName('');
    setNewKg('');
  };

  return (
    <div className="screen">
      <WeatherPlaceSection offline={offline} onSaved={reload} />
      <MyWhooshSection offline={offline} />
      <AudioSection />
      <VoiceProbe />
      <h1 className="display huge pad-x">GERÄTE</h1>
      <p className="mono small dim pad-x">Antippen zum Bearbeiten. AUS blendet Workouts mit dem Gerät aus, gelöscht wird nichts.
        Zuhause ist alles da. Unterwegs fragt Heute, was du dabei hast (Geräte mit MOBIL).</p>
      {offline && <p className="mono small warn">OFFLINE · ÄNDERUNGEN NUR MIT VERBINDUNG</p>}
      {err && <p className="mono small warn">{err}</p>}
      {boot.equipment.map((e) => (
        <div key={e.id} className={`erow-wrap ${editId === e.id ? 'editing' : ''}`}>
          <div className="erow">
            <button className="erow-name" onClick={() => setEditId(editId === e.id ? null : e.id)} aria-expanded={editId === e.id} disabled={offline}>
              <span className="display">{e.name}</span>
              <span className="mono small dim">{e.category === 'gym' ? '' : `${(EQUIPMENT_CATEGORIES[e.category as EquipmentCategory] ?? e.category).toUpperCase()} · `}{LOC_TEXT[e.location]}
                {e.weights_kg.length ? ` · ${e.weights_kg.join('/')} KG` : ''}{isPortable(e) ? ' · MOBIL' : ''}</span>
            </button>
            <button className={`btn btn-small ${e.active ? 'btn-paper' : ''}`} onClick={() => run(() => api.saveEquipment(e.id, { active: !e.active }))}
              disabled={offline} aria-pressed={e.active}>{e.active ? 'AN' : 'AUS'}</button>
          </div>
          {editId === e.id && (
            <EquipmentEditor e={e} disabled={offline} onCancel={() => setEditId(null)}
              onSave={(body) => { setEditId(null); void run(() => api.saveEquipment(e.id, body)); }} />
          )}
        </div>
      ))}

      <form className="stack pad" onSubmit={add}>
        <div className="mono label">NEUES GERÄT</div>
        <input placeholder="Name" value={newName} onChange={(e) => setNewName(e.target.value)} required />
        <select value={newCat} onChange={(e) => setNewCat(e.target.value as EquipmentCategory)} aria-label="Art">
          {(Object.keys(EQUIPMENT_CATEGORIES) as EquipmentCategory[]).map((k) => <option key={k} value={k}>{EQUIPMENT_CATEGORIES[k]}</option>)}
        </select>
        <select value={newLoc} onChange={(e) => setNewLoc(e.target.value as 'home' | 'gym' | 'away')} aria-label="Standort">
          <option value="home">Zuhause</option><option value="gym">Studio</option><option value="away">Unterwegs</option>
        </select>
        <input placeholder="Gewichte kg, z. B. 12, 16, 20 (optional)" value={newKg} onChange={(e) => setNewKg(e.target.value)} />
        <button className="btn btn-ghost" type="submit" disabled={offline || !newName.trim()}>HINZUFÜGEN</button>
      </form>

      <button className="btn btn-ghost pad" onClick={async () => { await api.logout().catch(() => {}); onLogout(); }}>ABMELDEN</button>
    </div>
  );
}

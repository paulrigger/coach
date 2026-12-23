// Probe Spracheingabe (Einstellungen): klappt „weiter“ per Sprache auf diesem iPhone, als Homescreen-App, mit/ohne Ansage davor?
// Test für die Spracheingabe im Training (Mikrofon-Knopf oben im Training). Protokoll zum Kopieren, damit Fehler nachvollziehbar sind.
import { useRef, useState } from 'react';
import { matchNext } from '../../../src/shared/voice.ts';
import { unlockAudio } from '../lib/device.ts';

type Rec = {
  lang: string; continuous: boolean; interimResults: boolean; maxAlternatives: number;
  start(): void; stop(): void; abort(): void;
  onstart: (() => void) | null; onaudiostart: (() => void) | null; onspeechstart: (() => void) | null; onspeechend: (() => void) | null;
  onend: (() => void) | null; onerror: ((e: { error: string; message?: string }) => void) | null; onnomatch: (() => void) | null;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string; confidence: number }> & { isFinal: boolean }> }) => void) | null;
};
type RecCtor = new () => Rec;

const Ctor = (): RecCtor | null => {
  const w = window as unknown as { SpeechRecognition?: RecCtor; webkitSpeechRecognition?: RecCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

export function VoiceProbe() {
  const [log, setLog] = useState<string[]>([]);
  const [hit, setHit] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const rec = useRef<Rec | null>(null);
  const t0 = useRef(0);
  const done = useRef(false);
  const add = (s: string) => setLog((l) => [...l, `${((Date.now() - t0.current) / 1000).toFixed(1).padStart(5)} s  ${s}`]);
  const api = Ctor();

  const listen = () => {
    const C = Ctor();
    if (!C) { add('FEHLER: keine Spracherkennung in diesem Browser'); setRunning(false); return; }
    const r = new C();
    rec.current = r;
    r.lang = 'de-DE';
    r.continuous = true;
    r.interimResults = true;
    r.maxAlternatives = 1;
    r.onstart = () => add('start');
    r.onaudiostart = () => add('Mikrofon an');
    r.onspeechstart = () => add('Sprache erkannt');
    r.onspeechend = () => add('Sprache Ende');
    r.onnomatch = () => add('nichts verstanden');
    r.onerror = (e) => add(`FEHLER: ${e.error}${e.message ? ` (${e.message})` : ''}`);
    r.onend = () => { add('Ende'); setRunning(false); };
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        const txt = res[0].transcript;
        add(`${res.isFinal ? 'Ergebnis' : 'vorläufig'}: „${txt.trim()}“${res.isFinal ? ` (${Math.round(res[0].confidence * 100)} %)` : ''}`);
        if (!done.current && matchNext(txt)) {
          done.current = true;
          setHit(txt.trim());
          add('→ ERKANNT: WEITER');
          try { r.stop(); } catch { /* schon beendet */ }
        }
      }
    };
    try { r.start(); } catch (err) { add(`FEHLER beim Start: ${(err as Error).message}`); setRunning(false); }
  };

  const start = (withAnnouncement: boolean) => {
    unlockAudio();
    t0.current = Date.now();
    setLog([`iPhone-App: ${standalone() ? 'ja (Homescreen)' : 'nein (Safari)'} · API: ${api ? 'vorhanden' : 'fehlt'} · ${withAnnouncement ? 'mit Ansage davor' : 'ohne Ansage'}`]);
    setHit(null);
    done.current = false;
    setRunning(true);
    if (!withAnnouncement || !('speechSynthesis' in window)) { listen(); return; }
    // Wie im Training: erst Ansage, danach zuhören (genau diese Kombination ist auf iOS fehleranfällig).
    const u = new SpeechSynthesisUtterance('Pause vorbei. Sag weiter.');
    u.lang = 'de-DE';
    u.onstart = () => add('Ansage läuft');
    u.onend = () => { add('Ansage fertig'); listen(); };
    u.onerror = () => { add('Ansage-Fehler, höre trotzdem zu'); listen(); };
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  };

  const stop = () => { try { rec.current?.stop(); } catch { /* schon beendet */ } };
  const copy = async () => { try { await navigator.clipboard.writeText(log.join('\n')); add('Protokoll kopiert'); } catch { add('Kopieren nicht möglich'); } };

  return (
    <section className="stack pad settings-block">
      <div className="mono label">PROBE · SPRACHEINGABE</div>
      <p className="mono small dim">Test, ob „weiter“, „nächste Übung“ oder „geschafft“ auf diesem iPhone ankommt. Im Training schaltet der Mikrofon-Knopf oben die Spracheingabe ein: „weiter“ hakt die Runde, Station oder Wiederholungs-Übung ab
        und überspringt Pausen. Schritte auf Zeit und Kraftsätze bleiben beim Tippen.</p>
      {!api && <p className="mono small warn">Dieser Browser hat keine Spracherkennung.</p>}
      <div className="row-gap">
        <button className="btn btn-ghost" onClick={() => start(false)} disabled={running || !api}>ZUHÖREN</button>
        <button className="btn btn-ghost" onClick={() => start(true)} disabled={running || !api}>MIT ANSAGE</button>
        {running && <button className="btn btn-paper" onClick={stop}>STOPP</button>}
      </div>
      {hit && <div className="probe-hit display">ERKANNT: WEITER <span className="mono small">„{hit}“</span></div>}
      {log.length > 0 && (<>
        <pre className="probe-log mono small">{log.join('\n')}</pre>
        <button className="link mono" onClick={copy}>PROTOKOLL KOPIEREN</button>
      </>)}
    </section>
  );
}

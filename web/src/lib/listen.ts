// Spracheingabe im Training: hört dauerhaft auf „weiter“, „nächste (Übung)“, „geschafft“, „fertig“, „next“ (matchNext).
// iOS beendet die Erkennung nach Stille oder nach einer Weile selbst: dann neu starten, solange sie an ist (mit Bremse).
// Während Coach selbst spricht, werden Ergebnisse ignoriert. Nach einem Treffer 1,5 s Sperre gegen Doppelauslösung.
import { matchNext } from '../../../src/shared/voice.ts';

type Rec = {
  lang: string; continuous: boolean; interimResults: boolean; maxAlternatives: number;
  start(): void; stop(): void; abort(): void;
  onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
};
type RecCtor = new () => Rec;

export const recognitionCtor = (): RecCtor | null => {
  const w = window as unknown as { SpeechRecognition?: RecCtor; webkitSpeechRecognition?: RecCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

/** Schalter im Training (im Gerät gespeichert). Standard aus: das Mikrofon läuft nur, wenn Paul es einschaltet. */
export const voiceInputPref = {
  get on() { return localStorage.getItem('coach.voiceIn') === '1'; },
  set(on: boolean) { localStorage.setItem('coach.voiceIn', on ? '1' : '0'); },
};

export type ListenState = 'off' | 'listening' | 'restarting' | 'denied' | 'unsupported';

/** Startet die Erkennung. Rückgabe: stoppen. onNext bei jedem Treffer, onState bei Zustandswechseln. */
export function listenForNext(onNext: (heard: string) => void, onState: (s: ListenState) => void): () => void {
  const C = recognitionCtor();
  if (!C) { onState('unsupported'); return () => {}; }
  let stopped = false;
  let rec: Rec | null = null;
  let lastHit = 0;
  let restarts: number[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;

  const speaking = () => 'speechSynthesis' in window && window.speechSynthesis.speaking;

  const start = () => {
    if (stopped) return;
    const r = new C();
    rec = r;
    r.lang = 'de-DE';
    r.continuous = true;
    r.interimResults = true;
    r.maxAlternatives = 1;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const txt = e.results[i][0].transcript;
        if (!matchNext(txt) || speaking()) continue;
        const now = Date.now();
        if (now - lastHit < 1500) continue;
        lastHit = now;
        onNext(txt.trim());
        // Neu starten, damit derselbe Satz nicht als nächstes Ergebnis noch einmal kommt.
        try { r.abort(); } catch { /* schon beendet */ }
        return;
      }
    };
    r.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { stopped = true; onState('denied'); }
    };
    r.onend = () => {
      if (stopped) return;
      // Bremse: mehr als 6 Neustarts in 20 s → 3 s warten (z. B. Mikrofon gerade belegt)
      const now = Date.now();
      restarts = [...restarts.filter((t) => now - t < 20_000), now];
      onState('restarting');
      timer = setTimeout(start, restarts.length > 6 ? 3000 : 250);
    };
    try {
      r.start();
      onState('listening');
    } catch {
      timer = setTimeout(start, 1000);
    }
  };
  start();
  return () => {
    stopped = true;
    clearTimeout(timer);
    try { rec?.abort(); } catch { /* schon beendet */ }
    onState('off');
  };
}

// Ton (WebAudio), Sprachansagen (speechSynthesis) und Wake Lock während des Trainings.
// iOS: beides erst nach einem Tipp entsperrt (unlockAudio beim Start). Nur im Vordergrund mit Display an.
let ctx: AudioContext | null = null;

/** Schalter in den Einstellungen, im Gerät gespeichert. Standard: beides an. */
export const audioPrefs = {
  get sound() { return localStorage.getItem('coach.sound') !== '0'; },
  get voice() { return localStorage.getItem('coach.voice') !== '0'; },
  /** Stumm-Knopf im Training: schaltet Ansagen und Signalton gemeinsam ab, Einstellungen bleiben unverändert. */
  get muted() { return localStorage.getItem('coach.mute') === '1'; },
  set(key: 'sound' | 'voice' | 'mute', on: boolean) {
    localStorage.setItem(`coach.${key}`, on ? '1' : '0');
    if (key === 'mute' && on && 'speechSynthesis' in window) window.speechSynthesis.cancel();
  },
};

// Safari Audio Session API. Die Session wird nur für die Dauer einer Ansage gehalten:
// - in Ruhe 'ambient': mischt sich mit Spotify, unterbricht nichts;
// - während Ansage/Ton je nach Einstellung 'ambient' (Musik läuft weiter, folgt dem Stumm-Schalter)
//   oder 'playback' (Musik pausiert, Ansage auch bei stummem iPhone).
// 'transient' wird nicht mehr verwendet: iOS pausierte damit Spotify und spielte es danach nicht weiter.
// Danach zurück auf 'ambient' und AudioContext anhalten: erst dann gibt iOS die Session frei und
// Spotify spielt weiter. (Vorher hielt das Training 'playback' durchgehend, Spotify blieb pausiert.)
export type MusicMode = 'duck' | 'pause';
export const musicPref = {
  get mode(): MusicMode { return localStorage.getItem('coach.music') === 'pause' ? 'pause' : 'duck'; },
  set(m: MusicMode) { localStorage.setItem('coach.music', m); },
};

let trainingAudio = false;
/** Training aktiv/inaktiv. Hält selbst keine Session mehr, gibt am Ende alles frei. */
export function setTrainingAudio(on: boolean) {
  trainingAudio = on;
  if (!on) releaseNow();
}

function setSessionType(type: 'ambient' | 'transient' | 'playback') {
  const nav = navigator as Navigator & { audioSession?: { type: string } };
  try { if (nav.audioSession && nav.audioSession.type !== type) nav.audioSession.type = type; } catch { /* nicht unterstützt */ }
}

let releaseTimer: ReturnType<typeof setTimeout> | undefined;
let beepUntil = 0;

/** Session für eine Ansage oder einen Ton übernehmen. */
function holdAudio() {
  clearTimeout(releaseTimer);
  setSessionType(trainingAudio && musicPref.mode === 'pause' ? 'playback' : 'ambient');
}

/** Freigeben, sobald weder gesprochen noch gepiept wird (kurze Nachlaufzeit gegen Flattern zwischen Ansagen). */
function releaseSoon(delayMs = 600) {
  clearTimeout(releaseTimer);
  releaseTimer = setTimeout(() => {
    const synth = 'speechSynthesis' in window ? window.speechSynthesis : null;
    if ((synth && (synth.speaking || synth.pending)) || performance.now() < beepUntil) { releaseSoon(300); return; }
    releaseNow();
  }, delayMs);
}

function releaseNow() {
  clearTimeout(releaseTimer);
  if (ctx && ctx.state === 'running') void ctx.suspend();
  setSessionType('ambient');
}

export function unlockAudio() {
  holdAudio();
  if (!ctx) ctx = new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
  // Sprachausgabe einmal stumm anstoßen, damit spätere Ansagen ohne Tipp gehen (iOS).
  if ('speechSynthesis' in window && !spokeOnce) {
    spokeOnce = true;
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    window.speechSynthesis.speak(u);
  }
  releaseSoon();
}
let spokeOnce = false;

/** Gewählte Ansage-Stimme (Name aus dem Gerät), leer = automatisch. */
/** Eindeutige Kennung der Stimme (voiceURI): gleiche Namen, z. B. zwei „Anna“, bleiben so unterscheidbar. */
export const voicePref = {
  get uri(): string { return localStorage.getItem('coach.voiceUri') ?? ''; },
  set(uri: string) {
    if (uri) localStorage.setItem('coach.voiceUri', uri); else localStorage.removeItem('coach.voiceUri');
    voiceDe = null;
  },
};

/** Deutsche Stimmen, die dieses Gerät anbietet (iOS: Einstellungen → Bedienungshilfen → Gesprochene Inhalte → Stimmen). */
export function germanVoices(): SpeechSynthesisVoice[] {
  if (!('speechSynthesis' in window)) return [];
  return window.speechSynthesis.getVoices().filter((v) => v.lang.startsWith('de'));
}

let voiceDe: SpeechSynthesisVoice | null = null;
function germanVoice(): SpeechSynthesisVoice | null {
  if (voiceDe) return voiceDe;
  const list = window.speechSynthesis.getVoices();
  const picked = voicePref.uri ? list.find((v) => v.voiceURI === voicePref.uri) : undefined;
  voiceDe = picked ?? list.find((v) => v.lang === 'de-AT') ?? list.find((v) => v.lang === 'de-DE' && v.localService)
    ?? list.find((v) => v.lang.startsWith('de')) ?? null;
  return voiceDe;
}

/** Probe-Satz mit einer bestimmten Stimme (Einstellungen). */
export function speakWith(voice: SpeechSynthesisVoice | null, text: string) {
  if (!('speechSynthesis' in window)) return;
  const synth = window.speechSynthesis;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'de-DE';
  if (voice) u.voice = voice;
  u.rate = 1.05;
  say(u);
}

/** Sprechen mit Session halten/freigeben. */
function say(u: SpeechSynthesisUtterance) {
  holdAudio();
  u.onend = () => releaseSoon();
  u.onerror = () => releaseSoon();
  window.speechSynthesis.speak(u);
  releaseSoon(15000); // Sicherheitsnetz, falls iOS onend nicht meldet
}

// Vorab geladene Ansagen (Piper auf dem Server, WAV): Text → Blob-URL. Abspielen ohne Startverzögerung.
const clipUrls = new Map<string, string>();
const clipPending = new Map<string, Promise<string | null>>();
let clipAudio: HTMLAudioElement | null = null;

/** WAV für einen Text laden und merken. null = Server/Netz nicht verfügbar (dann Systemstimme). */
export function fetchClip(text: string): Promise<string | null> {
  const hit = clipUrls.get(text);
  if (hit) return Promise.resolve(hit);
  const pending = clipPending.get(text);
  if (pending) return pending;
  const p = fetch(`/api/speech?text=${encodeURIComponent(text)}`, { credentials: 'same-origin' })
    .then(async (r) => {
      if (!r.ok) return null;
      const url = URL.createObjectURL(await r.blob());
      clipUrls.set(text, url);
      return url;
    })
    .catch(() => null)
    .finally(() => clipPending.delete(text));
  clipPending.set(text, p);
  return p;
}

/** Vor dem Training laden, damit „Noch 10 Sekunden“ pünktlich kommt. */
export function prefetchClips(texts: string[]) {
  if (!audioPrefs.voice) return;
  for (const t of new Set(texts)) void fetchClip(t);
}

function stopClip() {
  if (clipAudio) { clipAudio.pause(); clipAudio = null; }
}

function playClip(url: string) {
  stopClip();
  holdAudio();
  const a = new Audio(url);
  clipAudio = a;
  a.onended = () => { if (clipAudio === a) clipAudio = null; releaseSoon(); };
  a.onerror = () => { if (clipAudio === a) clipAudio = null; releaseSoon(); };
  void a.play().catch(() => { releaseSoon(); });
  releaseSoon(15000); // Sicherheitsnetz, falls das Ende nicht gemeldet wird
}

/** Ansage sprechen. Zahlen des Countdowns unterbrechen eine laufende Ansage, damit sie pünktlich kommen. */
export function speak(text: string, interrupt = false) {
  if (!audioPrefs.voice || audioPrefs.muted || !text) return;
  if (interrupt) stopClip();
  const cached = clipUrls.get(text);
  if (cached) { playClip(cached); return; }
  void fetchClip(text).then((url) => {
    if (url) playClip(url);
    else sayWithSystemVoice(text, interrupt);
  });
}

function sayWithSystemVoice(text: string, interrupt: boolean) {
  if (!('speechSynthesis' in window)) return;
  const synth = window.speechSynthesis;
  if (interrupt && (synth.speaking || synth.pending)) synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'de-DE';
  const v = germanVoice();
  if (v) u.voice = v;
  u.rate = 1.05;
  say(u);
}

/** Signalton. 'tick' = kurzer, tieferer Countdown-Piep (3-2-1); 'end' = Ende von Pause/Schritt. */
export function beep(times = 1, kind: 'tick' | 'end' = 'end') {
  if (!ctx || !audioPrefs.sound || audioPrefs.muted) return;
  holdAudio();
  if (ctx.state === 'suspended') void ctx.resume();
  beepUntil = performance.now() + times * 300 + 100;
  for (let i = 0; i < times; i++) {
    const t = ctx.currentTime + i * 0.3;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = kind === 'tick' ? 660 : 880;
    g.gain.value = 0.25;
    o.connect(g);
    g.connect(ctx.destination);
    o.start(t);
    o.stop(t + (kind === 'tick' ? 0.12 : 0.22));
  }
  releaseSoon(times * 300 + 300);
}

/** Bildschirm wach halten. Nach App-Wechsel neu anfordern (visibilitychange). */
export function keepAwake(): () => void {
  let lock: WakeLockSentinel | null = null;
  let stopped = false;
  const request = async () => {
    try {
      if (!stopped && 'wakeLock' in navigator) lock = await navigator.wakeLock.request('screen');
    } catch {
      /* nicht verfügbar oder abgelehnt: Training läuft trotzdem */
    }
  };
  const onVis = () => { if (document.visibilityState === 'visible') void request(); };
  void request();
  document.addEventListener('visibilitychange', onVis);
  return () => {
    stopped = true;
    document.removeEventListener('visibilitychange', onVis);
    void lock?.release();
  };
}

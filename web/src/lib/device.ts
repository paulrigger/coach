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

// Safari Audio Session API. 'transient': Ansagen folgen dem Stumm-Schalter, Musik wird nur leiser.
// 'playback' (nur während eines Trainings): Ansagen und Signalton auch bei stummem Handy, Musik pausiert.
let trainingAudio = false;
export function setTrainingAudio(on: boolean) {
  trainingAudio = on;
  applyAudioSession();
}
function applyAudioSession() {
  const nav = navigator as Navigator & { audioSession?: { type: string } };
  try { if (nav.audioSession) nav.audioSession.type = trainingAudio ? 'playback' : 'transient'; } catch { /* nicht unterstützt */ }
}

export function unlockAudio() {
  applyAudioSession();
  if (!ctx) ctx = new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
  // Sprachausgabe einmal stumm anstoßen, damit spätere Ansagen ohne Tipp gehen (iOS).
  if ('speechSynthesis' in window && !spokeOnce) {
    spokeOnce = true;
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    window.speechSynthesis.speak(u);
  }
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
  synth.speak(u);
}

/** Ansage sprechen. Zahlen des Countdowns unterbrechen eine laufende Ansage, damit sie pünktlich kommen. */
export function speak(text: string, interrupt = false) {
  if (!audioPrefs.voice || audioPrefs.muted || !('speechSynthesis' in window) || !text) return;
  const synth = window.speechSynthesis;
  if (interrupt && (synth.speaking || synth.pending)) synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'de-DE';
  const v = germanVoice();
  if (v) u.voice = v;
  u.rate = 1.05;
  synth.speak(u);
}

export function beep(times = 1) {
  if (!ctx || !audioPrefs.sound || audioPrefs.muted) return;
  for (let i = 0; i < times; i++) {
    const t = ctx.currentTime + i * 0.3;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = 880;
    g.gain.value = 0.25;
    o.connect(g);
    g.connect(ctx.destination);
    o.start(t);
    o.stop(t + 0.22);
  }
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

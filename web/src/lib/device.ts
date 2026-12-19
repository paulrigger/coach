// Ton am Pausenende (WebAudio, nach Tipp entsperrt) und Wake Lock während des Trainings.
let ctx: AudioContext | null = null;

export function unlockAudio() {
  if (!ctx) ctx = new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
}

export function beep(times = 1) {
  if (!ctx) return;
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

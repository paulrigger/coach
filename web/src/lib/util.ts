// UUIDs auch ohne Secure Context (http im Heimnetz), daher kein crypto.randomUUID.
export function uuid(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Sekunden als m:ss (oder h:mm:ss ab einer Stunde). */
export function clock(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const mm = String(h > 0 ? m : Math.floor(s / 60)).padStart(2, '0');
  const ss = String(r).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
}

export function fmtDateTime(iso: string): string {
  return new Date(iso).toLocaleString('de-AT', { timeZone: 'Europe/Vienna', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export function ageText(h: number | null): string {
  if (h === null) return 'KEINE GARMIN-DATEN';
  if (h < 1) return 'GARMIN VOR <1 H';
  return `GARMIN VOR ${Math.round(h)} H`;
}

export const CAT_LABEL: Record<string, string> = {
  cardio: 'CARDIO', rowing: 'RUDERN', strength: 'KRAFT', kettlebell: 'KETTLEBELL', hyrox: 'HYROX', bodyweight: 'EIGENGEWICHT', mobility: 'MOBILITY',
};
export const FORMAT_LABEL: Record<string, string> = { strength: 'KRAFT', flow: 'FLOW', circuit: 'ZIRKEL', guided: 'GEFÜHRT', emom: 'EMOM' };
export const INTENSITY_LABEL: Record<string, string> = { easy: 'LOCKER', moderate: 'MODERAT', hard: 'HART' };
/** Block-Glyphs: immer zusammen mit Text zeigen, nie Farbe allein. */
export const INTENSITY_BARS: Record<string, string> = { easy: '■□□', moderate: '■■□', hard: '■■■' };

/** Wo das Training läuft (Kachel-Tag und Hinweiszeile). */
export const RUNS_ON_LABEL = { garmin: 'GARMIN-TAGESVORSCHLAG', smartrow: 'SMARTROW', mywhoosh: 'MYWHOOSH', free: 'OHNE VORGABEN' } as const;

// Wetter und Tageslicht für Draußen-Einheiten. Rein, getestet. Daten kommen aus Open-Meteo (src/server/weather.ts).

export interface WeatherNow {
  tempC: number;
  code: number;
  windKmh: number;
  precipMm: number;
  /** Regenwahrscheinlichkeit der nächsten Stunde in Prozent. */
  precipProbPct: number;
  /** Unix-Zeit in ms. */
  sunriseMs: number;
  sunsetMs: number;
  /** Restliche Stunden des Tages (ab der laufenden Stunde), für den aufgeklappten Wetterbericht. */
  hours?: WeatherHour[];
}

export interface WeatherHour {
  /** Beginn der Stunde, Unix-Zeit in ms. */
  t: number;
  tempC: number;
  precipProbPct: number;
  code: number;
}

/** Schwellen für Draußen. Startwerte zum Nachjustieren. */
export const OUTDOOR_RULES = {
  tempMin: 5,
  tempMax: 30,
  windMaxKmh: 35,
  precipProbMaxPct: 30,
  /** Nach Sonnenaufgang / vor Sonnenuntergang bleibt so viel Puffer. */
  dawnMarginMin: 60,
  duskMarginMin: 30,
} as const;

export interface OutdoorVerdict {
  ok: boolean;
  /** Klartext-Gründe, warum es nicht passt (leer bei ok). */
  reasons: string[];
}

/** Passt eine Draußen-Einheit dieser Dauer jetzt? Ohne Wetterdaten: nein (konservativ). */
export function outdoorCheck(w: WeatherNow | null, nowMs: number, durationMin: number): OutdoorVerdict {
  if (!w) return { ok: false, reasons: ['Kein Wetter'] };
  const r = OUTDOOR_RULES;
  const reasons: string[] = [];
  const minLeft = (w.sunsetMs - nowMs) / 60_000;
  if (nowMs < w.sunriseMs + r.dawnMarginMin * 60_000) reasons.push('Noch zu dunkel');
  else if (minLeft < durationMin + r.duskMarginMin) reasons.push('Bald dunkel');
  if (w.precipMm > 0 || w.precipProbPct >= r.precipProbMaxPct) reasons.push('Regen wahrscheinlich');
  if (w.tempC < r.tempMin) reasons.push('Zu kalt');
  if (w.tempC > r.tempMax) reasons.push('Zu heiß');
  if (w.windKmh > r.windMaxKmh) reasons.push('Zu windig');
  return { ok: reasons.length === 0, reasons };
}

/** WMO-Wettercode → Klartext und Symbol für die App. */
export function wmoLabel(code: number): { label: string; icon: 'sun' | 'cloud' | 'fog' | 'rain' | 'snow' | 'storm' } {
  if (code === 0) return { label: 'KLAR', icon: 'sun' };
  if (code <= 2) return { label: 'LEICHT BEWÖLKT', icon: 'cloud' };
  if (code === 3) return { label: 'BEWÖLKT', icon: 'cloud' };
  if (code === 45 || code === 48) return { label: 'NEBEL', icon: 'fog' };
  if (code >= 51 && code <= 67) return { label: 'REGEN', icon: 'rain' };
  if (code >= 71 && code <= 77) return { label: 'SCHNEE', icon: 'snow' };
  if (code >= 80 && code <= 82) return { label: 'SCHAUER', icon: 'rain' };
  if (code >= 85 && code <= 86) return { label: 'SCHNEESCHAUER', icon: 'snow' };
  if (code >= 95) return { label: 'GEWITTER', icon: 'storm' };
  return { label: 'WECHSELHAFT', icon: 'cloud' };
}

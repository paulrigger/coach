// Wetter für Draußen-Einheiten: Open-Meteo (gratis, ohne Schlüssel), dieselbe Quelle wie die Smarthome-App.
// Standort nur aus der .env (FORECAST_LAT / FORECAST_LON, gleiche Namen wie in Smarthome), nie im Repo.
import type { WeatherNow } from '../shared/weather.ts';

const CACHE_MS = 30 * 60_000;
let cache: { at: number; data: WeatherNow } | null = null;

export const weatherConfigured = () => !!process.env.FORECAST_LAT && !!process.env.FORECAST_LON;

/** Aktuelles Wetter plus Sonnenauf-/untergang. Fehler → null (nie werfen, die App läuft weiter). */
export async function getWeather(nowMs = Date.now()): Promise<WeatherNow | null> {
  if (!weatherConfigured()) return null;
  if (cache && nowMs - cache.at < CACHE_MS) return cache.data;
  const lat = process.env.FORECAST_LAT;
  const lon = process.env.FORECAST_LON;
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    '&current=temperature_2m,weather_code,wind_speed_10m,precipitation' +
    '&hourly=precipitation_probability&daily=sunrise,sunset&forecast_days=1&timeformat=unixtime&timezone=Europe%2FVienna';
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return cache?.data ?? null;
    const j = (await res.json()) as {
      current: { temperature_2m: number; weather_code: number; wind_speed_10m: number; precipitation: number };
      hourly: { time: number[]; precipitation_probability: number[] };
      daily: { sunrise: number[]; sunset: number[] };
    };
    // Regenwahrscheinlichkeit der laufenden Stunde (erste Stunde, die noch nicht vorbei ist).
    const hourStart = Math.floor(nowMs / 3600_000) * 3600;
    const idx = Math.max(0, j.hourly.time.findIndex((t) => t >= hourStart));
    const data: WeatherNow = {
      tempC: j.current.temperature_2m,
      code: j.current.weather_code,
      windKmh: j.current.wind_speed_10m,
      precipMm: j.current.precipitation,
      precipProbPct: j.hourly.precipitation_probability[idx] ?? 0,
      sunriseMs: j.daily.sunrise[0] * 1000,
      sunsetMs: j.daily.sunset[0] * 1000,
    };
    cache = { at: nowMs, data };
    return data;
  } catch {
    return cache?.data ?? null;
  }
}

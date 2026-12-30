// Wetter für Draußen-Einheiten: Open-Meteo (gratis, ohne Schlüssel), dieselbe Quelle wie die Smarthome-App.
// Standort aus den Einstellungen (settings.ts: App-Einstellung > FORECAST_LAT/LON aus der .env > Lustenau).
import type { WeatherNow } from '../shared/weather.ts';

const CACHE_MS = 30 * 60_000;
const cache = new Map<string, { at: number; data: WeatherNow }>();

/** Aktuelles Wetter plus Sonnenauf-/untergang am Ort. Fehler → letzter Stand oder null (nie werfen). */
export async function getWeather(place: { lat: number; lon: number }, nowMs = Date.now(), force = false): Promise<WeatherNow | null> {
  if (process.env.WEATHER === '0') return null; // Tests und Betrieb ohne Netz
  const { lat, lon } = place;
  const key = `${lat},${lon}`;
  const hit = cache.get(key);
  if (!force && hit && nowMs - hit.at < CACHE_MS) return hit.data;
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    '&current=temperature_2m,weather_code,wind_speed_10m,precipitation' +
    '&hourly=precipitation_probability,temperature_2m,weather_code&daily=sunrise,sunset&forecast_days=1&timeformat=unixtime&timezone=Europe%2FVienna';
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return hit?.data ?? null;
    const j = (await res.json()) as {
      current: { temperature_2m: number; weather_code: number; wind_speed_10m: number; precipitation: number };
      hourly: { time: number[]; precipitation_probability: number[]; temperature_2m?: number[]; weather_code?: number[] };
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
      hours: j.hourly.time.map((t, i) => ({
        t: t * 1000,
        tempC: j.hourly.temperature_2m?.[i] ?? j.current.temperature_2m,
        precipProbPct: j.hourly.precipitation_probability[i] ?? 0,
        code: j.hourly.weather_code?.[i] ?? j.current.weather_code,
      })).filter((h) => h.t >= hourStart * 1000),
    };
    cache.set(key, { at: nowMs, data });
    return data;
  } catch {
    return hit?.data ?? null;
  }
}

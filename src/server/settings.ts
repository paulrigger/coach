// Einstellungen in der Datenbank (Schlüssel/Wert als JSON). Derzeit: Standort fürs Wetter, MyWhoosh-Zugang.
import type { Db } from './db.ts';
import type { MyWhooshCreds } from './mywhoosh.ts';

export interface WeatherPlace {
  name: string;
  lat: number;
  lon: number;
  /** Woher der Wert kommt: Einstellung in der App, .env (FORECAST_LAT/LON) oder Standardwert. */
  source: 'setting' | 'env' | 'default';
}

export const DEFAULT_PLACE: WeatherPlace = { name: 'Lustenau', lat: 47.4264, lon: 9.6586, source: 'default' };

function getSetting<T>(db: Db, key: string): T | null {
  const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  if (!r) return null;
  try { return JSON.parse(r.value) as T; } catch { return null; }
}

function setSetting(db: Db, key: string, value: unknown) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, JSON.stringify(value));
}

export const validPlace = (p: { name?: unknown; lat?: unknown; lon?: unknown } | null | undefined): p is { name: string; lat: number; lon: number } =>
  !!p && typeof p.name === 'string' && p.name.trim().length > 0 && p.name.length <= 80
  && typeof p.lat === 'number' && Number.isFinite(p.lat) && Math.abs(p.lat) <= 90
  && typeof p.lon === 'number' && Number.isFinite(p.lon) && Math.abs(p.lon) <= 180;

/** Einstellung > .env > Lustenau. */
export function getWeatherPlace(db: Db, env: NodeJS.ProcessEnv = process.env): WeatherPlace {
  const s = getSetting<{ name: string; lat: number; lon: number }>(db, 'weather_place');
  if (validPlace(s)) return { name: s.name, lat: s.lat, lon: s.lon, source: 'setting' };
  const lat = Number(env.FORECAST_LAT);
  const lon = Number(env.FORECAST_LON);
  if (env.FORECAST_LAT && env.FORECAST_LON && Number.isFinite(lat) && Number.isFinite(lon)) {
    return { name: 'Standort aus .env', lat, lon, source: 'env' };
  }
  return DEFAULT_PLACE;
}

export function setWeatherPlace(db: Db, p: { name: string; lat: number; lon: number }) {
  setSetting(db, 'weather_place', { name: p.name.trim(), lat: Math.round(p.lat * 1e4) / 1e4, lon: Math.round(p.lon * 1e4) / 1e4 });
}

/** MyWhoosh-Zugang: Einstellung > .env. Das Passwort verlässt den Server nie. */
export function getMyWhoosh(db: Db, env: NodeJS.ProcessEnv = process.env): { creds: MyWhooshCreds | null; source: 'setting' | 'env' | null } {
  const s = getSetting<MyWhooshCreds>(db, 'mywhoosh');
  if (s && typeof s.username === 'string' && typeof s.password === 'string' && s.username && s.password) {
    return { creds: { username: s.username, password: s.password }, source: 'setting' };
  }
  if (env.MYWHOOSH_USERNAME && env.MYWHOOSH_PASSWORD) {
    return { creds: { username: env.MYWHOOSH_USERNAME, password: env.MYWHOOSH_PASSWORD }, source: 'env' };
  }
  return { creds: null, source: null };
}

/** Speichern (username + password) oder null = Einstellung entfernen (dann gilt wieder die .env). */
export function setMyWhoosh(db: Db, c: MyWhooshCreds | null) {
  if (c) setSetting(db, 'mywhoosh', { username: c.username.trim(), password: c.password });
  else db.prepare("DELETE FROM settings WHERE key = 'mywhoosh'").run();
}

/** Ortssuche über Open-Meteo Geocoding (gratis, ohne Schlüssel). Fehler → leere Liste. */
export async function geocode(q: string): Promise<{ name: string; detail: string; lat: number; lon: number }[]> {
  const term = q.trim().slice(0, 60);
  if (term.length < 2) return [];
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(term)}&count=6&language=de&format=json`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return [];
    const j = (await res.json()) as { results?: { name: string; latitude: number; longitude: number; admin1?: string; country_code?: string }[] };
    return (j.results ?? []).map((r) => ({
      name: r.name,
      detail: [r.admin1, r.country_code].filter(Boolean).join(' · '),
      lat: r.latitude,
      lon: r.longitude,
    }));
  } catch {
    return [];
  }
}

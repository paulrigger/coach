import type { Db } from './db.ts';
import { vienna } from './service.ts';
import type { LoadFocus, LoadKey } from '../shared/types.ts';

// Lesender Zugriff auf den bestehenden Garmin-MCP (läuft auf dem Pi, 127.0.0.1:8000).
// Nur get_*-Werkzeuge. Cache: höchstens alle 30 min ein Abruf; bei Fehler kurze Sperre.

const MCP_URL = process.env.GARMIN_MCP_URL ?? 'http://127.0.0.1:8000/mcp';
const MAX_AGE_MIN = 30;
const RETRY_AFTER_ERROR_MIN = 5;
const TIMEOUT_MS = 15_000;

export const garminEnabled = () => process.env.GARMIN !== '0';

export type RefreshResult =
  | { status: 'off' }
  | { status: 'fresh' }
  | { status: 'backoff' }
  | { status: 'ok'; date: string; activities: number; matched: number };

// ---------- MCP-Aufruf ----------

export async function mcpCall(tool: string, args: Record<string, unknown>): Promise<unknown> {
  const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
  const post = (body: unknown, sid?: string) =>
    fetch(MCP_URL, {
      method: 'POST',
      headers: sid ? { ...headers, 'mcp-session-id': sid } : headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

  const init = await post({ jsonrpc: '2.0', id: 1, method: 'initialize',
    params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'coach', version: '1' } } });
  if (!init.ok) throw new Error(`garmin init HTTP ${init.status}`);
  const sid = init.headers.get('mcp-session-id') ?? undefined;
  await init.text();
  await (await post({ jsonrpc: '2.0', method: 'notifications/initialized' }, sid)).text();

  const res = await post({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: tool, arguments: args } }, sid);
  const text = await res.text();
  const line = text.split('\n').find((l) => l.startsWith('data: '));
  const msg = JSON.parse(line ? line.slice(6) : text);
  if (msg.error || msg.result?.isError) throw new Error(`garmin ${tool}: ${JSON.stringify(msg.error ?? msg.result?.content)}`);
  return parseToolText(msg.result.content[0].text);
}

/** Antwort eines Tools als Daten. Klartext wie „No training readiness data…“ heißt: (noch) keine Werte, also null.
 *  Verbindungs- und Protokollfehler werfen weiter, damit der Abruf-Backoff greift. */
export function parseToolText(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// ---------- reine Umwandlung (getestet) ----------

export interface DailyRow {
  date: string;
  readiness: number | null;
  sleep_score: number | null;
  hrv_weekly_avg: number | null;
  recovery_time_h: number | null;
  acute_load: number | null;
  load_json: string | null;
  raw_json: string;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Readiness ist eine Liste von Momentaufnahmen je Tag; zählt die letzte. */
function latestReadiness(readiness: unknown): Record<string, unknown> | null {
  const list = Array.isArray(readiness) ? readiness : readiness ? [readiness] : [];
  const items = list.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object');
  if (items.length === 0) return null;
  return items.reduce((a, b) => (String(b.timestamp ?? '') >= String(a.timestamp ?? '') ? b : a));
}

/** Belastungsfokus aus get_training_load_balance: Reihenfolge wie in der Garmin-App (Anaerob, Hoch Aerob, Leicht Aerob). */
export function toLoadFocus(balance: unknown): LoadFocus[] | null {
  const b = balance as Record<string, any> | null;
  if (!b || typeof b !== 'object') return null;
  const spec: [LoadKey, string, string][] = [
    ['anaerobic', 'Anaerob', 'anaerobic'],
    ['aerobicHigh', 'Hoch Aerob', 'aerobic_high'],
    ['aerobicLow', 'Leicht Aerob', 'aerobic_low'],
  ];
  const out: LoadFocus[] = [];
  for (const [key, label, src] of spec) {
    const x = b[src];
    const load = num(x?.load);
    const min = num(x?.target_min);
    const max = num(x?.target_max);
    if (load === null || min === null || max === null) return null;
    const status: LoadFocus['status'] = load < min ? 'below' : load > max ? 'above' : 'within';
    out.push({ key, label, load, min, max, status });
  }
  return out;
}

export function toDailyRow(date: string, readiness: unknown, morning: unknown, hrv: unknown, balance: unknown = null): DailyRow {
  const r = latestReadiness(readiness);
  const m = (morning ?? {}) as Record<string, unknown>;
  const h = (hrv ?? {}) as Record<string, unknown>;
  return {
    date,
    readiness: num(r?.score),
    sleep_score: num(m.sleep_score) ?? num(r?.sleep_score),
    hrv_weekly_avg: num(h.weekly_avg_hrv_ms),
    recovery_time_h: num(m.recovery_time_hours) ?? num(r?.recovery_time_hours),
    acute_load: num(m.acute_load) ?? num(r?.acute_load),
    load_json: JSON.stringify(toLoadFocus(balance)),
    raw_json: JSON.stringify({ readiness: r, morning: m, hrv: h }),
  };
}

export interface ActivityRow {
  id: string;
  type: string | null;
  name: string | null;
  start: string | null;
  duration_s: number | null;
  avg_hr: number | null;
  max_hr: number | null;
  raw_json: string;
}

export function toActivityRows(acts: unknown): ActivityRow[] {
  const list = (acts as { activities?: unknown[] })?.activities ?? [];
  return list
    .filter((a): a is Record<string, any> => !!a && typeof a === "object" && (a as any).id != null)
    .map((a) => ({
      id: String(a.id),
      type: a.type ?? null,
      name: a.name ?? null,
      start: a.start_time ?? null,
      duration_s: num(a.duration_seconds),
      avg_hr: num(a.avg_hr_bpm),
      max_hr: num(a.max_hr_bpm),
      raw_json: JSON.stringify(a),
    }));
}

/** Garmin-Startzeit „2026-12-18 17:42:18“ ist Wiener Ortszeit → UTC-Millisekunden. */
export function garminStartMs(s: string): number {
  const asUtc = Date.parse(s.replace(' ', 'T') + 'Z');
  const local = new Date(asUtc);
  const wall = Date.parse(
    new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Vienna', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(local).replace(' ', 'T') + 'Z');
  return asUtc - (wall - asUtc);
}

/** Zuordnung: Einheit ↔ Garmin-Aktivität, wenn sich das Zeitfenster überschneidet (±15 min). Nächste Startzeit gewinnt. */
export function matchSessions(
  sessions: { uuid: string; started_at: string; finished_at: string | null }[],
  acts: { id: string; start: string | null }[],
): Map<string, string> {
  const WINDOW = 15 * 60_000;
  const out = new Map<string, string>();
  for (const s of sessions) {
    if (!s.finished_at) continue;
    const from = Date.parse(s.started_at) - WINDOW;
    const to = Date.parse(s.finished_at) + WINDOW;
    let best: { id: string; d: number } | null = null;
    for (const a of acts) {
      if (!a.start) continue;
      const t = garminStartMs(a.start);
      if (t < from || t > to) continue;
      const d = Math.abs(t - Date.parse(s.started_at));
      if (!best || d < best.d) best = { id: a.id, d };
    }
    if (best) out.set(s.uuid, best.id);
  }
  return out;
}

// ---------- Abruf und Speicherung ----------

let inflight: Promise<RefreshResult> | null = null;
let lastFailure = 0;

export function refreshGarmin(db: Db, now = new Date(), opts: { force?: boolean } = {}): Promise<RefreshResult> {
  if (!garminEnabled()) return Promise.resolve({ status: 'off' });
  const last = db.prepare('SELECT MAX(fetched_at) AS t FROM garmin_daily').get() as { t: string | null };
  if (!opts.force && last.t && now.getTime() - Date.parse(last.t) < MAX_AGE_MIN * 60_000) {
    return Promise.resolve({ status: 'fresh' });
  }
  if (!opts.force && now.getTime() - lastFailure < RETRY_AFTER_ERROR_MIN * 60_000) {
    return Promise.resolve({ status: 'backoff' });
  }
  if (!inflight) {
    inflight = doRefresh(db, now)
      .catch((e) => { lastFailure = Date.now(); throw e; })
      .finally(() => { inflight = null; });
  }
  return inflight;
}

async function doRefresh(db: Db, now: Date): Promise<RefreshResult> {
  const date = vienna(now);
  const back = new Date(Date.parse(date) - 2 * 86_400_000).toISOString().slice(0, 10);
  const readiness = await mcpCall('get_training_readiness', { date });
  const morning = await mcpCall('get_morning_training_readiness', { date });
  const hrv = await mcpCall('get_hrv_data', { date }).catch(() => null);
  const balance = await mcpCall('get_training_load_balance', { date }).catch(() => null);
  const acts = toActivityRows(await mcpCall('get_activities_by_date', { start_date: back, end_date: date, page_size: 50 }));

  const d = toDailyRow(date, readiness, morning, hrv, balance);
  db.prepare(`INSERT INTO garmin_daily (date, readiness, sleep_score, hrv_weekly_avg, recovery_time_h, acute_load, load_json, raw_json, fetched_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(date) DO UPDATE SET readiness = COALESCE(excluded.readiness, garmin_daily.readiness),
      sleep_score = COALESCE(excluded.sleep_score, garmin_daily.sleep_score),
      hrv_weekly_avg = COALESCE(excluded.hrv_weekly_avg, garmin_daily.hrv_weekly_avg),
      recovery_time_h = COALESCE(excluded.recovery_time_h, garmin_daily.recovery_time_h),
      acute_load = COALESCE(excluded.acute_load, garmin_daily.acute_load),
      load_json = COALESCE(excluded.load_json, garmin_daily.load_json),
      raw_json = excluded.raw_json, fetched_at = excluded.fetched_at`)
    .run(d.date, d.readiness, d.sleep_score, d.hrv_weekly_avg, d.recovery_time_h, d.acute_load, d.load_json, d.raw_json, now.toISOString());

  const upAct = db.prepare(`INSERT INTO garmin_activities (id, type, name, start, duration_s, avg_hr, max_hr, raw_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET type = excluded.type, name = excluded.name,
    start = excluded.start, duration_s = excluded.duration_s, avg_hr = excluded.avg_hr, max_hr = excluded.max_hr, raw_json = excluded.raw_json`);
  for (const a of acts) upAct.run(a.id, a.type, a.name, a.start, a.duration_s, a.avg_hr, a.max_hr, a.raw_json);

  const sessions = db.prepare(`SELECT uuid, started_at, finished_at FROM sessions
    WHERE finished_at IS NOT NULL AND started_at >= ?`).all(new Date(Date.parse(back)).toISOString()) as any[];
  const matches = matchSessions(sessions, acts);
  const setG = db.prepare('UPDATE sessions SET garmin_activity_id = ? WHERE uuid = ?');
  for (const [uuid, id] of matches) setG.run(id, uuid);

  return { status: 'ok', date, activities: acts.length, matched: matches.size };
}

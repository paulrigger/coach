import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { createReadStream, existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from './db.ts';
import { isVoice, speechFile } from './speech.ts';
import { createManual, deleteManual, listManual, updateManual } from './manual.ts';
import type { ManualInput } from '../shared/manual.ts';
import { loadSessionDetail } from './detail.ts';
import { registerAuth, type AuthConfig } from './auth.ts';
import { lastEntries, listGarminOnly, listSessions, loadBootstrap, suggestions, syncSessions, deleteWorkout, deleteSession, updateWorkoutContent } from './service.ts';
import type { WorkoutEdit } from '../shared/edit.ts';
import { refreshGarmin } from './garmin.ts';
import { buildPayload, forgetMyWhooshSession, isBikeWorkout, mywhooshConfigured, testMyWhooshLogin, uploadToMyWhoosh } from './mywhoosh.ts';
import { getWeather } from './weather.ts';
import { geocode, getMyWhoosh, getWeatherPlace, setMyWhoosh, setWeatherPlace, validPlace } from './settings.ts';
import { whereIs } from './where.ts';
import { applyPlanDates, checkTransfer, exportTransfer, importTransfer, listPlans, setPlanStatus } from './transfer.ts';
import { viennaDay } from '../shared/activity.ts';
import { registerMcp } from './mcp.ts';
import { outdoorCheck } from '../shared/weather.ts';
import { EQUIPMENT_CATEGORIES, type DayLocation, type SessionPayload } from '../shared/types.ts';

const LOCATIONS: DayLocation[] = ['studio', 'home', 'away'];

export function buildApp(db: Db, opts: { auth: AuthConfig | null; webDir?: string; logger?: boolean }): FastifyInstance {
  const app = Fastify({ logger: opts.logger ?? false, bodyLimit: 5 * 1024 * 1024 });
  registerAuth(app, opts.auth);
  registerMcp(app, db);

  app.get('/api/health', async () => ({ ok: true }));

  // Ansage als WAV (Piper, auf dem Server). Gleicher Text = gleiche Datei, Cache im DATA_DIR/speech.
  app.get<{ Querystring: { text?: string; voice?: string } }>('/api/speech', async (req, reply) => {
    const text = (req.query.text ?? '').trim();
    if (!text) return reply.code(400).send({ error: 'text' });
    const voice = req.query.voice ?? 'de';
    if (!isVoice(voice)) return reply.code(400).send({ error: 'voice' });
    try {
      const file = await speechFile(join(process.env.DATA_DIR ?? 'data', 'speech'), text, voice);
      return reply.header('cache-control', 'private, max-age=86400').type('audio/wav').send(createReadStream(file));
    } catch (err) {
      req.log.warn({ err: (err as Error).message }, 'speech');
      return reply.code(503).send({ error: 'speech' });
    }
  });

  app.get('/api/bootstrap', async () => { applyPlanDates(db, viennaDay(new Date().toISOString())); return loadBootstrap(db); });

  app.put<{ Params: { id: string }; Body: Partial<{ name: string; active: boolean; location: string; weights_kg: number[]; portable: boolean | null; category: string }> }>(
    '/api/equipment/:id',
    async (req, reply) => {
      const id = Number(req.params.id);
      const b = req.body ?? {};
      const cur = db.prepare('SELECT * FROM equipment WHERE id = ?').get(id) as any;
      if (!cur) return reply.code(404).send({ error: 'not found' });
      if (b.weights_kg !== undefined && (!Array.isArray(b.weights_kg) || b.weights_kg.some((n) => typeof n !== 'number' || n <= 0))) {
        return reply.code(400).send({ error: 'weights_kg must be positive numbers' });
      }
      if (b.location !== undefined && !['gym', 'home', 'away'].includes(b.location)) return reply.code(400).send({ error: 'bad location' });
      if (b.name !== undefined && (typeof b.name !== 'string' || !b.name.trim())) return reply.code(400).send({ error: 'name required' });
      if (b.portable !== undefined && b.portable !== null && typeof b.portable !== 'boolean') return reply.code(400).send({ error: 'bad portable' });
      if (b.category !== undefined && !(b.category in EQUIPMENT_CATEGORIES)) return reply.code(400).send({ error: 'bad category' });
      const portable = b.portable === undefined ? cur.portable : b.portable === null ? null : b.portable ? 1 : 0;
      db.prepare('UPDATE equipment SET name = ?, active = ?, location = ?, weights_kg = ?, portable = ?, category = ? WHERE id = ?').run(
        (b.name ?? cur.name).trim(), b.active === undefined ? cur.active : b.active ? 1 : 0,
        b.location ?? cur.location, JSON.stringify(b.weights_kg ?? JSON.parse(cur.weights_kg)), portable, b.category ?? cur.category, id,
      );
      return { ok: true };
    },
  );

  app.post<{ Body: { name: string; category?: string; location: string; weights_kg?: number[] } }>('/api/equipment', async (req, reply) => {
    const b = req.body;
    if (!b?.name?.trim()) return reply.code(400).send({ error: 'name required' });
    if (!['gym', 'home', 'away'].includes(b.location)) return reply.code(400).send({ error: 'bad location' });
    if (b.category !== undefined && !(b.category in EQUIPMENT_CATEGORIES)) return reply.code(400).send({ error: 'bad category' });
    const r = db.prepare('INSERT INTO equipment (name, category, location, weights_kg, active) VALUES (?, ?, ?, ?, 1)').run(
      b.name.trim(), b.category ?? 'custom', b.location, JSON.stringify(b.weights_kg ?? []),
    );
    return { id: Number(r.lastInsertRowid) };
  });

  app.put<{ Params: { id: string }; Body: Partial<{ name: string; summary: string | null; cues: string[]; common_mistakes: string[]; video_url: string | null; video_checked_at: string | null }> }>(
    '/api/exercises/:id',
    async (req, reply) => {
      const id = Number(req.params.id);
      const b = req.body ?? {};
      const cur = db.prepare('SELECT * FROM exercises WHERE id = ?').get(id) as any;
      if (!cur) return reply.code(404).send({ error: 'not found' });
      const cues = b.cues ?? JSON.parse(cur.cues);
      const mistakes = b.common_mistakes ?? JSON.parse(cur.common_mistakes);
      if (cues.length > 5 || mistakes.length > 2) return reply.code(400).send({ error: 'max 5 cues, 2 mistakes' });
      if (b.summary && b.summary.length > 160) return reply.code(400).send({ error: 'summary max 160 chars' });
      if (b.video_url && !/^https:\/\/(www\.)?youtube\.com\//.test(b.video_url)) return reply.code(400).send({ error: 'video_url must be a YouTube link' });
      db.prepare('UPDATE exercises SET name = ?, summary = ?, cues = ?, common_mistakes = ?, video_url = ?, video_checked_at = ? WHERE id = ?').run(
        b.name ?? cur.name, b.summary === undefined ? cur.summary : (b.summary?.trim() || null), JSON.stringify(cues), JSON.stringify(mistakes),
        b.video_url === undefined ? cur.video_url : b.video_url, b.video_checked_at === undefined ? cur.video_checked_at : b.video_checked_at, id,
      );
      return { ok: true };
    },
  );

  // Workouts: nur Status ändern (aktivieren, pausieren). Kein Lösch-Endpunkt.
  app.put<{ Params: { id: string }; Body: { status?: string } }>('/api/workouts/:id', async (req, reply) => {
    const status = req.body?.status;
    if (!['draft', 'active', 'paused'].includes(String(status))) return reply.code(400).send({ error: 'bad status' });
    const r = db.prepare('UPDATE workouts SET status = ? WHERE id = ? AND deleted_at IS NULL').run(String(status), Number(req.params.id));
    if (r.changes === 0) return reply.code(404).send({ error: 'not found' });
    return { ok: true };
  });

  // Inhalt ändern (Editor in der App): Name, Runden, Pausen, Übungen. Verlauf bleibt unberührt.
  app.put<{ Params: { id: string }; Body: WorkoutEdit }>('/api/workouts/:id/content', async (req, reply) => {
    const r = updateWorkoutContent(db, Number(req.params.id), req.body);
    if (r.notFound) return reply.code(404).send({ error: 'not found' });
    if (!r.ok) return reply.code(400).send({ error: r.errors.join(' · '), errors: r.errors });
    return { ok: true, workout: loadBootstrap(db).workouts.find((w) => w.id === Number(req.params.id)) };
  });

  // Löschen (nur in der App, kein MCP-Werkzeug): Verlauf bleibt erhalten.
  app.delete<{ Params: { id: string } }>('/api/workouts/:id', async (req, reply) => {
    if (!deleteWorkout(db, Number(req.params.id))) return reply.code(404).send({ error: 'not found' });
    return { ok: true };
  });

  app.get<{ Querystring: { location?: string; reroll?: string; carry?: string } }>('/api/suggestions', async (req, reply) => {
    const location = (req.query.location ?? 'home') as DayLocation;
    if (!LOCATIONS.includes(location)) return reply.code(400).send({ error: 'bad location' });
    const carry = (req.query.carry ?? '').split(',').filter(Boolean).map(Number);
    if (carry.some((n) => !Number.isInteger(n) || n <= 0)) return reply.code(400).send({ error: 'bad carry' });
    // Frische Garmin-Werte vor der Empfehlung, höchstens 8 s warten (sonst mit dem Cache rechnen).
    await Promise.race([refreshGarmin(db).catch(() => null), new Promise((r) => setTimeout(r, 8000))]);
    const weather = await getWeather(getWeatherPlace(db));
    return suggestions(db, { location, carry, reroll: req.query.reroll === '1', weather });
  });

  // Garmin sofort abrufen (Knopf „Garmin aktualisieren“): umgeht den 30-Minuten-Takt.
  app.post('/api/garmin/refresh', async (_req, reply) => {
    try {
      return await refreshGarmin(db, new Date(), { force: true });
    } catch {
      return reply.code(502).send({ error: 'garmin' });
    }
  });

  // Wetter für die Anzeige (Kopfzeile, Heute) und die Draußen-Regel.
  app.get<{ Querystring: { fresh?: string } }>('/api/weather', async (req) => {
    const place = getWeatherPlace(db);
    const data = await getWeather(place, Date.now(), req.query.fresh === '1');
    return { configured: true, place, data, outdoor: outdoorCheck(data, Date.now(), 30) };
  });

  // Bin ich im Heimnetz? Vergleicht die Absender-IP mit privaten Netzen und der IP der DDNS-Adresse.
  app.get('/api/where', async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const { home } = await whereIs(req);
    return { home };
  });

  app.get('/api/settings', async () => ({ weatherPlace: getWeatherPlace(db) }));

  app.put<{ Body: { name?: unknown; lat?: unknown; lon?: unknown } }>('/api/settings/weather-place', async (req, reply) => {
    if (!validPlace(req.body)) return reply.code(400).send({ error: 'name, lat, lon required' });
    setWeatherPlace(db, req.body);
    return { weatherPlace: getWeatherPlace(db) };
  });

  // MyWhoosh-Zugang: Benutzername wird angezeigt, das Passwort nie zurückgegeben.
  const myWhooshStatus = () => {
    const m = getMyWhoosh(db);
    return { configured: m.creds !== null, source: m.source, username: m.creds?.username ?? null };
  };
  app.get('/api/settings/mywhoosh', async () => myWhooshStatus());
  app.put<{ Body: { username?: unknown; password?: unknown } }>('/api/settings/mywhoosh', async (req, reply) => {
    const u = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const p = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!u && !p) { setMyWhoosh(db, null); forgetMyWhooshSession(); return myWhooshStatus(); }
    if (!u || !p || u.length > 200 || p.length > 200) return reply.code(400).send({ error: 'Benutzername und Passwort angeben' });
    setMyWhoosh(db, { username: u, password: p });
    forgetMyWhooshSession();
    return myWhooshStatus();
  });
  app.post('/api/settings/mywhoosh/test', async (_req, reply) => {
    const creds = getMyWhoosh(db).creds;
    if (!creds) return reply.code(400).send({ error: 'Kein MyWhoosh-Zugang eingetragen' });
    try {
      await testMyWhooshLogin(creds);
      return { ok: true };
    } catch (e) {
      return reply.code(502).send({ error: e instanceof Error ? e.message : 'Anmeldung fehlgeschlagen' });
    }
  });

  app.get<{ Querystring: { q?: string } }>('/api/geocode', async (req) => ({ results: await geocode(req.query.q ?? '') }));

  // Austausch (Phase 3): Export, Vorschau, Import. Import legt alles als Entwurf an.
  app.get('/api/export', async (_req, reply) => {
    reply.header('Cache-Control', 'no-store');
    return exportTransfer(db);
  });
  app.post<{ Body: { payload?: unknown } }>('/api/import/preview', async (req) => {
    const r = checkTransfer(db, req.body?.payload);
    return { ok: r.ok, errors: r.errors, warnings: r.warnings, summary: r.summary };
  });
  app.post<{ Body: { payload?: unknown; source?: string } }>('/api/import', async (req, reply) => {
    const source = req.body?.source === 'claude' ? 'claude' : 'manual';
    const r = importTransfer(db, req.body?.payload, source);
    if (!r.ok) return reply.code(400).send({ ok: false, errors: r.errors, warnings: r.warnings });
    return { ok: true, warnings: r.warnings, summary: r.summary, created: r.created };
  });

  // Pläne: anzeigen, aktivieren (Plan + seine Workouts), pausieren. Kein Löschen.
  app.get('/api/plans', async () => { applyPlanDates(db, viennaDay(new Date().toISOString())); return listPlans(db); });
  app.put<{ Params: { id: string }; Body: { status?: string } }>('/api/plans/:id', async (req, reply) => {
    const status = req.body?.status;
    if (status !== 'active' && status !== 'paused') return reply.code(400).send({ error: 'bad status' });
    if (!setPlanStatus(db, Number(req.params.id), status)) return reply.code(404).send({ error: 'not found' });
    return { ok: true };
  });

  app.get('/api/sessions', async () => listSessions(db));

  // Manuelle Einheiten (Ski, Klettern …): App und Coach-Chat (MCP) ändern dieselben Einträge.
  app.get<{ Querystring: { days?: string } }>('/api/manual', async (req) => listManual(db, Number(req.query.days) || 60));
  app.post('/api/manual', async (req, reply) => {
    const r = createManual(db, (req.body ?? {}) as Partial<ManualInput>);
    if (!r.ok) return reply.code(400).send({ error: r.errors.join('; ') });
    return { ok: true, id: r.id };
  });
  app.put<{ Params: { id: string } }>('/api/manual/:id', async (req, reply) => {
    const r = updateManual(db, Number(req.params.id), (req.body ?? {}) as Partial<ManualInput>);
    if (!r.ok) return reply.code(r.notFound ? 404 : 400).send({ error: r.errors.join('; ') });
    return { ok: true };
  });
  app.delete<{ Params: { id: string } }>('/api/manual/:id', async (req, reply) => {
    if (!deleteManual(db, Number(req.params.id))) return reply.code(404).send({ error: 'not found' });
    return { ok: true };
  });

  app.get<{ Params: { uuid: string } }>('/api/sessions/:uuid/detail', async (req, reply) => {
    const d = loadSessionDetail(db, req.params.uuid);
    if (!d) return reply.code(404).send({ error: 'not found' });
    return d;
  });
  // Verlauf: Einheit löschen (nur App). 404 = schon weg; der Client räumt dann trotzdem sein Gerät auf.
  app.delete<{ Params: { uuid: string } }>('/api/sessions/:uuid', async (req, reply) => {
    if (!deleteSession(db, req.params.uuid)) return reply.code(404).send({ error: 'not found' });
    return { ok: true };
  });
  // Verlauf: Garmin-Aktivitäten, die nicht über Coach liefen (z. B. Läufe, Ausfahrten, Studio direkt auf der Uhr).
  app.get<{ Querystring: { days?: string } }>('/api/activities', async (req) => listGarminOnly(db, Math.min(365, Math.max(1, Number(req.query.days) || 60))));

  // MyWhoosh: Vorschau (sendet nichts) und Upload (nur auf Knopfdruck).
  const findWorkout = (id: number) => loadBootstrap(db).workouts.find((w) => w.id === id) ?? null;
  // MyWhoosh ist Indoor: nur Workouts am Indoor-Rad (Art „bike“), keine Ausfahrten draußen.
  const bikeIds = () => new Set((db.prepare("SELECT id FROM equipment WHERE category = 'bike'").all() as { id: number }[]).map((r) => r.id));
  const NOT_BIKE = 'Kein Radtraining – nur Radeinheiten gehen an MyWhoosh';
  app.get<{ Params: { id: string } }>('/api/workouts/:id/mywhoosh', async (req, reply) => {
    const w = findWorkout(Number(req.params.id));
    if (!w) return reply.code(404).send({ error: 'not found' });
    const configured = mywhooshConfigured(getMyWhoosh(db).creds);
    if (!isBikeWorkout(w, bikeIds())) return { configured, translatable: false, problems: [NOT_BIKE], seconds: 0, payload: null };
    const { payload, problems, time } = buildPayload('PREVIEW', w);
    return { configured, translatable: payload !== null, problems, seconds: time, payload };
  });
  app.post<{ Params: { id: string } }>('/api/workouts/:id/mywhoosh', async (req, reply) => {
    const w = findWorkout(Number(req.params.id));
    if (!w) return reply.code(404).send({ error: 'not found' });
    if (!isBikeWorkout(w, bikeIds())) return reply.code(400).send({ error: NOT_BIKE });
    const creds = getMyWhoosh(db).creds;
    if (!creds) return reply.code(503).send({ error: 'MyWhoosh-Zugang fehlt: unter Einstellungen → MyWhoosh eintragen' });
    try {
      return await uploadToMyWhoosh(w, creds);
    } catch (e) {
      return reply.code(502).send({ error: e instanceof Error ? e.message : 'Upload fehlgeschlagen' });
    }
  });

  app.get<{ Params: { id: string } }>('/api/workouts/:id/last', async (req) => lastEntries(db, Number(req.params.id)));

  app.post<{ Body: { sessions?: SessionPayload[] } }>('/api/sessions/sync', async (req, reply) => {
    const list = req.body?.sessions;
    if (!Array.isArray(list)) return reply.code(400).send({ error: 'sessions[] required' });
    for (const s of list) {
      if (!s.uuid || typeof s.workout_id !== 'number' || !s.workout_snapshot || !s.started_at || !Array.isArray(s.entries)) {
        return reply.code(400).send({ error: 'invalid session payload' });
      }
    }
    return syncSessions(db, list);
  });

  if (opts.webDir && existsSync(opts.webDir)) {
    app.register(fastifyStatic, { root: opts.webDir, prefix: '/', wildcard: false });
    app.setNotFoundHandler(async (req, reply) => {
      if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'not found' });
      return reply.type('text/html').sendFile('index.html');
    });
  }
  return app;
}

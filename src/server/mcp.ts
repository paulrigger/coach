// MCP-Server „coach-mcp“ (Phase 3): Streamable HTTP unter /mcp, zustandslos, JSON-Antworten (kein SSE).
// Werkzeuge: lesen (Workouts, Übungen, Geräte, Sessions, Pläne) und anlegen (Workout, Plan) – alles Neue als Entwurf.
// Manuelle Einheiten (Ski, Klettern …) darf der Chat eintragen, korrigieren und löschen. Coach-Trainings: nur Entwürfe,
// Freigabe macht Paul in der App (kein Aktivier- oder Löschwerkzeug dafür).
//
// Zugang:
// - intern (kein X-Forwarded-For, Absender privates Netz/Loopback/Docker): ohne Token, wie der Garmin-MCP auf 127.0.0.1:8000
// - über Caddy (X-Forwarded-For gesetzt): nur mit „Authorization: Bearer $COACH_MCP_TOKEN“ (setzt die OAuth-Vorstufe).
//   Ohne COACH_MCP_TOKEN ist der externe Zugang zu.
import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Db } from './db.ts';
import { listSessions, loadBootstrap, markNoteHandled, updateWorkoutContent, vienna } from './service.ts';
import { createManual, deleteManual, listManual, updateManual } from './manual.ts';
import { MANUAL_KINDS, type ManualInput, type ManualKind } from '../shared/manual.ts';
import { editOf } from '../shared/edit.ts';
import { structureLine } from '../shared/structure.ts';
import { checkTransfer, importTransfer, listPlans } from './transfer.ts';
import { progressRows, summarizeProgress } from './progress.ts';
import { isPrivateIp } from '../shared/where.ts';
import { RULES } from '../shared/rules.ts';

const SERVER = { name: 'coach-mcp', version: '1.0.0' };
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];

type Json = Record<string, unknown>;
interface Tool { name: string; description: string; inputSchema: Json; annotations?: Json; run: (args: Json) => unknown }

const obj = (properties: Json, required: string[] = []): Json => ({ type: 'object', properties, required, additionalProperties: false });
const READ = { readOnlyHint: true, openWorldHint: false };
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

/** Hinweistext zur Grundidee, steht in den Beschreibungen der anlegenden Werkzeuge. */
const RULES_TEXT = 'Alles Neue kommt als Entwurf (draft); Paul übernimmt es in der App. Grundidee: runs_on garmin (Laufen) und free (Ausfahrt) '
  + 'ohne Dauer/Distanz/Zone/Sätze; runs_on smartrow nur mit exaktem Preset im hint; sonst führt Coach selbst durch. '
  + 'Übungen und Geräte per Name; neue Übungen unter exercises mitliefern; Geräte müssen existieren (get_equipment). Format: docs/austauschformat.md.';

export function mcpTools(db: Db): Tool[] {
  const boot = () => loadBootstrap(db);
  return [
    {
      name: 'list_workouts',
      description: 'Workouts mit Status, Kategorie, Ort, Intensität, Dauer, Geräten und wie oft/wann zuletzt trainiert. Optional nach status oder category filtern.',
      inputSchema: obj({
        status: { type: 'string', enum: ['active', 'draft', 'paused'] },
        category: { type: 'string', enum: ['cardio', 'rowing', 'strength', 'kettlebell', 'hyrox', 'bodyweight', 'mobility'] },
      }),
      annotations: READ,
      run: (a) => {
        const b = boot();
        const eq = new Map(b.equipment.map((e) => [e.id, e.name]));
        const stats = new Map((db.prepare(`SELECT workout_id, COUNT(*) AS n, MAX(started_at) AS last, AVG(rpe) AS rpe,
            SUM(CASE WHEN rating = 1 THEN 1 ELSE 0 END) AS up, SUM(CASE WHEN rating = -1 THEN 1 ELSE 0 END) AS down
            FROM sessions WHERE finished_at IS NOT NULL GROUP BY workout_id`).all() as any[]).map((r) => [r.workout_id, r]));
        return b.workouts
          .filter((w) => (!a.status || w.status === a.status) && (!a.category || w.category === a.category))
          .map((w) => {
            const s = stats.get(w.id);
            return {
              name: w.name, status: w.status, category: w.category, format: w.format, location: w.location, intensity: w.intensity,
              est_minutes: w.est_minutes, runs_on: w.runs_on, source: w.source, equipment: w.equipment_ids.map((id) => eq.get(id)),
              items: w.items.length, sessions: s?.n ?? 0, last_done: s?.last ?? null,
              avg_rpe: s?.rpe != null ? Math.round(s.rpe * 10) / 10 : null, thumbs_up: s?.up ?? 0, thumbs_down: s?.down ?? 0,
            };
          });
      },
    },
    {
      name: 'get_workout',
      description: 'Ein Workout mit allen Schritten im Austauschformat (Übungen per Name).',
      inputSchema: obj({ name: { type: 'string' } }, ['name']),
      annotations: READ,
      run: (a) => {
        const b = boot();
        const w = b.workouts.find((x) => x.name.toLocaleLowerCase('de') === String(a.name).trim().toLocaleLowerCase('de'));
        if (!w) throw new ToolError(`Workout „${String(a.name)}“ gibt es nicht.`);
        const ex = new Map(b.exercises.map((e) => [e.id, e.name]));
        return {
          name: w.name, status: w.status, category: w.category, format: w.format, location: w.location, intensity: w.intensity,
          est_minutes: w.est_minutes, rounds: w.rounds, rest_between_rounds_s: w.rest_between_rounds_s, hint: w.hint, runs_on: w.runs_on,
          items: w.items.map((it) => ({
            exercise: it.exercise_id != null ? ex.get(it.exercise_id) ?? null : null, label: it.label, block: it.block, sets: it.sets, reps: it.reps,
            duration_s: it.duration_s, distance_m: it.distance_m, target_weight_kg: it.target_weight_kg, target_zone: it.target_zone, rest_s: it.rest_s, note: it.note,
          })),
        };
      },
    },
    {
      name: 'get_exercises',
      description: 'Übungen mit Ort, Geräten und Stichworten. Standard: nur Übungen aus aktiven oder Entwurf-Workouts (weniger Ballast; '
        + 'vorhandene wiederverwenden). all: true liefert alle, auch ungenutzte. Vor create_exercise hier prüfen.',
      inputSchema: obj({ all: { type: 'boolean', default: false } }),
      annotations: READ,
      run: (a) => {
        const b = boot();
        const eq = new Map(b.equipment.map((e) => [e.id, e.name]));
        const used = new Set((db.prepare(`SELECT DISTINCT wi.exercise_id AS id FROM workout_items wi JOIN workouts w ON w.id = wi.workout_id
          WHERE w.deleted_at IS NULL AND w.status IN ('active', 'draft') AND wi.exercise_id IS NOT NULL`).all() as { id: number }[]).map((r) => r.id));
        const list = a.all === true ? b.exercises : b.exercises.filter((x) => used.has(x.id));
        return list.map((x) => ({ name: x.name, location: x.location, equipment: x.equipment_ids.map((id) => eq.get(id)), summary: x.summary, cues: x.cues }));
      },
    },
    {
      name: 'get_equipment',
      description: 'Geräte mit Art, Standort, aktiv/aus, mitnehmbar und Gewichten. Nur aktive Geräte für neue Workouts verwenden.',
      inputSchema: obj({}),
      annotations: READ,
      run: () => boot().equipment.map((e) => ({ name: e.name, category: e.category, location: e.location, active: e.active, portable: e.portable, weights_kg: e.weights_kg })),
    },
    {
      name: 'get_sessions',
      description: 'Trainingsverlauf der letzten Tage: Workout, Beginn, Dauer, RPE (1–10), Sterne (1–5, wie gut es sich angefühlt hat; null = nicht bewertet), Daumen (up/down), Notiz. '
        + `Als hart gilt RPE ≥ ${RULES.hardRpe} oder Ø-Puls ≥ ${RULES.hardHrAvg ?? '–'}.`,
      inputSchema: obj({
        days: { type: 'integer', minimum: 1, maximum: 365, default: 30 },
        open_notes: { type: 'boolean', description: 'Nur abgeschlossene Einheiten mit Notiz, die noch nicht bearbeitet ist (für den Notizen-Job).' },
      }),
      annotations: READ,
      run: (a) => {
        const days = Number.isInteger(a.days) ? Number(a.days) : 30;
        const since = Date.now() - days * 86_400_000;
        return listSessions(db, 1000)
          .filter((s: any) => Date.parse(s.started_at) >= since)
          .filter((s: any) => !a.open_notes || (s.finished_at && s.note && !s.note_handled_at))
          .map((s: any) => ({
            uuid: s.uuid, workout: s.workout_snapshot?.name ?? null, started_at: s.started_at,
            minutes: s.finished_at ? Math.round((Date.parse(s.finished_at) - Date.parse(s.started_at)) / 60000) : null,
            finished: !!s.finished_at, rpe: s.rpe, rating: s.rating, stars: s.stars ?? null, note: s.note,
            note_handled: !!s.note_handled_at, note_result: s.note_result ?? null,
          }));
      },
    },
    {
      name: 'get_progress',
      description: 'Fortschritt je Übung aus dem Verlauf: pro Trainingstag Sätze, beste und Gesamtwiederholungen, höchstes Gewicht und Zeit, '
        + 'dazu die erste und letzte Sitzung zum Vergleich. Für Monatspläne: Steigerung planen, Ausgangswerte aus den letzten Wochen nehmen. '
        + 'Optional nur eine Übung (exercise, Name wie in get_exercises).',
      inputSchema: obj({
        days: { type: 'integer', minimum: 1, maximum: 365, default: 90 },
        exercise: { type: 'string' },
      }),
      annotations: READ,
      run: (a) => {
        const days = Number.isInteger(a.days) ? Number(a.days) : 90;
        const since = new Date(Date.now() - days * 86_400_000).toISOString();
        const all = summarizeProgress(progressRows(db, since));
        const want = typeof a.exercise === 'string' ? a.exercise.trim().toLowerCase() : null;
        return want ? all.filter((e) => e.exercise.toLowerCase() === want) : all;
      },
    },
    {
      name: 'get_plans',
      description: 'Pläne (z. B. Studio-Monatsplan) mit Zeitraum, Status und Workouts.',
      inputSchema: obj({}),
      annotations: READ,
      run: () => listPlans(db).map((p) => ({ name: p.name, status: p.status, valid_from: p.valid_from, valid_to: p.valid_to, workouts: p.workouts.map((w) => w.name) })),
    },
    {
      name: 'check_import',
      description: 'Prüft ein Paket (exercises/workouts/plans) ohne zu speichern. Liefert Fehler und Hinweise. ' + RULES_TEXT,
      inputSchema: obj({ payload: { type: 'object' } }, ['payload']),
      annotations: READ,
      run: (a) => {
        const r = checkTransfer(db, a.payload);
        return { ok: r.ok, errors: r.errors, warnings: r.warnings, summary: r.summary };
      },
    },
    {
      name: 'create_exercise',
      description: 'Legt eine neue Übung an (Name, Ort, Geräte per Name, Stichworte). Übungen haben keinen Entwurfsstatus: sie sind sofort '
        + 'in der Übungsliste, werden aber erst in einem Workout benutzt, das als Entwurf liegt. Vorhandene Namen werden abgelehnt. '
        + 'Geräte müssen existieren (get_equipment).',
      inputSchema: obj({
        name: { type: 'string' },
        location: { type: 'string', enum: ['gym', 'home', 'away', 'any'] },
        equipment: { type: 'array', items: { type: 'string' } },
        unilateral: { type: 'boolean' },
        cues: { type: 'array', items: { type: 'string' } },
        mistakes: { type: 'array', items: { type: 'string' } },
        summary: { type: 'string' },
      }, ['name', 'location']),
      annotations: WRITE,
      run: (a) => {
        // Der Import ließe eine vorhandene Übung unverändert stehen; hier soll Claude das ausdrücklich erfahren.
        const want = String(a.name ?? '').trim().toLowerCase();
        if (boot().exercises.some((x) => x.name.trim().toLowerCase() === want)) throw new ToolError(`Nicht gespeichert:\n- Eine Übung „${a.name}“ gibt es schon.`);
        return importOrThrow(db, { version: 1, exercises: [a], workouts: [] });
      },
    },
    {
      name: 'create_workout',
      description: 'Legt ein Workout als Entwurf an, optional mit neuen Übungen. ' + RULES_TEXT,
      inputSchema: obj({ workout: { type: 'object' }, exercises: { type: 'array', items: { type: 'object' } } }, ['workout']),
      annotations: WRITE,
      run: (a) => importOrThrow(db, { version: 1, exercises: a.exercises ?? [], workouts: [a.workout] }),
    },
    {
      name: 'create_plan',
      description: 'Legt einen Plan (z. B. Studio-Monatsplan aus einem Foto) als Entwurf an. Die Workouts des Plans können vorhanden sein oder '
        + 'unter workouts mitkommen, neue Übungen unter exercises. ' + RULES_TEXT,
      inputSchema: obj({
        plan: { type: 'object' },
        workouts: { type: 'array', items: { type: 'object' } },
        exercises: { type: 'array', items: { type: 'object' } },
      }, ['plan']),
      annotations: WRITE,
      run: (a) => importOrThrow(db, { version: 1, exercises: a.exercises ?? [], workouts: a.workouts ?? [], plans: [a.plan] }),
    },
    {
      name: 'update_workout',
      description: 'Ändert ein bestehendes Workout (z. B. aus Pauls Trainingsnotizen): neuer Name, Runden, Rundenpause und/oder die komplette '
        + 'Übungsliste im Format von get_workout (Übungen per Name; erst get_workout lesen, dann die ganze Liste geändert zurückgeben). '
        + 'Gleiche Prüfung wie der Editor in der App; Workouts, die auf dem Gerät laufen (Garmin, Ausfahrt, SmartRow), sind gesperrt. '
        + 'Status, Löschen und Verlauf bleiben unberührt. Nur ändern, was die Notiz klar verlangt.',
      inputSchema: obj({
        name: { type: 'string', description: 'Aktueller Name des Workouts' },
        new_name: { type: 'string' },
        rounds: { type: 'integer', minimum: 1, maximum: 20 },
        rest_between_rounds_s: { type: 'integer', minimum: 0, maximum: 900 },
        items: { type: 'array', items: { type: 'object' } },
      }, ['name']),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      run: (a) => {
        const b = boot();
        const w = b.workouts.find((x) => x.name.toLocaleLowerCase('de') === String(a.name).trim().toLocaleLowerCase('de'));
        if (!w) throw new ToolError(`Workout „${String(a.name)}“ gibt es nicht.`);
        const e = editOf(w);
        if (typeof a.new_name === 'string') e.name = a.new_name;
        if (a.rounds !== undefined) e.rounds = Number(a.rounds);
        if (a.rest_between_rounds_s !== undefined) e.rest_between_rounds_s = Number(a.rest_between_rounds_s) || null;
        if (Array.isArray(a.items)) {
          const byName = new Map(b.exercises.map((x) => [x.name.toLocaleLowerCase('de'), x.id]));
          const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v));
          e.items = (a.items as Json[]).map((it, i) => {
            const exName = typeof it.exercise === 'string' ? it.exercise.trim() : '';
            const exercise_id = exName ? byName.get(exName.toLocaleLowerCase('de')) : null;
            if (exName && exercise_id === undefined) throw new ToolError(`Übung ${i + 1}: „${exName}“ gibt es nicht (get_exercises, sonst create_exercise).`);
            return {
              exercise_id: exercise_id ?? null, label: typeof it.label === 'string' ? it.label : null, block: typeof it.block === 'string' ? it.block : 'A',
              sets: num(it.sets), reps: num(it.reps), duration_s: num(it.duration_s), distance_m: num(it.distance_m),
              target_weight_kg: num(it.target_weight_kg), target_zone: typeof it.target_zone === 'string' ? it.target_zone : null,
              rest_s: num(it.rest_s), note: typeof it.note === 'string' ? it.note : null,
            };
          });
        }
        const r = updateWorkoutContent(db, w.id, e);
        if (!r.ok) throw new ToolError(`Nicht gespeichert:\n- ${r.errors.join('\n- ')}`);
        const after = boot().workouts.find((x) => x.id === w.id)!;
        return { ok: true, name: after.name, est_minutes: after.est_minutes, before: structureLine(w), after: structureLine(after) };
      },
    },
    {
      name: 'mark_note_handled',
      description: 'Markiert die Notiz einer Einheit als bearbeitet (Notizen-Job), damit sie nicht noch einmal umgesetzt wird. '
        + 'result: ein kurzer Satz für Paul, was daraus wurde (z. B. „King Leonidas: Rundenpause 2:00 → 1:45“ oder „Nichts geändert: nur Kommentar“). '
        + 'Paul sieht ihn im Verlauf.',
      inputSchema: obj({ uuid: { type: 'string' }, result: { type: 'string', maxLength: 300 } }, ['uuid', 'result']),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      run: (a) => {
        if (!String(a.result ?? '').trim()) throw new ToolError('result fehlt');
        if (!markNoteHandled(db, String(a.uuid), String(a.result))) throw new ToolError('Keine Einheit mit Notiz unter dieser uuid.');
        return { ok: true };
      },
    },
    {
      name: 'list_activities',
      description: 'Manuell erfasste Einheiten der letzten Tage (Ski, Klettern, Wandern, Sonstiges), jüngste zuerst. Mit id für update_activity/delete_activity.',
      inputSchema: obj({ days: { type: 'integer', minimum: 1, maximum: 365, description: 'Standard 60' } }),
      annotations: READ,
      run: (a) => listManual(db, Number(a.days) || 60),
    },
    {
      name: 'log_activity',
      description: 'Trägt eine Einheit ein, die nicht auf der Uhr läuft (z. B. Skifahren, Klettern). Sie erscheint sofort in Heute und Verlauf '
        + 'und fließt in die Empfehlungen ein (Belastung nach rpe). Ohne date = heute (Wiener Tag). Lücken im Verlauf damit schließen.',
      inputSchema: obj({
        date: { type: 'string', description: 'YYYY-MM-DD (Wiener Tag), Standard heute' },
        kind: { type: 'string', enum: [...MANUAL_KINDS] },
        minutes: { type: 'integer', minimum: 1, maximum: 1440 },
        rpe: { type: 'integer', minimum: 1, maximum: 10, description: 'Anstrengung 1–10 (gefühlt); weglassen, wenn unbekannt' },
        note: { type: 'string', maxLength: 300 },
      }, ['kind', 'minutes']),
      annotations: WRITE,
      run: (a) => {
        const r = createManual(db, {
          date: a.date === undefined ? vienna() : String(a.date),
          kind: a.kind as ManualKind,
          minutes: a.minutes as number,
          rpe: a.rpe === undefined ? null : (a.rpe as number),
          note: a.note === undefined ? null : String(a.note),
        });
        if (!r.ok) throw new ToolError(`Nicht gespeichert:\n- ${r.errors.join('\n- ')}`);
        return { ok: true, id: r.id };
      },
    },
    {
      name: 'update_activity',
      description: 'Korrigiert eine manuell erfasste Einheit: nur die angegebenen Felder ändern. rpe: null entfernt die Anstrengung. '
        + 'Gilt nur für manuelle Einheiten (id aus list_activities), nicht für Coach-Trainings.',
      inputSchema: obj({
        id: { type: 'integer' },
        date: { type: 'string', description: 'YYYY-MM-DD' },
        kind: { type: 'string', enum: [...MANUAL_KINDS] },
        minutes: { type: 'integer', minimum: 1, maximum: 1440 },
        rpe: { type: ['integer', 'null'], minimum: 1, maximum: 10 },
        note: { type: ['string', 'null'], maxLength: 300 },
      }, ['id']),
      annotations: WRITE,
      run: (a) => {
        const patch: Partial<ManualInput> = {};
        if (a.date !== undefined) patch.date = String(a.date);
        if (a.kind !== undefined) patch.kind = a.kind as ManualKind;
        if (a.minutes !== undefined) patch.minutes = a.minutes as number;
        if (a.rpe !== undefined) patch.rpe = a.rpe as number | null;
        if (a.note !== undefined) patch.note = a.note === null ? null : String(a.note);
        const r = updateManual(db, Number(a.id), patch);
        if (!r.ok) throw new ToolError(r.errors.join('\n'));
        return { ok: true, id: Number(a.id) };
      },
    },
    {
      name: 'delete_activity',
      description: 'Löscht eine manuell erfasste Einheit (Fehleintrag). Nur manuelle Einheiten, keine Coach-Trainings.',
      inputSchema: obj({ id: { type: 'integer' } }, ['id']),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
      run: (a) => {
        if (!deleteManual(db, Number(a.id))) throw new ToolError('Keine manuelle Einheit mit dieser ID.');
        return { ok: true };
      },
    },
  ];
}

class ToolError extends Error {}

function importOrThrow(db: Db, payload: unknown) {
  const r = importTransfer(db, payload, 'claude');
  if (!r.ok) throw new ToolError(`Nicht gespeichert:\n- ${r.errors.join('\n- ')}`);
  return { saved_as: 'draft', created: r.created, summary: r.summary, warnings: r.warnings, next: 'Paul übernimmt die Entwürfe in der App unter Workouts.' };
}

/**
 * Geheimer Pfad wie beim Garmin-MCP (COACH_MCP_PFAD): /<pfad>/mcp ist der Zugang für Claude über Caddy.
 * Ungültige Werte (zu kurz, Sonderzeichen) schalten den Pfad ab, statt ihn schwach zu öffnen.
 */
export function mcpSecretPath(value = process.env.COACH_MCP_PFAD): string | null {
  const p = (value ?? '').trim();
  if (!p) return null;
  if (p.length < 32 || !/^[A-Za-z0-9_-]+$/.test(p)) {
    console.warn('COACH_MCP_PFAD ignoriert: mindestens 32 Zeichen, nur A–Z, a–z, 0–9, - und _');
    return null;
  }
  return p;
}

/**
 * Zugang prüfen. Intern (ohne Proxy) ohne Token. Über den geheimen Pfad: freigeschaltet.
 * Über den Proxy auf /mcp: nur mit Bearer-Token.
 */
export function mcpAccess(req: FastifyRequest, token = process.env.COACH_MCP_TOKEN, viaSecretPath = false): 'ok' | 'unauthorized' | 'closed' {
  if (viaSecretPath) return 'ok';
  const viaProxy = req.headers['x-forwarded-for'] !== undefined;
  if (!viaProxy && isPrivateIp(req.ip)) return 'ok';
  if (!token) return 'closed';
  const got = String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
  const h = (s: string) => createHash('sha256').update(s).digest();
  return got && timingSafeEqual(h(got), h(token)) ? 'ok' : 'unauthorized';
}

const rpcError = (id: unknown, code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

export function handleRpc(tools: Tool[], msg: any): Json | null {
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return rpcError(msg?.id, -32600, 'Invalid Request');
  const isNotification = msg.id === undefined || msg.id === null;
  const ok = (result: unknown) => ({ jsonrpc: '2.0', id: msg.id, result });
  switch (msg.method) {
    case 'initialize': {
      const asked = msg.params?.protocolVersion;
      return ok({
        protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER,
        instructions: 'Coach: Pauls Trainings-App. Lesen ist frei; create_workout/create_plan legen Entwürfe an, die Paul in der App übernimmt. '
          + 'Vor dem Anlegen get_equipment und get_exercises nutzen und mit check_import prüfen. ' + RULES_TEXT,
      });
    }
    case 'ping': return ok({});
    case 'tools/list':
      return ok({ tools: tools.map(({ name, description, inputSchema, annotations }) => ({ name, description, inputSchema, annotations })) });
    case 'tools/call': {
      const tool = tools.find((t) => t.name === msg.params?.name);
      if (!tool) return rpcError(msg.id, -32602, `Unknown tool: ${String(msg.params?.name)}`);
      try {
        const data = tool.run((msg.params?.arguments ?? {}) as Json);
        return ok({ content: [{ type: 'text', text: JSON.stringify(data, null, 1) }], structuredContent: Array.isArray(data) ? { items: data } : data, isError: false });
      } catch (e) {
        const text = e instanceof ToolError ? e.message : `Fehler: ${(e as Error).message}`;
        return ok({ content: [{ type: 'text', text }], isError: true });
      }
    }
    default:
      if (isNotification) return null; // notifications/initialized u. a.: keine Antwort
      return rpcError(msg.id, -32601, `Method not found: ${msg.method}`);
  }
}

export function registerMcp(app: FastifyInstance, db: Db) {
  const tools = mcpTools(db);
  const secret = mcpSecretPath();
  // Routen: /mcp (intern, oder über Caddy mit Bearer) und, falls gesetzt, /<geheimer Pfad>/mcp (über Caddy).
  const routes: { path: string; viaSecret: boolean }[] = [{ path: '/mcp', viaSecret: false }];
  if (secret) routes.push({ path: `/${secret}/mcp`, viaSecret: true });
  for (const { path, viaSecret } of routes) {
    const guard = (req: FastifyRequest, reply: FastifyReply) => {
      const a = mcpAccess(req, undefined, viaSecret);
      if (a === 'ok') return true;
      reply.code(a === 'closed' ? 403 : 401).header('Cache-Control', 'no-store')
        .header('WWW-Authenticate', 'Bearer realm="coach-mcp"')
        .send({ error: a === 'closed' ? 'MCP von außen nicht freigeschaltet (COACH_MCP_TOKEN fehlt)' : 'unauthorized' });
      return false;
    };
    app.post(path, async (req, reply) => {
      if (!guard(req, reply)) return reply;
      reply.header('Cache-Control', 'no-store');
      const body = req.body as unknown;
      if (Array.isArray(body)) {
        const out = body.map((m) => handleRpc(tools, m)).filter(Boolean);
        return out.length ? out : reply.code(202).send();
      }
      const res = handleRpc(tools, body);
      return res ?? reply.code(202).send();
    });
    // Kein SSE-Stream und keine Sitzungen: GET/DELETE nicht unterstützt (laut Spezifikation 405).
    app.get(path, async (req, reply) => (guard(req, reply) ? reply.code(405).header('Allow', 'POST').send() : reply));
    app.delete(path, async (req, reply) => (guard(req, reply) ? reply.code(405).header('Allow', 'POST').send() : reply));
  }
}

import type { Workout } from '../shared/types.ts';

// Minimaler MyWhoosh-Uploader: nur Anmelden und eine Radeinheit hochladen.
// Inoffiziell (kein öffentliches API). Keine Lösch-, Registrierungs- oder Profil-Funktionen.
// Zugangsdaten kommen als Parameter: aus den Einstellungen (SQLite) oder der .env (MYWHOOSH_USERNAME/PASSWORD).
// Nie im Repo, nie im Log, nie in einer Antwort an den Client.

export interface MyWhooshCreds { username: string; password: string }

const LOGIN_URL = 'https://services.mywhoosh.com/http-service/api/login';
const UPLOAD_URL = 'https://coaching.mywhoosh.com/api/v2/client/custom-workout-upload';
const TIMEOUT_MS = 30_000;
const USER_AGENT = 'coach/1.0';

/** Zone → Leistung als Vielfaches der FTP (MyWhoosh rechnet mit der FTP aus dem Profil). */
export const ZONE_POWER: Record<string, number> = { Z1: 0.5, Z2: 0.7, Z3: 0.85, Z4: 0.95, Z5: 1.1 };
const RECOVERY_POWER = 0.5;
const WARMUP_S = 300;
const COOLDOWN_S = 300;
/** Feste Basis für Workout-IDs, damit ein erneuter Upload dasselbe Workout aktualisiert. */
const ID_BASE = 976_000_000;

export interface MyWhooshStep {
  Id: number;
  Pace: number;
  IntervalId: number;
  WorkoutMessage: never[];
  Rpm: number;
  StepType: 'E_Normal' | 'E_WarmUp' | 'E_CoolDown';
  Power: number;
  StartPower: number;
  EndPower: number;
  Time: number;
  IsManualGrade: boolean;
  ManualGradeValue: number;
  ShowAveragePower: boolean;
  FlatRoad: number;
}

/** Schritte aus den Übungen bauen. Nur Positionen mit Zone und Dauer lassen sich übersetzen; der Rest wird gemeldet. */
export function toSteps(w: Workout): { steps: MyWhooshStep[]; problems: string[] } {
  const problems: string[] = [];
  const body: Omit<MyWhooshStep, 'Id'>[] = [];
  let interval = 0;

  for (const it of [...w.items].sort((a, b) => a.position - b.position)) {
    const name = it.label ?? `Position ${it.position}`;
    const power = it.target_zone ? ZONE_POWER[it.target_zone] : undefined;
    if (power === undefined || !it.duration_s) {
      problems.push(name);
      continue;
    }
    const sets = Math.max(1, it.sets ?? 1);
    const rest = it.rest_s ?? 0;
    const groupId = sets > 1 ? ++interval : 0;
    for (let s = 1; s <= sets; s++) {
      body.push(step('E_Normal', groupId, power, it.duration_s));
      if (s < sets && rest > 0) body.push(step('E_Normal', groupId, RECOVERY_POWER, rest));
    }
  }

  if (body.length === 0) return { steps: [], problems };
  const all = [
    step('E_WarmUp', 0, 0, WARMUP_S, 0.5, 0.7),
    ...body,
    step('E_CoolDown', 0, 0, COOLDOWN_S, 0.7, 0.5),
  ];
  return { steps: all.map((s, i) => ({ ...s, Id: i + 1 })), problems };
}

function step(type: MyWhooshStep['StepType'], intervalId: number, power: number, time: number, startPower = 0, endPower = 0): Omit<MyWhooshStep, 'Id'> {
  return {
    Pace: 1, IntervalId: intervalId, WorkoutMessage: [], Rpm: 0, StepType: type,
    Power: power, StartPower: startPower, EndPower: endPower, Time: time,
    IsManualGrade: false, ManualGradeValue: 0, ShowAveragePower: false, FlatRoad: 0,
  };
}

/** Vollständiger Upload-Körper für ein Workout. Ohne Schritte keine Nutzlast. */
export function buildPayload(whooshId: string, w: Workout): { payload: unknown | null; problems: string[]; time: number } {
  const { steps, problems } = toSteps(w);
  if (steps.length === 0 || problems.length > 0) return { payload: null, problems, time: 0 };
  const time = steps.reduce((sum, s) => sum + s.Time, 0);
  const stepsById: Record<string, MyWhooshStep> = {};
  for (const s of steps) stepsById[String(s.Id)] = s;
  const workout = {
    Id: ID_BASE + w.id,
    Name: w.name,
    Description: 'Coach',
    Mode: 'E_Ride',
    ERGMode: 'E_OFF',
    IsRecovery: false,
    IsIntervals: steps.some((s) => s.IntervalId > 0),
    FTPMode: 'E_NoFTP',
    IsTT: false,
    IsTSS: false,
    IsIF: false,
    FTPMultiplier: 0,
    StressPoint: 0,
    Time: time,
    CustomTagDescription: '',
    CategoryId: 1,
    SubcategoryId: 0,
    Type: 'E_Custom',
    DisplayType: 'E_byWatts',
    StepCount: steps.length,
    IsFavorite: false,
    CompletedCount: 0,
    WorkoutStepsArray: steps,
    WorkoutSteps: stepsById,
    WorkoutstepsTMap: [],
    WokoutAssociationId: 0,
    AuthorName: 'Coach',
    TSS: 0,
    IF: 0,
    KJ: 0,
    IsVODAvailable: false,
  };
  return { payload: { UserId: whooshId, WorkoutsData: [workout] }, problems, time };
}

// ---------- Netzwerk ----------

interface Session { user: string; accessToken: string; whooshId: string; expiresAt: number }
let session: Session | null = null;

/** Nur Radeinheiten (Kickr, Gravel, MTB) gehen an MyWhoosh – Rudern & Co. nicht, auch wenn sie Zonen tragen. */
export const isBikeWorkout = (w: Workout, bikeIds: Set<number>) =>
  w.category === 'cardio' && w.runs_on !== 'free' && w.runs_on !== 'garmin' && w.equipment_ids.some((id) => bikeIds.has(id));

export const mywhooshConfigured = (creds: MyWhooshCreds | null) => !!creds;

/** Nach Änderung der Zugangsdaten: gemerkte Anmeldung verwerfen. */
export function forgetMyWhooshSession() { session = null; }

async function login(creds: MyWhooshCreds): Promise<Session> {
  const res = await fetch(LOGIN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': USER_AGENT },
    body: JSON.stringify({
      Username: creds.username,
      Password: creds.password,
      Platform: 'Android',
      Action: 1001,
      CorrelationId: crypto.randomUUID(),
      DeviceId: crypto.randomUUID(),
      Authorization: '',
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, any>;
  if (!res.ok || !data.Success) throw new Error(`MyWhoosh-Anmeldung fehlgeschlagen (HTTP ${res.status})`);
  // Token gilt nicht ewig: nach 1 h neu anmelden.
  return { user: creds.username, accessToken: data.AccessToken, whooshId: String(data.WhooshId), expiresAt: Date.now() + 3600_000 };
}

/** Nur prüfen, ob die Anmeldung klappt (Einstellungen → „Prüfen“). Fehlertext ohne Zugangsdaten. */
export async function testMyWhooshLogin(creds: MyWhooshCreds): Promise<void> {
  await login(creds);
}

async function currentSession(creds: MyWhooshCreds): Promise<Session> {
  if (!session || session.user !== creds.username || session.expiresAt < Date.now()) session = await login(creds);
  return session;
}

/** Hochladen. Bei 401 einmal neu anmelden. */
export async function uploadToMyWhoosh(w: Workout, creds: MyWhooshCreds): Promise<{ ok: true; response: unknown }> {
  const build = (s: Session) => buildPayload(s.whooshId, w);
  let s = await currentSession(creds);
  let { payload, problems } = build(s);
  if (!payload) throw new Error(`Nicht übersetzbar: ${problems.join(', ') || 'keine Schritte'}`);

  const send = (sess: Session) => fetch(UPLOAD_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': USER_AGENT, Authorization: `Bearer ${sess.accessToken}` },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  let res = await send(s);
  if (res.status === 401) {
    session = null;
    s = await currentSession(creds);
    ({ payload } = build(s));
    res = await send(s);
  }
  const text = await res.text();
  if (!res.ok) throw new Error(`MyWhoosh-Upload fehlgeschlagen (HTTP ${res.status})`);
  let response: unknown = text;
  try { response = JSON.parse(text); } catch { /* Text lassen */ }
  return { ok: true, response };
}

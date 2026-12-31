// Netzwerkzugriff mit Offline-Cache. Antwort 401 → Login-Maske.
import type { Bootstrap, DayLocation, LoadFocus, SessionPayload, Workout } from '../../../src/shared/types.ts';
import type { SessionDetail } from '../../../src/shared/detail.ts';
import type { ManualKind } from '../../../src/shared/manual.ts';
import type { OutdoorVerdict, WeatherNow } from '../../../src/shared/weather.ts';
import { kv } from './idb.ts';

export class AuthError extends Error {}
export class OfflineError extends Error {}

export interface GarminActivity { id: string; type: string | null; label: string; name: string | null; started_at: string; duration_s: number | null; avg_hr: number | null; hard: boolean }
export interface ImportCheck { ok: boolean; errors: string[]; warnings: string[]; summary?: { newExercises: string[]; workouts: string[]; plans: string[] } }
export interface PlanItemView {
  position: number; block: string; exercise: string | null; label: string | null; sets: number | null; reps: number | null;
  duration_s: number | null; distance_m: number | null; rest_s: number | null; target_zone: string | null;
}
export interface PlanView { id: number; name: string; valid_from: string | null; valid_to: string | null; status: string;
  workouts: { id: number; name: string; status: string; items: PlanItemView[] }[] }

export interface WeatherPlace { name: string; lat: number; lon: number; source: 'setting' | 'env' | 'default' }
export interface GeoResult { name: string; detail: string; lat: number; lon: number }
/** MyWhoosh-Zugang: nur Anzeige, das Passwort kommt nie vom Server zurück. */
export interface MyWhooshStatus { configured: boolean; source: 'setting' | 'env' | null; username: string | null }

export interface WeatherInfo {
  configured: boolean;
  place: WeatherPlace;
  data: WeatherNow | null;
  outdoor: OutdoorVerdict;
}

export interface Suggestion {
  date: string;
  location: DayLocation;
  level: 'pause' | 'easy' | 'moderate' | 'hard';
  reason: string;
  garmin: { available: boolean; ageH: number | null; stale: boolean; readiness: number | null; sleepScore: number | null; recoveryTimeH: number | null; load: LoadFocus[] | null };
  flags: string[];
  cards: {
    id: number; category: string; intensity: 'easy' | 'moderate' | 'hard'; highlighted: boolean; tooHard: boolean;
    workout: Workout | null;
  }[];
  cached?: boolean;
  /** Heute erledigte Coach-Trainings (neueste zuerst). */
  done?: DoneToday[];
}

export interface DoneToday {
  uuid: string; workout_id: number; name: string; category: string; intensity: string;
  started_at: string; finished_at: string; minutes: number; rpe: number | null; stars: number | null;
  withWatch: boolean; avg_hr: number | null; hard: boolean;
  watch: 'linked' | 'pending' | 'none' | 'manual';
}
/** Manuell erfasste Einheit (Ski, Klettern …), auch über den Coach-Chat angelegt. */
export interface ManualRow { id: number; date: string; kind: ManualKind; minutes: number; rpe: number | null; note: string | null }

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
    });
  } catch {
    throw new OfflineError('offline');
  }
  if (res.status === 401) throw new AuthError('login');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  authStatus: () => call<{ required: boolean; ok: boolean }>('GET', '/api/auth'),
  login: (password: string) => call<{ ok: true }>('POST', '/api/login', { password }),
  logout: () => call<{ ok: true }>('POST', '/api/logout'),

  /** Immer frisch aus dem Netz, sonst letzter Stand vom Gerät. */
  async bootstrap(): Promise<Bootstrap & { cached: boolean }> {
    try {
      const b = await call<Bootstrap>('GET', '/api/bootstrap');
      await kv.set('bootstrap', b);
      return { ...b, cached: false };
    } catch (e) {
      if (e instanceof OfflineError) {
        const b = await kv.get<Bootstrap>('bootstrap');
        if (b) return { ...b, cached: true };
      }
      throw e;
    }
  },

  async weather(fresh = false): Promise<WeatherInfo> {
    return call<WeatherInfo>('GET', `/api/weather${fresh ? '?fresh=1' : ''}`);
  },

  async suggestions(location: DayLocation, reroll = false, carry: number[] = []): Promise<Suggestion> {
    const key = `suggestions:${location}`;
    try {
      // Serverseitiges Tages-Cache-Flag ist kein Offline-Hinweis: nur das Gerät setzt cached bei Offline.
      const q = `location=${location}${reroll ? '&reroll=1' : ''}${carry.length ? `&carry=${carry.join(',')}` : ''}`;
      const s = { ...(await call<Suggestion>('GET', `/api/suggestions?${q}`)), cached: false };
      await kv.set(key, s);
      return s;
    } catch (e) {
      if (e instanceof OfflineError) {
        const s = await kv.get<Suggestion>(key);
        if (s) return { ...s, cached: true };
      }
      throw e;
    }
  },

  where: () => call<{ home: boolean }>('GET', '/api/where'),
  settings: () => call<{ weatherPlace: WeatherPlace }>('GET', '/api/settings'),
  setWeatherPlace: (p: { name: string; lat: number; lon: number }) => call<{ weatherPlace: WeatherPlace }>('PUT', '/api/settings/weather-place', p),
  myWhoosh: () => call<MyWhooshStatus>('GET', '/api/settings/mywhoosh'),
  setMyWhoosh: (c: { username: string; password: string }) => call<MyWhooshStatus>('PUT', '/api/settings/mywhoosh', c),
  testMyWhoosh: () => call<{ ok: true }>('POST', '/api/settings/mywhoosh/test'),
  geocode: (q: string) => call<{ results: GeoResult[] }>('GET', `/api/geocode?q=${encodeURIComponent(q)}`),

  exportAll: () => call<Record<string, unknown>>('GET', '/api/export'),
  importPreview: (payload: unknown) => call<ImportCheck>('POST', '/api/import/preview', { payload }),
  importSave: (payload: unknown) => call<ImportCheck & { created: { exercises: number; workouts: number; plans: number } }>('POST', '/api/import', { payload }),
  plans: () => call<PlanView[]>('GET', '/api/plans'),
  setPlanStatus: (id: number, status: 'active' | 'paused') => call<{ ok: true }>('PUT', `/api/plans/${id}`, { status }),

  syncSessions: (sessions: SessionPayload[]) => call<{ sessions: number; entries: number }>('POST', '/api/sessions/sync', { sessions }),
  listServerSessions: () => call<{ uuid: string; workout_snapshot: Workout; started_at: string; finished_at: string | null; rpe: number | null; rating: 'up' | 'down' | null; stars: number | null; avg_hr?: number | null; note?: string | null; note_result?: string | null }[]>('GET', '/api/sessions'),
  activities: (days = 60) => call<GarminActivity[]>('GET', `/api/activities?days=${days}`),

  saveEquipment: (id: number, body: Record<string, unknown>) => call<{ ok: true }>('PUT', `/api/equipment/${id}`, body),
  addEquipment: (body: { name: string; category?: string; location: string; weights_kg: number[] }) => call<{ id: number }>('POST', '/api/equipment', body),
  mywhooshUpload: (id: number) => call<{ ok: true; response: unknown }>('POST', `/api/workouts/${id}/mywhoosh`),
  saveExercise: (id: number, body: Record<string, unknown>) => call<{ ok: true }>('PUT', `/api/exercises/${id}`, body),
  setWorkoutStatus: (id: number, status: 'draft' | 'active' | 'paused') => call<{ ok: true }>('PUT', `/api/workouts/${id}`, { status }),
  saveWorkoutContent: (id: number, edit: unknown) => call<{ ok: true; workout: Workout }>('PUT', `/api/workouts/${id}/content`, edit),
  deleteWorkout: (id: number) => call<{ ok: true }>('DELETE', `/api/workouts/${id}`),
  deleteSession: (uuid: string) => call<{ ok: true }>('DELETE', `/api/sessions/${uuid}`),
  sessionDetail: (uuid: string) => call<SessionDetail>('GET', `/api/sessions/${uuid}/detail`),
  manual: (days = 60) => call<ManualRow[]>('GET', `/api/manual?days=${days}`),
  garminRefresh: () => call<{ status: 'off' | 'fresh' | 'backoff' | 'ok'; date?: string; activities?: number; matched?: number }>('POST', '/api/garmin/refresh'),
};

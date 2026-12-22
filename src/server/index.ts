import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';
import { openDb } from './db.ts';
import { authConfig } from './auth.ts';
import { buildApp } from './app.ts';
import { garminEnabled, refreshGarmin } from './garmin.ts';

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = resolve(process.env.DATA_DIR ?? join(here, '../../data'));
mkdirSync(dataDir, { recursive: true });
// Demo-Modus (DEMO=1): eigene, fiktive Datenbank, bei jedem Start neu aufgebaut. Kein Garmin, kein Login.
const demo = process.env.DEMO === '1';
if (demo) {
  for (const f of ['coach.db', 'coach.db-wal', 'coach.db-shm']) rmSync(join(dataDir, f), { force: true });
  console.log('DEMO-Modus: fiktive Startdaten, zurückgesetzt beim Start');
}
const db = openDb(join(dataDir, 'coach.db'));
const auth = authConfig();
const app = buildApp(db, { auth, webDir: resolve(here, '../web'), logger: true });

// Garmin: Cache alle 30 min (Morgens ist der erste Lauf nach dem Aufwachen fällig). Fehler stoppen die App nicht.
if (garminEnabled() && !demo) {
  const tick = () => refreshGarmin(db).then((r) => r.status === 'ok' && console.log('garmin', r.date, r.activities, 'Aktivitäten,', r.matched, 'zugeordnet'))
    .catch((e) => console.error('garmin:', e.message));
  tick();
  setInterval(tick, 30 * 60_000).unref();
}

const port = Number(process.env.PORT ?? 8094);
const host = process.env.HOST ?? '0.0.0.0';
app.listen({ port, host }).then(() => console.log(`coach listening on ${host}:${port}, auth ${auth ? 'on' : 'off'}`));

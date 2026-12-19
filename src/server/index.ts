import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { mkdirSync } from 'node:fs';
import { openDb } from './db.ts';
import { authConfig } from './auth.ts';
import { buildApp } from './app.ts';

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = resolve(process.env.DATA_DIR ?? join(here, '../../data'));
mkdirSync(dataDir, { recursive: true });
const db = openDb(join(dataDir, 'coach.db'));
const auth = authConfig();
const app = buildApp(db, { auth, webDir: resolve(here, '../web'), logger: true });

const port = Number(process.env.PORT ?? 8094);
const host = process.env.HOST ?? '0.0.0.0';
app.listen({ port, host }).then(() => console.log(`coach listening on ${host}:${port}, auth ${auth ? 'on' : 'off'}`));

// Alle README-Screenshots neu erzeugen (iPhone 390 × 844, @2x) nach docs/screenshots/.
// Startet einen eigenen Testserver (leere Datenbank, Beispieldaten, simuliertes Wetter), fährt die Abläufe im Browser ab, beendet alles.
//
//   npm run build
//   npm i --no-save playwright-core          # einmalig, ohne Browser-Download
//   CHROMIUM=/usr/bin/chromium node scripts/screenshots.mjs
//
// Regel: Nach jeder sichtbaren UI-Änderung laufen lassen und die Bilder mit committen (README → Screenshots).
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const ROOT = resolve(import.meta.dirname, '..');
const OUT = join(ROOT, 'docs', 'screenshots');
const PORT = Number(process.env.PORT ?? 8097);
const URL = `http://127.0.0.1:${PORT}/`;
const { chromium } = createRequire(join(ROOT, 'package.json'))('playwright-core');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const data = mkdtempSync(join(tmpdir(), 'coach-shots-'));
const server = spawn(process.execPath, ['--import', join(ROOT, 'scripts', 'screenshot-mock.mjs'), join(ROOT, 'dist', 'server', 'index.js')], {
  env: { ...process.env, PORT: String(PORT), DATA_DIR: data, GARMIN: '0', AUTH_PASSWORD: '', COACH_MCP_TOKEN: '' },
  stdio: ['ignore', 'ignore', 'inherit'],
});
const stop = () => { server.kill(); rmSync(data, { recursive: true, force: true }); };

async function waitUp() {
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(`${URL}api/health`)).ok) return; } catch { /* startet noch */ }
    await sleep(200);
  }
  throw new Error('Testserver startet nicht');
}

/** Beispieldaten: Uhr-Aktivitäten nach dem Muster echter Garmin-Daten und einige Coach-Trainings im laufenden Monat. */
function seed() {
  const db = new DatabaseSync(join(data, 'coach.db'));
  const day = (d) => { const t = new Date(Date.now() - d * 86_400_000); return t.toISOString().slice(0, 10); };
  const ins = db.prepare("INSERT INTO garmin_activities (id, type, name, start, duration_s, avg_hr, max_hr, raw_json) VALUES (?, ?, ?, ?, ?, ?, NULL, '{}')");
  [
    [0, 'cycling', 'Lustenau Radfahren', '07:35:43', 1553, 135], [1, 'running', 'Scheidegg Laufen', '09:10:00', 3120, 152],
    [2, 'road_biking', 'Au Rennradfahren', '10:05:00', 7300, 141], [3, 'other', 'Fitness Training', '17:42:18', 2379, 151],
    [5, 'cycling', 'Lustenau Radfahren', '17:09:58', 1889, 129], [6, 'indoor_rowing', 'Indoor-Rudern', '18:00:00', 1500, 140],
    [6, 'cycling', 'Lustenau Radfahren', '07:40:00', 1500, 128], [10, 'other', 'Fitness Training', '17:30:00', 2700, 146],
    [12, 'cycling', 'Lustenau Radfahren', '07:35:00', 1550, 131], [16, 'indoor_cycling', 'Indoor-Radfahren', '18:00:00', 2700, 138],
  ].forEach(([d, type, name, time, dur, hr], i) => ins.run(String(900 + i), type, name, `${day(d)} ${time}`, dur, hr));
  const load = [
    { key: 'aerobicLow', label: 'Niedrig aerob', load: 412, min: 300, max: 640, status: 'within' },
    { key: 'aerobicHigh', label: 'Hoch aerob', load: 96, min: 180, max: 420, status: 'below' },
    { key: 'anaerobic', label: 'Anaerob', load: 64, min: 40, max: 190, status: 'within' },
  ];
  db.prepare(`INSERT INTO garmin_daily (date, readiness, sleep_score, hrv_weekly_avg, recovery_time_h, acute_load, load_json, raw_json, fetched_at)
    VALUES (?, 74, 82, 58, 9, 540, ?, '{}', ?)`).run(day(0), JSON.stringify(load), new Date(Date.now() - 40 * 60_000).toISOString());
  const ses = db.prepare('INSERT INTO sessions (uuid, workout_id, workout_snapshot, started_at, finished_at, rpe, rating) VALUES (?, ?, ?, ?, ?, ?, 1)');
  [['shot-1', 'King Leonidas', 4, 8], ['shot-2', 'Mobility Schulter', 5, 3], ['shot-3', 'Rudern 5 × 2:00', 9, 7]].forEach(([u, name, d, rpe]) => {
    const w = db.prepare('SELECT id, category FROM workouts WHERE name = ?').get(name);
    const start = new Date(Date.now() - d * 86_400_000);
    ses.run(u, w.id, JSON.stringify({ name, category: w.category }), start.toISOString(), new Date(start.getTime() + 30 * 60_000).toISOString(), rpe);
  });
  db.close();
}

const shots = [];
async function shot(page, name, opts = {}) {
  await sleep(350);
  await page.screenshot({ path: join(OUT, `${name}.png`), ...opts });
  shots.push(name);
}

let browser;
try {
  await waitUp();
  seed();
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--no-sandbox'] });
  const ctxFor = async (headers = {}) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', extraHTTPHeaders: headers });
    // Sprachausgabe/-erkennung stumm bzw. simuliert, damit nichts vom Gerät abhängt
    await ctx.addInitScript(() => {
      Object.defineProperty(window, 'speechSynthesis', { value: { speak: (u) => setTimeout(() => u.onend?.(), 300), cancel() {}, getVoices: () => [], speaking: false, pending: false, addEventListener() {}, removeEventListener() {}, onvoiceschanged: null } });
      class Rec { start() { setTimeout(() => this.onstart?.(), 50); setTimeout(() => this.onaudiostart?.(), 100); setTimeout(() => this.onspeechstart?.(), 400);
        const r = (t, fin) => { const a = [{ transcript: t, confidence: 0.92 }]; a.isFinal = fin; return a; };
        setTimeout(() => this.onresult?.({ resultIndex: 0, results: [r('nächste Übung', true)] }), 800); }
        stop() { setTimeout(() => this.onend?.(), 50); } abort() { this.stop(); } }
      window.SpeechRecognition = Rec; window.webkitSpeechRecognition = Rec;
    });
    return ctx;
  };
  const tab = (p, name) => p.getByRole('button', { name, exact: true }).click();

  // Heute zuhause (Heimnetz), Garmin/Wetter kompakt und aufgeklappt, offline
  let ctx = await ctxFor();
  // Fehler der App sichtbar machen (sonst nur leere Seite und Timeout)
  ctx.on('weberror', (e) => console.error('Seitenfehler:', e.error().message));
  let p = await ctx.newPage();
  p.on('dialog', (d) => d.accept());
  await p.goto(URL);
  await p.getByText('01 / EMPFEHLUNG').waitFor();
  await shot(p, 'heute-zuhause');
  await p.locator('.weather-panel .panel-row').click();
  await p.locator('.garmin-panel .panel-row').click();
  await shot(p, 'heute-garmin-wetter-offen');
  await ctx.setOffline(true);
  await p.locator('.weather-panel .panel-row').click();
  await p.locator('.garmin-panel .panel-row').click();
  await shot(p, 'heute-offline', { clip: { x: 0, y: 0, width: 390, height: 420 } });
  await ctx.setOffline(false);

  // Workouts: Detail Flow und Intervall, Training mit Satzzähler, Import, Pläne
  await tab(p, 'WORKOUTS');
  await p.locator('.wrow-main').filter({ hasText: 'King Leonidas' }).click();
  await shot(p, 'workout-detail-flow');
  await p.getByRole('button', { name: 'BEARBEITEN' }).click();
  await p.locator('.sheet.editor').waitFor();
  await shot(p, 'workout-bearbeiten');
  await p.locator('.sheet.editor .sheet-head .link').click();
  await p.getByRole('button', { name: '← ZURÜCK' }).click();
  await p.locator('.wrow-main').filter({ hasText: 'Rudern Hoch Aerob' }).click();
  await shot(p, 'workout-detail-intervall');
  await p.getByRole('button', { name: '← ZURÜCK' }).click();
  await p.getByRole('button', { name: '↓ IMPORT' }).click();
  await p.locator('textarea').fill(JSON.stringify({ version: 1,
    exercises: [{ name: 'Beinpresse', location: 'gym', equipment: ['Fitnessstudio'] }, { name: 'Latzug', location: 'gym', equipment: ['Fitnessstudio'] }],
    workouts: [{ name: 'Studio A', category: 'strength', format: 'strength', location: 'gym', intensity: 'moderate', est_minutes: 30,
      items: [{ exercise: 'Beinpresse', sets: 3, reps: 12, rest_s: 90 }, { exercise: 'Latzug', sets: 3, reps: 10, rest_s: 90 }, { exercise: 'Liegestütze', sets: 3, reps: 10, rest_s: 60 }] }],
    plans: [{ name: 'Studio Jänner', valid_from: '2027-01-01', valid_to: '2027-01-31', workouts: ['Studio A'] }] }, null, 2));
  await p.getByRole('button', { name: 'PRÜFEN' }).click();
  await p.getByText(/^OK · /).waitFor();
  await shot(p, 'workouts-import');
  await p.getByRole('button', { name: 'SPEICHERN' }).click();
  await p.getByRole('button', { name: 'SCHLIESSEN' }).click();
  await p.getByRole('button', { name: 'AKTIVIEREN', exact: true }).first().click();
  await shot(p, 'workouts-plaene', { clip: { x: 0, y: 0, width: 390, height: 520 } });

  // Verlauf mit Monatskalender
  await tab(p, 'VERLAUF');
  await p.locator('.cal').waitFor();
  await shot(p, 'verlauf-kalender');

  // Einstellungen: Wetter-Standort, Ton, Probe Spracheingabe, Gerät bearbeiten
  await p.getByRole('button', { name: 'Einstellungen' }).click();
  await shot(p, 'einstellungen-wetter-ton');
  await p.getByRole('button', { name: 'ZUHÖREN' }).click();
  await p.locator('.probe-hit').waitFor();
  await p.locator('.probe-hit').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await shot(p, 'einstellungen-spracheingabe');
  await p.locator('.erow-name').filter({ hasText: 'Kettlebells' }).click();
  await p.locator('.erow-wrap.editing').scrollIntoViewIfNeeded();
  await shot(p, 'einstellungen-geraet-bearbeiten');
  // Training zuletzt, damit kein angefangenes Training im Verlauf steht
  await tab(p, 'WORKOUTS');
  await p.locator('.wrow-main').filter({ hasText: 'Rudern Hoch Aerob' }).click();
  await p.getByRole('button', { name: /TRAINING STARTEN/ }).click();
  await p.getByText('SATZ 1/6').waitFor();
  await shot(p, 'training-intervall', { clip: { x: 0, y: 0, width: 390, height: 640 } });
  await p.getByRole('button', { name: 'VERWERFEN' }).click();

  await ctx.close();

  // Unterwegs (fremde IP): Dabei-Auswahl, danach Vorschläge
  ctx = await ctxFor({ 'x-forwarded-for': '1.2.3.4' });
  p = await ctx.newPage();
  await p.goto(URL);
  await p.getByText('UNTERWEGS · WAS HAST DU DABEI?').waitFor();
  await shot(p, 'heute-unterwegs-dabei');
  await p.getByRole('button', { name: 'Laufschuhe' }).click();
  await p.getByRole('button', { name: 'Kettlebells' }).click();
  await p.getByRole('button', { name: /VORSCHLÄGE ZEIGEN/ }).click();
  await p.getByText('01 / EMPFEHLUNG').waitFor();
  await shot(p, 'heute-unterwegs-vorschlaege');
  await ctx.close();

  // Zuletzt (danach ist heute „erledigt“): zuhause, neues Kontext
  ctx = await ctxFor();
  p = await ctx.newPage();
  p.on('dialog', (d) => d.accept());
  await p.goto(URL);
  await p.getByText('01 / EMPFEHLUNG').waitFor();
  // EMOM: Detail und laufendes Training
  await tab(p, 'WORKOUTS');
  await p.locator('.wrow-main').filter({ hasText: 'Rücken EMOM' }).click();
  await p.getByRole('button', { name: /TRAINING STARTEN/ }).waitFor();
  await shot(p, 'workout-detail-emom');
  await p.getByRole('button', { name: /TRAINING STARTEN/ }).click();
  await p.locator('.emom-clock').waitFor();
  await sleep(1500);
  await p.locator('.watch-hint .link').click();
  await shot(p, 'training-emom', { clip: { x: 0, y: 0, width: 390, height: 700 } });
  await p.getByRole('button', { name: 'VERWERFEN' }).click();
  await p.getByRole('button', { name: '← ZURÜCK' }).click().catch(() => {});

  // Training King Leonidas: Uhr-Hinweis, Anpassen im Training, Beenden → Heute „erledigt“ (ohne Uhr), weitere Vorschläge aufgeklappt
  await tab(p, 'WORKOUTS');
  await p.locator('.wrow-main').filter({ hasText: 'King Leonidas' }).click();
  await p.getByRole('button', { name: /TRAINING STARTEN/ }).click();
  await p.locator('.watch-hint').waitFor();
  await shot(p, 'training-uhr-hinweis', { clip: { x: 0, y: 0, width: 390, height: 520 } });
  await p.getByRole('button', { name: 'ANPASSEN' }).click();
  await p.locator('.sheet.editor').waitFor();
  await p.getByRole('button', { name: 'PAUSE NACH JEDER RUNDE weniger' }).click();
  await shot(p, 'training-anpassen');
  await p.getByRole('button', { name: 'FÜR DIESE EINHEIT ÜBERNEHMEN' }).click();
  await p.getByRole('button', { name: 'Spracheingabe an' }).click();
  await p.getByText(/ERKANNT: WEITER/).waitFor();
  await shot(p, 'training-sprache', { clip: { x: 0, y: 0, width: 390, height: 640 } });
  await p.getByRole('button', { name: 'Spracheingabe aus' }).click();
  await p.getByRole('button', { name: 'TRAINING BEENDEN' }).click();
  await p.getByRole('button', { name: '8', exact: true }).click();
  await p.getByRole('button', { name: '4 von 5 Sternen' }).click();
  await p.getByRole('button', { name: 'TRAINING SPEICHERN' }).click();
  await p.locator('.done-card').waitFor();
  await sleep(700);
  await shot(p, 'heute-erledigt');
  await p.locator('.more-toggle').click();
  await p.locator('.more-toggle').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await shot(p, 'heute-erledigt-noch-was');
  await ctx.close();

  await browser.close();
  console.log(`${shots.length} Screenshots nach docs/screenshots/: ${shots.join(', ')}`);
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => {});
  stop();
}

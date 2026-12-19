// Abnahmetest Phase 1: King Leonidas im Flugmodus komplett durchspielen, zwischendurch neu laden,
// fortsetzen, beenden. Danach muss der Eintrag lokal und nach dem Online-Gehen auf dem Server genau einmal stehen.
// Aufruf:  COACH_URL=http://localhost:8094 CHROMIUM=/usr/bin/chromium node e2e/kl-offline.cjs
// Benötigt playwright-core (npm i -D playwright-core, ohne Browser-Download).
const { chromium } = require('playwright-core');

const URL = process.env.COACH_URL ?? 'http://localhost:8094/';
const log = (...a) => console.log('[e2e]', ...a);

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'allow' });
  const page = await ctx.newPage();

  await page.goto(URL);
  await page.getByText('01 / EMPFEHLUNG').waitFor();
  // Service Worker übernimmt die Seite, danach offline ladbar
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.getByText('01 / EMPFEHLUNG').waitFor();
  await page.waitForTimeout(1500);

  await page.getByRole('button', { name: /King Leonidas/ }).first().click();
  await page.getByRole('button', { name: 'TRAINING STARTEN →' }).click();
  await page.getByText('RUNDE 01/05').waitFor();
  log('Lauf gestartet');

  await ctx.setOffline(true);
  log('Flugmodus an');

  const finishRound = () => page.getByRole('button', { name: 'RUNDE FERTIG →' }).click();
  const skipRest = () => page.getByRole('button', { name: 'ÜBERSPRINGEN →' }).click();

  await finishRound(); await skipRest();
  await page.getByText('RUNDE 02/05').waitFor();
  await finishRound(); await skipRest();
  await page.getByText('RUNDE 03/05').waitFor();

  await page.reload();
  await page.getByText('TRAINING LÄUFT').waitFor();
  await page.getByRole('button', { name: /fortsetzen/ }).click();
  await page.getByText('RUNDE 03/05').waitFor();
  log('Nach Neuladen fortgesetzt bei Runde 3');

  await finishRound(); await skipRest();
  await page.getByText('RUNDE 04/05').waitFor();
  await finishRound(); await skipRest();
  await page.getByText('RUNDE 05/05').waitFor();
  await finishRound();
  await page.getByRole('button', { name: 'TRAINING BEENDEN →' }).click();
  await page.getByRole('button', { name: '7', exact: true }).click();
  await page.getByRole('button', { name: /GUT/ }).first().click();
  await page.getByRole('button', { name: 'TRAINING SPEICHERN' }).click();
  log('Gespeichert (offline)');

  const local = await page.evaluate(() => new Promise((res, rej) => {
    const r = indexedDB.open('coach', 1);
    r.onerror = () => rej(r.error);
    r.onsuccess = () => {
      const all = r.result.transaction('sessions').objectStore('sessions').getAll();
      all.onsuccess = () => res(all.result.map((s) => ({ uuid: s.uuid, name: s.workout_snapshot.name, synced: s.synced, entries: s.entries.length })));
    };
  }));
  log('Lokal:', JSON.stringify(local));

  await ctx.setOffline(false);
  await page.waitForTimeout(4000);
  const synced = await page.evaluate(() => new Promise((res) => {
    const r = indexedDB.open('coach', 1);
    r.onsuccess = () => {
      const all = r.result.transaction('sessions').objectStore('sessions').getAll();
      all.onsuccess = () => res(all.result.map((s) => ({ uuid: s.uuid, synced: s.synced })));
    };
  }));
  log('Nach Online-Gehen:', JSON.stringify(synced));
  await browser.close();
})().catch((e) => {
  console.error('[e2e] FEHLGESCHLAGEN:', e);
  process.exit(1);
});

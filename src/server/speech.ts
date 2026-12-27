// Sprachausgabe im Training: Piper (offline) erzeugt WAV-Dateien, die im DATA_DIR zwischengespeichert werden.
// Der Client lädt sie vorab und spielt sie zum genauen Zeitpunkt ab (Systemstimme hat Startverzögerung).
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';

const PIPER_BIN = process.env.PIPER_BIN ?? '/opt/piper/bin/piper';
const MODEL_DE = process.env.PIPER_MODEL_DE ?? '/app/voices/de_DE-thorsten-high.onnx';
const MAX_CHARS = 200;
const TIMEOUT_MS = 30_000;

/** Aussprache für die deutsche Stimme. Angezeigt wird weiter der Originaltext. */
const PRONOUNCE_DE: [RegExp, string][] = [[/\bRows\b/g, 'Rohs']];

/** Der Text, wie er gesprochen wird. */
export function spokenText(text: string): string {
  let t = text.trim();
  for (const [re, rep] of PRONOUNCE_DE) t = t.replace(re, rep);
  return t;
}

/** Dateiname je Text: gleicher Text = gleiche Datei, also nur einmal erzeugen. */
export function speechKey(text: string): string {
  return createHash('sha256').update(`de\n${spokenText(text)}`).digest('hex').slice(0, 32);
}

/** Liefert den Pfad der WAV-Datei für einen Text, erzeugt sie bei Bedarf. */
export async function speechFile(dir: string, text: string): Promise<string> {
  const say = spokenText(text);
  if (!say || say.length > MAX_CHARS) throw new Error('text');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${speechKey(text)}.wav`);
  if (existsSync(file)) return file;
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await new Promise<void>((resolve, reject) => {
    const p = spawn(PIPER_BIN, ['-m', MODEL_DE, '-f', tmp], { stdio: ['pipe', 'ignore', 'pipe'] });
    let err = '';
    const timer = setTimeout(() => p.kill('SIGKILL'), TIMEOUT_MS);
    p.stderr.on('data', (d) => { err = (err + d).slice(-400); });
    p.on('error', (e) => { clearTimeout(timer); reject(e); });
    p.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0 && existsSync(tmp)) resolve();
      else reject(new Error(`piper ${code}: ${err.trim()}`));
    });
    p.stdin.end(`${say}\n`);
  });
  renameSync(tmp, file);
  return file;
}

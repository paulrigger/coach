// Sprachausgabe im Training: Piper (offline) erzeugt WAV-Dateien, die im DATA_DIR zwischengespeichert werden.
// Der Client lädt sie vorab und spielt sie zum genauen Zeitpunkt ab (Systemstimme hat Startverzögerung).
// Stimmen: Thorsten (deutsch, Standard für die Ansagen) und vier englische Teststimmen (Einstellungen → Ton).
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';

const PIPER_BIN = process.env.PIPER_BIN ?? '/opt/piper/bin/piper';
const VOICE_DIR = process.env.PIPER_VOICE_DIR ?? '/app/voices';
const MAX_CHARS = 200;
const TIMEOUT_MS = 30_000;

/** Stimmen-Kennung → Anzeigename und Modelldatei. „de“ ist die Ansage-Stimme (Cache-Schlüssel unverändert). */
export const VOICES = {
  de: { label: 'Deutsch · Thorsten', model: process.env.PIPER_MODEL_DE ?? join(VOICE_DIR, 'de_DE-thorsten-high.onnx') },
  'en-lessac': { label: 'Englisch · Lessac (US)', model: join(VOICE_DIR, 'en_US-lessac-medium.onnx') },
  'en-amy': { label: 'Englisch · Amy (US)', model: join(VOICE_DIR, 'en_US-amy-medium.onnx') },
  'en-ryan': { label: 'Englisch · Ryan (US, hoch)', model: join(VOICE_DIR, 'en_US-ryan-high.onnx') },
  'en-alan': { label: 'Englisch · Alan (GB)', model: join(VOICE_DIR, 'en_GB-alan-medium.onnx') },
} as const;
export type VoiceId = keyof typeof VOICES;
export const isVoice = (v: string): v is VoiceId => Object.prototype.hasOwnProperty.call(VOICES, v);

/** Aussprache für die deutsche Stimme. Angezeigt wird weiter der Originaltext. */
const PRONOUNCE_DE: [RegExp, string][] = [[/\bRows\b/g, 'Rohs']];

/** Der Text, wie er gesprochen wird. */
export function spokenText(text: string, voice: VoiceId = 'de'): string {
  let t = text.trim();
  if (voice === 'de') for (const [re, rep] of PRONOUNCE_DE) t = t.replace(re, rep);
  return t;
}

/** Dateiname je Text und Stimme: gleicher Text = gleiche Datei, also nur einmal erzeugen. */
export function speechKey(text: string, voice: VoiceId = 'de'): string {
  return createHash('sha256').update(`${voice}\n${spokenText(text, voice)}`).digest('hex').slice(0, 32);
}

/** Liefert den Pfad der WAV-Datei für einen Text, erzeugt sie bei Bedarf. */
export async function speechFile(dir: string, text: string, voice: VoiceId = 'de'): Promise<string> {
  const say = spokenText(text, voice);
  if (!say || say.length > MAX_CHARS) throw new Error('text');
  const model = VOICES[voice].model;
  if (!existsSync(model)) throw new Error(`Stimme fehlt: ${voice}`);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${speechKey(text, voice)}.wav`);
  if (existsSync(file)) return file;
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await new Promise<void>((resolve, reject) => {
    const p = spawn(PIPER_BIN, ['-m', model, '-f', tmp], { stdio: ['pipe', 'ignore', 'pipe'] });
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

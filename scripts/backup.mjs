// Tägliches Backup mit der SQLite-Online-Backup-API (wie `sqlite3 .backup`, ohne CLI-Paket).
// Ziel: anderes Laufwerk als die Datenbank. Behält die letzten BACKUP_KEEP Stände (Standard 14).
//   node scripts/backup.mjs     (Umgebung: DATA_DIR, BACKUP_DIR, BACKUP_KEEP)
import { backup, DatabaseSync } from 'node:sqlite';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = resolve(process.env.DATA_DIR ?? join(here, '..', 'data'));
const src = join(dataDir, 'coach.db');
const backupDir = resolve(process.env.BACKUP_DIR ?? '/media/pi/PortableSSD/coach-backup');
const keep = Number(process.env.BACKUP_KEEP ?? 14);

// Ziel-Laufwerk muss eingehängt sein. Sonst würde in den leeren Mountpoint auf der System-SSD geschrieben.
const mountRoot = backupDir.split('/').slice(0, 4).join('/'); // /media/pi/<Label>
if (backupDir.startsWith('/media/')) {
  try {
    execFileSync('mountpoint', ['-q', mountRoot]);
  } catch {
    console.error(`Backup abgebrochen: ${mountRoot} ist nicht eingehängt.`);
    process.exit(2);
  }
}
if (!existsSync(src)) {
  console.error(`Keine Datenbank unter ${src}`);
  process.exit(1);
}
mkdirSync(backupDir, { recursive: true });

const stamp = new Date().toISOString().replace(/\.\d+Z$/, 'Z').replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const dest = join(backupDir, `coach-${stamp}.db`);
const db = new DatabaseSync(src, { readOnly: true });
await backup(db, dest);
db.close();

// Prüfung: die Kopie muss lesbar und konsistent sein. Danach ohne WAL ablegen,
// damit neben jedem Stand nur die .db-Datei liegt.
const check = new DatabaseSync(dest);
check.exec('PRAGMA journal_mode=DELETE');
const ok = check.prepare('PRAGMA integrity_check').get().integrity_check === 'ok';
check.close();
if (!ok) {
  rmSync(dest, { force: true });
  console.error('Backup fehlgeschlagen: integrity_check nicht ok');
  process.exit(3);
}

const files = readdirSync(backupDir).filter((f) => /^coach-\d{8}-\d{6}\.db$/.test(f)).sort();
for (const old of files.slice(0, Math.max(0, files.length - keep))) rmSync(join(backupDir, old));
console.log(`Backup ok: ${dest} (${statSync(dest).size} Bytes), ${Math.min(files.length, keep)} Stände behalten`);

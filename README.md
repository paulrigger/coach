# Coach

Persönlicher Trainingsplan als PWA für das iPhone. Läuft auf dem Pi unter `coach.paulrigger.ddnsfree.com`.
Design: `DESIGN.md` (Swiss Print). Auftrag und Phasen: siehe Projektnotizen.

## Stack

- Server: Fastify + TypeScript, SQLite über `node:sqlite` (Node 22.16+), Login per Cookie wie bei Smarthome.
- App: React + Vite, PWA mit Service Worker (offline), IndexedDB für Trainings auf dem Gerät.
- Die Datenbank ist die einzige Wahrheit auf dem Server. Einträge haben clientseitige UUIDs, das Senden ist idempotent.

## Start (Entwicklung)

```bash
npm install
cp .env.example .env        # AUTH_PASSWORD setzen, sonst kein Login
npm run dev                 # API auf 8094, Vite auf 5174 (Proxy /api)
```

Ohne `AUTH_PASSWORD` läuft die App ohne Login. Das ist nur für die lokale Entwicklung gedacht.

## Tests

```bash
npm test                    # Regeln, Kartenauswahl, Schrittfolge, API (Login, Sync, Geräte)
npm run typecheck
```

Offline-Abnahme im Browser (braucht `playwright-core` und einen Chromium, siehe Datei):

```bash
COACH_URL=http://localhost:8094 CHROMIUM=/usr/bin/chromium node e2e/kl-offline.cjs
```

## Betrieb auf dem Pi

Start mit Docker Compose (Port 8094, nur lokal erreichbar):

```bash
cp .env.example .env && $EDITOR .env
docker compose -f deploy/docker-compose.yml up -d --build
```

Caddy: Die Vorlage `deploy/Caddyfile.snippet` ist **nicht** eingefügt. Erst Freigabe, dann Backup der Caddy-Konfiguration,
dann anhängen und neu laden (Befehle stehen in der Vorlage).

### Update

```bash
git pull
docker compose -f deploy/docker-compose.yml up -d --build
```

Die Datenbank liegt im Volume `data/` und bleibt beim Update erhalten. Vor größeren Änderungen zuerst ein Backup.

### Backup

`scripts/backup.mjs` legt mit der SQLite-Online-Backup-API eine Kopie an und prüft sie mit `integrity_check`.
Ziel: `BACKUP_DIR`, Standard `/media/pi/PortableSSD/coach-backup`. Behalten werden 14 Stände (`BACKUP_KEEP`).
Ist das Ziel nicht eingehängt, bricht das Skript ab und schreibt nicht in den leeren Mountpoint.

```bash
npm run backup
```

Täglich per Cron, z. B. um 03:20:

```
20 3 * * * cd /home/pi/dev/coach && /usr/bin/npm run backup >> /home/pi/dev/coach/data/backup.log 2>&1
```

### Wiederherstellung

1. Container stoppen: `docker compose -f deploy/docker-compose.yml stop`
2. Den gewünschten Stand über die alte Datei kopieren: `cp /media/pi/PortableSSD/coach-backup/coach-JJJJMMTT-HHMMSS.db data/coach.db`
3. Die Datei `data/coach.db-wal` und `data/coach.db-shm` löschen, falls vorhanden.
4. Starten: `docker compose -f deploy/docker-compose.yml up -d`

## Ort, Dabei-Auswahl, Wetter

- **Ort automatisch:** `/api/where` vergleicht die Absender-IP (letzter `X-Forwarded-For`-Eintrag von Caddy).
  Privates Netz oder dieselbe öffentliche IP wie `coach.paulrigger.ddnsfree.com` (IPv6: gleiches /64) = **zuhause**, sonst **unterwegs**.
  Den WLAN-Namen kann eine Web-App nicht lesen. Auf Heute lässt sich der Ort für den Tag von Hand umstellen.
  Mit eingeschaltetem iCloud Private Relay erscheint das iPhone auch zuhause mit fremder IP; dann im Heim-WLAN Private Relay ausschalten.
- **Zuhause** ist alles da (aktive Geräte außer Studio). **Unterwegs** fragt Heute einmal am Tag „Was hast du dabei?“.
  Zur Auswahl stehen mobile Geräte (`src/shared/place.ts`: Ort „Unterwegs“ oder Kettlebell, Bänder, Ringe, Schuhe, Räder).
  Vorschläge kommen nur für Workouts, deren Geräte dabei sind. Draußen-Einheiten (Ort „unterwegs“) brauchen zusätzlich passendes Wetter.
- **Wetter-Standort** unter Einstellungen (Open-Meteo-Ortssuche), gespeichert in `settings`. Reihenfolge: App > `FORECAST_LAT/LON` > Lustenau.
  `WEATHER=0` schaltet den Abruf ab (Tests).
- Seed `running-v1`: Gerät „Laufschuhe“, „Lauf locker 30 min“, „Lauf Fahrtspiel 6 × 1 min“ (aktiv).

### Screenshots

iPhone-Größe (390 × 844), lokaler Testserver mit simuliertem Wetter (7 °C, Sonnenuntergang in 2,4 h; die Uhrzeit ist nicht echt).

| Zuhause | Unterwegs: Was hast du dabei? | Unterwegs: Vorschläge |
|---|---|---|
| ![Heute zuhause](docs/screenshots/heute-zuhause.png) | ![Dabei-Auswahl](docs/screenshots/heute-unterwegs-dabei.png) | ![Vorschläge unterwegs](docs/screenshots/heute-unterwegs-vorschlaege.png) |

| Einstellungen: Ortssuche | Einstellungen: Standort gewählt |
|---|---|
| ![Ortssuche](docs/screenshots/einstellungen-ortssuche.png) | ![Standort gewählt](docs/screenshots/einstellungen-standort-gewaehlt.png) |

## Datenmodell

Tabellen nach Auftrag: `equipment`, `exercises`, `exercise_equipment`, `workouts`, `workout_items`, `daily_suggestions`,
`plans`, `sessions`, `session_entries`, `garmin_daily`, `garmin_activities`. Abweichungen:
- `daily_suggestions.location` (Tageslage: studio/home/away), damit die Auswahl pro Ort stabil bleibt.
- `session_entries.kind` (set/round/station/step/rest), damit Runden, Stationen und Pausen unterscheidbar sind.
- `plan_workouts` als Zuordnungstabelle für `plans`.

## Phase-1-Stand (Rückblick)

Umgesetzt: Login, Geräte (an/aus, umbenennen, Gewichte, ergänzen), Startdaten und Entwürfe, alle vier Formate,
Übungshilfe (lesen; bearbeiten nur mit Verbindung), Heute-Karten ohne Garmin, Offline-Speicherung und Synchronisation,
Verlauf, Backup.

## Phase-2-Stand: Garmin

- Lesend über den bestehenden Garmin-MCP (`GARMIN_MCP_URL`, im Compose-Netz `garmin_mcp_default` als `garmin-mcp:8000`).
  Nur `get_*`-Werkzeuge, keine Schreibzugriffe.
- Cache: höchstens alle 30 min ein Abruf (Timer in `index.ts`, zusätzlich vor `/api/suggestions`). Bei Fehler Sperre 5 min.
- Gespeichert: `garmin_daily` (Readiness, Schlaf, HRV, Erholung, Belastung) und `garmin_activities`.
  Einheiten bekommen die passende Garmin-Aktivität (`sessions.garmin_activity_id`, Zeitfenster ±15 min).
- `GARMIN=0` schaltet den Abruf ab. Die App läuft dann mit „Ohne Garmin-Daten“ weiter.
- Prüfen: `docker logs coach | grep garmin` zeigt je Abruf Datum, Aktivitäten und Zuordnungen.

Noch nicht: Morgenjob (der 30-min-Abruf deckt den Morgen ab), MCP und Claude-Import (Phase 3), Web-Push (Phase 4).

# Betrieb

## Umgebungsvariablen

Die Werte stehen nur in `.env` (nie im Repo). Vorlage: `.env.example`. Hier nur die Namen und ihre Bedeutung.

| Variable | Bedeutung |
|---|---|
| `AUTH_PASSWORD` | Login-Passwort. Ohne Wert gibt es keinen Login (nur für die Entwicklung). |
| `AUTH_SECRET` | Optionales Geheimnis für die Cookies. Ohne Wert wird es aus dem Passwort abgeleitet. |
| `AUTH_EVERYWHERE` | `1` = Login auch im Heimnetz verlangen. |
| `HOME_IPS`, `HOME_HOST` | Heimnetz-Erkennung für den Ort „zuhause“. |
| `GARMIN` | `0` schaltet den Garmin-Abruf ab. Die App läuft dann ohne Garmin-Werte. |
| `GARMIN_MCP_URL` | Adresse des Garmin-MCP (auf dem Pi `http://garmin-mcp:8000/mcp` im Compose-Netz `garmin_mcp_default`). |
| `FORECAST_LAT`, `FORECAST_LON` | Wetter-Standort, wenn in der App nichts gewählt ist. Standard ist Lustenau. |
| `WEATHER` | `0` schaltet den Wetterabruf ab (Tests). |
| `MYWHOOSH_USERNAME`, `MYWHOOSH_PASSWORD` | Zugang für den inoffiziellen MyWhoosh-Upload. Nur für Radeinheiten. |
| `COACH_MCP_PFAD` | Geheimer Pfad für Claude: `/<PFAD>/mcp`. Mindestens 32 Zeichen, nur `A–Z a–z 0–9 - _`. Ungültig = Pfad aus. |
| `COACH_MCP_TOKEN` | Bearer-Token für den Zugang über `/mcp`, wenn der Aufruf über Caddy kommt. Ohne Wert ist dieser Weg zu. |
| `PORT` | Port des Servers (Standard 8094). |
| `HOST` | Adresse, auf der der Server lauscht (Standard `0.0.0.0`). |
| `DATA_DIR` | Ort der Datenbank (Standard `data/`). |
| `BACKUP_DIR` | Ziel der Backups (Standard `/media/pi/PortableSSD/coach-backup`). |
| `BACKUP_KEEP` | Anzahl behaltener Backups (Standard 14). |

Neue Variablen gehören in `.env.example` mit Beschreibung, aber ohne Wert.

## Deploy auf dem Pi

Es gibt keinen manuellen Deploy-Schritt. Der Ablauf:

1. Änderung nach `main` pushen.
2. Auf dem Pi läuft der Timer `coach-sync` alle 5 Minuten. Er ruft `deploy/pi/sync.sh` auf.
3. `sync.sh` holt `origin/main` und setzt das Verzeichnis hart darauf zurück (`git reset --hard`).
4. Bei neuem Stand: `docker compose -f deploy/docker-compose.yml up -d --build --remove-orphans`.
   Den gebauten Stand merkt sich die Datei `.deployed_rev`.

**Wichtig:** Das Deploy-Verzeichnis (`/home/pi/dev/coach`) wird bei jedem Sync zurückgesetzt. Nicht darin entwickeln.
Entwickelt wird in einem eigenen Clone (`/home/pi/dev/coach-work`), dort wird nach `main` gepusht.

Prüfen, ob der Stand angekommen ist: `cat .deployed_rev` im Deploy-Verzeichnis muss `git rev-parse origin/main` entsprechen.
Ein fehlgeschlagener Build steht in `.last_build.log`.

Das Image wird nur gebaut, wenn `docker compose` ohne Fehler durchläuft. Ein kaputter Build wird nicht gestartet, der alte Container bleibt.

## Logs und Checks

- Server-Log: `docker logs coach` (Container heißt `coach`).
- Garmin-Abruf: `docker logs coach | grep garmin` zeigt je Abruf Datum, Aktivitäten und Zuordnungen.
- Lokal auf dem Pi erreichst du den Server direkt unter `http://127.0.0.1:8094` (Anfragen ohne `X-Forwarded-For` brauchen keinen Login).

## Backup

`scripts/backup.mjs` legt mit der SQLite-Online-Backup-API eine Kopie an und prüft sie mit `integrity_check`.
Ist das Ziel nicht eingehängt, bricht das Skript ab, statt in den leeren Mountpoint zu schreiben.

```bash
npm run backup
```

Täglich per Cron (Beispiel, 03:20 Uhr):

```
20 3 * * * cd /home/pi/dev/coach && /usr/bin/npm run backup >> /home/pi/dev/coach/data/backup.log 2>&1
```

### Wiederherstellung

1. Container stoppen: `docker compose -f deploy/docker-compose.yml stop`
2. Gewünschten Stand kopieren: `cp <BACKUP_DIR>/coach-JJJJMMTT-HHMMSS.db data/coach.db`
3. `data/coach.db-wal` und `data/coach.db-shm` löschen, falls vorhanden.
4. Starten: `docker compose -f deploy/docker-compose.yml up -d`

## Caddy

Caddy terminiert TLS und leitet alle Pfade des Coach-Hosts auf `127.0.0.1:8094` weiter. Dafür ist keine Änderung nötig,
auch nicht für den geheimen MCP-Pfad. Die Vorlage `deploy/Caddyfile.snippet` ist **nicht** eingetragen. Änderungen an der Caddy-Konfiguration
nur mit Freigabe und vorher mit Backup.

## Claude-Anbindung (coach-mcp)

Einrichtung und Prompt stehen in `docs/mcp.md`. Kurz: `COACH_MCP_PFAD` setzen, Container neu starten, im Claude-Connector die URL
`https://<Host>/<PFAD>/mcp` eintragen. Der Wert gehört nicht in Chats oder Dokumente.

## Demo-Instanz

Eigene Instanz mit fiktiven Startdaten, ohne Login, ohne Garmin, MyWhoosh und MCP. Sie nutzt den aktuellen Code.

- Compose-Datei: `deploy/docker-compose.demo.yml`. Sie lädt **bewusst nicht** die `.env`, damit keine Zugangsdaten in die Demo gelangen.
- Start von Hand: `docker compose -f deploy/docker-compose.demo.yml up -d --build`. Der Sync-Timer deployt die Demo nicht.
- Port 8095 nur lokal. Die Adresse über Caddy: Vorlage `deploy/Caddyfile.demo.snippet`, nur mit Freigabe und Backup einfügen.
- Die Datenbank wird bei jedem Start neu aufgebaut (`DEMO=1`). Sie enthält die Startdaten (Übungen, Workouts, Geräte), keinen Verlauf.
- Die Demo hat kein Heimnetz-Erkennen, keinen Garmin-Abruf und kein Wetter.

# Architektur

Coach ist eine PWA für das iPhone mit einem kleinen Server dahinter. Der Server läuft auf einem Raspberry Pi in Docker,
die App wird vom Server ausgeliefert.

## Bausteine

```
iPhone (PWA, React, IndexedDB, Service Worker)
   │  HTTPS über Caddy (TLS, X-Forwarded-For)
   ▼
Server (Fastify, TypeScript, SQLite via node:sqlite)
   ├─ Login (Cookie) und Heimnetz-Erkennung
   ├─ Workouts, Übungen, Geräte, Pläne, Verlauf (SQLite)
   ├─ Garmin: lesend über den Garmin-MCP (alle 30 min, Cache)
   ├─ Wetter: Open-Meteo (Cache 30 min)
   ├─ MyWhoosh: Upload nur für Radeinheiten, nur auf Knopfdruck
   └─ coach-mcp: MCP-Server für Claude (lesen, Entwürfe anlegen)
```

## Datenfluss

- **Die Datenbank auf dem Server ist die einzige Wahrheit.** Das iPhone speichert Trainings lokal (IndexedDB), auch ohne Netz.
- **Einheiten haben clientseitige UUIDs.** Das Senden an den Server ist idempotent (`POST /api/sessions/sync` mit `ON CONFLICT`),
  ein Training kann also mehrfach gesendet werden, ohne doppelt zu werden.
- **Offline:** Die App zeigt den letzten Stand aus dem Cache. Eine Kopfzeile erscheint nur bei OFFLINE oder nicht synchronisierten Einheiten.
- **Heute-Empfehlung:** Der Server berechnet sie aus Garmin-Werten, Verlauf, Ort, Geräten und Wetter (siehe `regeln.md`).
  Sie wird pro Tag und Ort gespeichert und nur neu berechnet, wenn sich die Eingaben ändern.

## Login und Zugang

- Login per Passwort (`AUTH_PASSWORD`), Session als signiertes Cookie. Fehlversuche werden begrenzt.
- Schutz greift bei Anfragen mit `X-Forwarded-For`, also über Caddy. Direkte Zugriffe im Heimnetz brauchen keinen Login,
  außer `AUTH_EVERYWHERE=1`.
- **Ort:** `/api/where` entscheidet anhand der Absender-IP, ob du zuhause bist (`HOME_IPS`, `HOME_HOST`).
  Mit iCloud Privat-Relay stimmt die IP nicht; dann muss es im Heimnetz aus sein.

## Verzeichnisse

| Pfad | Inhalt |
|---|---|
| `src/server/` | Server: `app.ts` (Routen), `service.ts` (Heute, Vorschläge, Verlauf), `db.ts` (Schema und Migrationen), `transfer.ts` (Import, Export, Pläne), `garmin.ts`, `weather.ts`, `mywhoosh.ts`, `mcp.ts`, `auth.ts`, `progress.ts` |
| `src/shared/` | Rein und getestet, von Server und App genutzt: `rules.ts` (Tageslimit), `pick.ts` (Kartenauswahl), `seed.ts` (Startdaten), `structure.ts` (Ablauf, Minuten), `voice.ts` (Ansagen), `transfer.ts` (Prüfung des Austauschformats), `types.ts` |
| `web/src/screens/` | Bildschirme: `Today.tsx`, `Workouts.tsx`, `Runner.tsx` (Training), `History.tsx`, `Transfer.tsx` (Import, Export, Pläne), `Settings.tsx` |
| `web/src/lib/` | `api.ts` (HTTP mit Offline-Cache), `idb.ts` (IndexedDB), `sessions.ts` (Einheiten lokal und Sync), `device.ts` (Ton, Sprache, Wake Lock) |
| `deploy/` | `docker-compose.yml`, `Caddyfile.snippet`, `pi/sync.sh` (Auto-Deploy) |
| `scripts/` | `backup.mjs`, `screenshots.mjs` |
| `docs/` | Diese Dokumentation und `mcp.md`, `austauschformat.md` |

## Zwei Besonderheiten, die man kennen muss

1. **Schreibrechte auf Pläne und Workouts:** Alles, was Claude über MCP anlegt, kommt als Entwurf. Pläne werden nach Datum aktiv
   (`applyPlanDates`). Es gibt bewusst kein Lösch- oder Aktivierwerkzeug für Claude.
2. **Migrationen:** Schema-Änderungen laufen über `migrateColumns` und `seed_marks` in `db.ts`. Bestehende Daten auf dem Pi
   werden nur über Migrationen mit Marke geändert, nie über einen Neustart mit anderem Stand.

## Tests

`npm test` baut zuerst den Server (`tsc`) und führt dann `node --test` über `dist/**/*.test.js` aus. Die Tests laufen ohne Heimnetz,
ohne Garmin und ohne Wetterdienst (`GARMIN=0`, `WEATHER=0` werden in den Tests gesetzt).

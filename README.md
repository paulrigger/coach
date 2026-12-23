# Coach

Persönlicher Trainingsplan als PWA für das iPhone. Läuft auf einem Raspberry Pi in Docker, erreichbar über HTTPS.

## Grundidee

1. **Coach entscheidet, was heute passt.** Grundlage sind Garmin-Erholung, Belastungsfokus, Ort, Dabei-Auswahl und Wetter.
   Daraus werden 3–4 antippbare Vorschläge. Regeln: `docs/regeln.md`.
2. **Jedes Training läuft dort, wo es ohnehin läuft, oder ist schon verfügbar.** Feld `runs_on` am Workout:
   `garmin` (Laufen über den Tagesvorschlag der Uhr), `smartrow` (Rudern mit SmartRow-Preset), `mywhoosh` (Rad, Upload nur auf Knopfdruck),
   `free` (Ausfahrt ohne Vorgaben) oder leer (Coach führt selbst durch).
3. **Coach widerspricht keinem Gerät.** Was ein Gerät schon entscheidet, gibt Coach nicht konkret vor.
4. **Nichts von Hand anlegen.** Was nicht direkt verfügbar ist, kommt automatisch aufs Gerät oder gehört nicht in die Vorschläge.

## Screenshots

iPhone 390 × 844. Erzeugt mit `scripts/screenshots.mjs`: eigener Testserver mit Beispieldaten (Garmin-Werte, Uhr-Aktivitäten, einige Trainings)
und simuliertem Wetter (7 °C, Sonnenuntergang in 2,4 h). Zahlen und Uhrzeiten sind deshalb Beispiele.

| Heute zuhause | Garmin und Wetter aufgeklappt | Offline |
|---|---|---|
| ![Heute zuhause](docs/screenshots/heute-zuhause.png) | ![Aufgeklappt](docs/screenshots/heute-garmin-wetter-offen.png) | ![Offline](docs/screenshots/heute-offline.png) |

| Unterwegs: Was hast du dabei? | Unterwegs: Vorschläge | Verlauf mit Monatskalender |
|---|---|---|
| ![Dabei-Auswahl](docs/screenshots/heute-unterwegs-dabei.png) | ![Vorschläge unterwegs](docs/screenshots/heute-unterwegs-vorschlaege.png) | ![Verlauf](docs/screenshots/verlauf-kalender.png) |

| Workout: Runden (Flow) | Workout: Sätze (Intervalle) | Training mit Satzzähler und Stumm-Knopf |
|---|---|---|
| ![Flow](docs/screenshots/workout-detail-flow.png) | ![Intervall](docs/screenshots/workout-detail-intervall.png) | ![Training](docs/screenshots/training-intervall.png) |

| Import mit Prüfung | Pläne | Gerät bearbeiten |
|---|---|---|
| ![Import](docs/screenshots/workouts-import.png) | ![Pläne](docs/screenshots/workouts-plaene.png) | ![Gerät bearbeiten](docs/screenshots/einstellungen-geraet-bearbeiten.png) |

| Einstellungen: Wetter-Standort und Ton | Probe Spracheingabe |
|---|---|
| ![Wetter und Ton](docs/screenshots/einstellungen-wetter-ton.png) | ![Spracheingabe](docs/screenshots/einstellungen-spracheingabe.png) |

| Workout bearbeiten | Training: Uhr gestartet? | Training anpassen (nur diese Einheit) |
|---|---|---|
| ![Bearbeiten](docs/screenshots/workout-bearbeiten.png) | ![Uhr-Hinweis](docs/screenshots/training-uhr-hinweis.png) | ![Anpassen](docs/screenshots/training-anpassen.png) |

| EMOM: Ablauf | EMOM im Training |
|---|---|
| ![EMOM Detail](docs/screenshots/workout-detail-emom.png) | ![EMOM Training](docs/screenshots/training-emom.png) |

| Heute erledigt (ohne Uhr) | Noch was Kleines? | Training: Spracheingabe „weiter“ |
|---|---|---|
| ![Erledigt](docs/screenshots/heute-erledigt.png) | ![Noch was Kleines](docs/screenshots/heute-erledigt-noch-was.png) | ![Spracheingabe](docs/screenshots/training-sprache.png) |

**Neu erzeugen** (nach jeder sichtbaren Änderung an der Oberfläche, Bilder mit committen):

```bash
npm run build
npm i --no-save playwright-core          # einmalig, ohne Browser-Download
CHROMIUM=/usr/bin/chromium node scripts/screenshots.mjs
```

## Dokumentation

| Dokument | Inhalt |
|---|---|
| [docs/architektur.md](docs/architektur.md) | Bausteine, Datenfluss, Login, Verzeichnisse |
| [docs/regeln.md](docs/regeln.md) | Heute-Empfehlung, Ort und Wetter, Rudern, Ansagen, Bewertung |
| [docs/datenmodell.md](docs/datenmodell.md) | Tabellen, Abweichungen vom Auftrag, Regeln für Schema-Änderungen |
| [docs/betrieb.md](docs/betrieb.md) | Umgebungsvariablen, Deploy, Backup, Caddy, Claude-Anbindung |
| [docs/mcp.md](docs/mcp.md) | MCP-Server `coach-mcp`: Werkzeuge, Zugang, Prompt für Monatspläne |
| [docs/austauschformat.md](docs/austauschformat.md) | JSON-Format für Import und Export |
| [docs/phasen.md](docs/phasen.md) | Entstehung in Phasen und getroffene Entscheidungen |

## Stack

- Server: Fastify + TypeScript, SQLite über `node:sqlite` (Node 22.16+). Login per Cookie.
- App: React + Vite, PWA mit Service Worker (offline), IndexedDB für Trainings auf dem Gerät.
- Die Datenbank auf dem Server ist die einzige Wahrheit. Einträge haben clientseitige UUIDs, das Senden ist idempotent.

## Start (Entwicklung)

```bash
npm install
cp .env.example .env        # AUTH_PASSWORD setzen, sonst kein Login
npm run dev                 # API auf 8094, Vite auf 5174 (Proxy /api)
```

Ohne `AUTH_PASSWORD` läuft die App ohne Login. Das ist nur für die lokale Entwicklung gedacht.
Die Umgebungsvariablen stehen in `docs/betrieb.md`.

## Tests

```bash
npm test                    # Regeln, Kartenauswahl, Schrittfolge, Pläne, MCP, API
npm run typecheck
```

Die Tests laufen ohne Heimnetz, ohne Garmin und ohne Wetterdienst.

Offline-Abnahme im Browser (braucht `playwright-core` und einen Chromium):

```bash
COACH_URL=http://localhost:8094 CHROMIUM=/usr/bin/chromium node e2e/kl-offline.cjs
```

## Betrieb

Start auf dem Pi mit Docker Compose: `docker compose -f deploy/docker-compose.yml up -d --build`.
Deploy läuft automatisch über `main` und den Sync-Timer, Backup und Wiederherstellung stehen in `docs/betrieb.md`.

## Arbeitsregeln für Änderungen

- **Grundidee** (oben) gilt für jedes neue Feature und jedes neue Workout.
- **Tests** für jede Regel und jede Migration. `npm test` und `npm run typecheck` grün vor jedem Push.
- **Doku** mit jeder Änderung nachziehen. Bei sichtbaren Änderungen **Screenshots** mit `scripts/screenshots.mjs` neu erzeugen und committen.
- **Daten auf dem Pi** nur über Migrationen mit Marke (`seed_marks`) ändern. Verlauf nie anfassen, gelöschte oder pausierte Workouts bleiben erhalten.
  Workouts mit `edited_at` (in der App oder per `update_workout` geändert) fassen Seed-Migrationen nicht mehr an.
- **Geheimnisse** nie ins Repo und nie in Chats oder Dokumente. Nur Variablennamen in der Doku.

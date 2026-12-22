# Coach

Persönlicher Trainingsplan als PWA für das iPhone. Läuft auf dem Pi unter `coach.paulrigger.ddnsfree.com`.
Design: `DESIGN.md` (Swiss Print). Auftrag und Phasen: siehe Projektnotizen.

## Grundidee

1. **Coach entscheidet, was heute passt.** Grundlage sind Garmin-Erholung und Belastungsfokus, der Ort, was dabei ist, und das Wetter.
   Daraus werden 3–4 antippbare Vorschläge.
2. **Jedes Training läuft dort, wo es ohnehin läuft, oder ist schon verfügbar.** Feld `runs_on` am Workout:
   - `garmin`: Laufen über den Tagesvorschlag der Uhr.
   - `smartrow`: Rudern mit SmartRow-Preset.
   - `mywhoosh`: Rad, Upload nur auf Knopfdruck.
   - leer: Coach führt selbst durch, z. B. Kettlebell, Hyrox, Eigengewicht.
3. **Coach widerspricht keinem Gerät.** Was ein Gerät schon entscheidet, gibt Coach nicht konkret vor.
   Beim Laufen kommen Pace und Dauer von Garmin; die Kachel zeigt nur „Garmin-Tagesvorschlag“.
4. **Nichts von Hand anlegen.** Keine Intervalle in Garmin oder im SmartRow-Builder bauen müssen. Was nicht direkt verfügbar ist,
   kommt automatisch aufs Gerät oder gehört nicht in die Vorschläge.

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

**Neu erzeugen** (nach jeder sichtbaren Änderung an der Oberfläche, Bilder mit committen):

```bash
npm run build
npm i --no-save playwright-core          # einmalig, ohne Browser-Download
CHROMIUM=/usr/bin/chromium node scripts/screenshots.mjs
```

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
- **Navigation:** Einstellungen als Zahnrad unten rechts in der Tableiste. Eine Kopfzeile gibt es nur bei OFFLINE oder nicht synchronisierten Einheiten.
- **Heute:** Garmin und Wetter sind je eine Zeile; Antippen klappt auf (Begründung und Belastungsfokus bzw. stündlicher Rest des Tages mit Regenwahrscheinlichkeit).
- **Geräte** unter Einstellungen antippen: Name, Standort (Zuhause/Unterwegs/Studio), Mobil (Auto/Ja/Nein, Spalte `equipment.portable`, leer = Auto) und Gewichte.
- **Wetter-Standort** unter Einstellungen (Open-Meteo-Ortssuche), gespeichert in `settings`. Reihenfolge: App > `FORECAST_LAT/LON` > Lustenau.
  `WEATHER=0` schaltet den Abruf ab (Tests).
- Laufen: Gerät „Laufschuhe“ und eine Einheit „Laufen“ (`runs_on = garmin`, ohne Pace, Dauer oder Intervalle).
  Coach schlägt sie vor, wenn der Tag, die Laufschuhe und das Wetter passen. Die Dauer 60 min dient nur der Tageslicht-Regel: Der Lauf wird nur vorgeschlagen, wenn 60 min + 30 min Puffer vor Sonnenuntergang bleiben.
  `running-v2` entfernt die früheren Läufe mit fester Pace (mit Verlauf: pausiert).
- Ausfahrten: „Ausfahrt Rennrad/Gravel/MTB“ (`runs_on = free`, Tag „OHNE VORGABEN“): keine Watt, keine Zone, keine Dauer.
  Coach schlägt sie nur vor, wenn Tag, Rad und Wetter passen; die Kachel zeigt „LICHT BIS“ (Sonnenuntergang − 30 min).
  Die Dauer (Rennrad 90, sonst 60 min) gilt nur für die Tageslicht-Regel. `rides-v1` übernimmt ein vorhandenes Gerät mit „Rennrad“ im Namen
  (Art `custom` → `road`) und entfernt „Gravel locker unterwegs“. MyWhoosh nur für Workouts am Indoor-Rad (Art `bike`).
- Geräte haben eine Art (`EQUIPMENT_CATEGORIES`), einstellbar im Editor und beim Anlegen.
- Rudern: nur Einheiten, die es in SmartRow exakt als Preset gibt oder die als einfache Zeitfahrt laufen.
  `rowing-v2` ersetzt „Schwelle 4 × 4 min“ durch „5 × 2:00“ (Intermediate › 04) und „4 × 500 m“ durch „6 × 500 m“ (SR Favorites › 05).
  Die Pyramide ist pausiert, bis ein passendes Preset feststeht. Alte Einheiten mit Verlauf bleiben pausiert erhalten.

## Heute-Empfehlung: Regeln und Ablauf

Quelle im Code: `src/shared/rules.ts` (Tageslimit, Schwellen in `RULES`), `src/shared/pick.ts` (Kartenauswahl), `src/server/service.ts` (Zusammenbau und Cache).

**1. Tageslimit.** Es startet bei „hart“. Jede zutreffende Regel deckelt es, es gilt die strengste:

| Bedingung | Höchstes Niveau |
|---|---|
| Readiness unter 30 | Pause |
| Readiness 30–49 | locker |
| Readiness 50–69 | moderat |
| Schlaf unter 60 | moderat |
| letzte harte Einheit vor weniger als 24 h | moderat |
| Erholungszeit über 24 h | locker |
| Anaerob über Ziel (Belastungsfokus) | moderat |

- Readiness, Schlaf und Erholung zählen nur mit frischen Garmin-Daten (nicht älter als 24 h). Sonst steht „Ohne Garmin-Daten“ oder „veraltet“ in der Begründung.
- „Hart“ heißt RPE ≥ 8 oder Ø-Puls ab 150 (`hardHrAvg`).
- Hoch aerob zu gering: Der Belastungsfokus schiebt eine passende Ausdauer-Einheit nach vorn. Das Tageslimit bleibt davon unberührt.

**2. Kartenauswahl** (`pickCards`). Es erscheinen 3–4 Karten aus aktiven Workouts:
1. Passend zum Tageslimit zuerst, Einheiten darüber danach.
2. Innerhalb davon: am längsten nicht gemacht zuerst, nie gemacht ganz vorne, Gleichstand zufällig.
3. Eine Karte je Kategorie, dann auffüllen.
4. Mindestens eine lockere Option.

Eine Karte ist die Empfehlung und wird hervorgehoben. Ihre Begründung nennt die zutreffenden Regeln mit Zahlen.

**3. Wann neu berechnet wird.** Garmin wird alle 30 Minuten abgerufen. Die Vorschläge werden beim Öffnen der App gespeichert, pro Tag und Ort. Neu berechnet werden sie nur, wenn sich Tageslimit, Belastungsfokus oder Wetter ändern oder wenn du „Andere Vorschläge“ tippst.

Ein Morgenjob ist nicht nötig, der 30-Minuten-Abruf deckt den Morgen ab.

## Arbeitsregeln für Änderungen

- Die **Grundidee** (oben) gilt für jedes neue Feature und jedes neue Workout.
- **Tests** für jede Regel und jede Migration; `npm test` und `npm run typecheck` grün vor jedem Push.
- **README** mit jeder Änderung nachziehen; bei sichtbaren Änderungen **Screenshots** mit `scripts/screenshots.mjs` neu erzeugen und committen.
- **Daten auf dem Pi** nur über Migrationen mit Marke (`seed_marks`) ändern; Verlauf nie anfassen, gelöschte/pausierte Workouts bleiben erhalten.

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

Morgenjob: nicht nötig, der 30-min-Abruf deckt den Morgen ab.

## Phase-3-Stand: Claude-Anbindung

- **Austauschformat** (`docs/austauschformat.md`, Prüfung `src/shared/transfer.ts`): Übungen, Workouts, Pläne als JSON, inkl. Grundidee-Regeln.
- **Workouts → ↓ IMPORT:** JSON einfügen, PRÜFEN (Vorschau, schreibt nichts), SPEICHERN (alles als Entwurf, Quelle `manual`).
  API: `POST /api/import/preview`, `POST /api/import` (`source: "claude"` für Claude-Importe).
- **Workouts → ↑ EXPORT:** alles als `coach-export-JJJJ-MM-TT.json` (und in die Zwischenablage). `GET /api/export`.
- **Pläne:** `GET /api/plans`, `PUT /api/plans/:id` (`active` aktiviert Plan und seine Workouts, `paused` nur den Plan). Kein Löschen.
- Studioplan per Foto geht damit schon ohne MCP (siehe Doku).

- **MCP-Server `coach-mcp`** unter `POST /mcp` (`docs/mcp.md`): lesen (Workouts, Übungen, Geräte, Sessions, Pläne), prüfen,
  `create_workout` und `create_plan` als Entwurf. Kein Lösch- oder Aktivierwerkzeug. Intern ohne Token, über Caddy nur mit `COACH_MCP_TOKEN`.
- **Harte Einheit:** RPE ≥ 8 oder Ø-Puls ≥ 150 (≈ 89 % der Laktatschwelle 168 bpm), `src/shared/rules.ts`.

## Begriffe im Ablauf (einheitlich, `src/shared/structure.ts`)

- **Runde:** alle Übungen einmal nacheinander (Flow, Zirkel). Übungen direkt hintereinander, **Pause nach jeder Runde** (nicht nach der letzten).
  Die Pause steht als eigene Zeile „↻ Pause … · dann nächste Runde“ im Ablauf.
- **Satz:** dieselbe Übung mehrmals (Kraft, Intervalle, geführt). Kraft: **Pause nach jedem Satz**; geführt: **Pause zwischen den Sätzen**.
  Ohne Pause steht ausdrücklich „ohne Pause“.
- Jede Zeile: „3 Sätze × 8 Wdh. · Pause 1 min 30 s nach jedem Satz · Zone 4 · Hinweis“. Wiederholungen immer mit „Wdh.“.
- Ablauf-Kopf in der Detailansicht, Kurzform auf Kacheln („5 Runden“, „6 Sätze“, „3 Übungen × 3 Sätze“), im Training „Satz 2/6“.
- `structure-v1`: fehlende Pausen zwischen Sätzen und „je Seite“ in den Seed-Workouts nachgetragen.
- **Minuten = Inhalt:** `estimateMinutes` (structure.ts) rechnet die Dauer wie der Runner (Wdh. 3 s, 500 m ≈ 2 min, 10 s Wechsel, „je Seite“ doppelt, Pausen je Format).
  Seed-Workouts bekommen ihre Minuten daraus; der Import warnt bei Abweichung > 35 % und bei Einheiten unter 10 min.
- `content-v1`: Workouts unter 10 min überarbeitet (KB Basis, KB Halos und Carry, Eigengewicht locker, Mobility Hüfte und Rücken,
  Mobility Schulter; neuer Inhalt, Status bleibt) oder entfernt (Hyrox kurz zuhause, Mobility Abend; mit Verlauf pausiert).
  Neue Übungen: Glute Bridge, Ausfallschritt mit Rotation, 90/90 Hüftrotation, Kindhaltung, BWS-Rotation, Wandengel, Band Dislocates.

## Garmin-Aktivitäten ohne Coach

- Abruf wie bisher (alle 30 min, letzte 3 Tage) in `garmin_activities`; Coach-Trainings werden per Zeitüberlappung zugeordnet.
- **Verlauf:** Uhr-Aktivitäten ohne Coach-Training mit Tag „GARMIN“, Typ, Garmin-Name, Dauer, Ø-Puls (`GET /api/activities`).
  Coach-Trainings zeigen den Ø-Puls ihrer Garmin-Aktivität. „HART“ = RPE ≥ 8 oder Ø-Puls ≥ 150.
- **Regel „letzte harte Einheit“** (`hoursSinceLastHard`, `src/shared/activity.ts`): Coach-Trainings (RPE, Puls der zugeordneten Aktivität)
  und Uhr-Aktivitäten der letzten 7 Tage (Ø-Puls).
- **Rotation:** Uhr-Lauf (`running`, `trail_running`, `treadmill_running`) zählt für „Laufen“, `road_biking` für „Ausfahrt Rennrad“,
  `gravel_cycling` für Gravel, `mountain_biking` für MTB. Allgemeines `cycling` (Alltagsfahrten) zählt bewusst nicht.

- **Monatskalender** oben im Verlauf: je Tag kleine Quadrate in der Farbe der Trainingsart (Coach: Kategorie des Workouts;
  Uhr: `activityCategory` – Laufen/Rad = Cardio, Indoor-Rudern = Rudern, „Fitness Training“ = Kraft), Legende darunter,
  Tag antippen filtert die Liste. Rudern hat die Farbe `--accent-rowing`.

## Workouts löschen

- Detailansicht → „TRAINING LÖSCHEN“ (mit Rückfrage). `DELETE /api/workouts/:id`. Kein MCP-Werkzeug dafür.
- Das Workout verschwindet aus Workouts, Vorschlägen (Tagesvorschläge werden neu gewürfelt), Plänen, Export und MCP.
- Intern bleibt die Zeile mit `deleted_at` erhalten: Verlauf und noch nicht synchronisierte Trainings vom iPhone verweisen weiter darauf.
  Migrationen sehen gelöschte Seed-Workouts und legen sie nicht neu an. Der Name ist wieder frei (Import).

## Ton und Ansagen im Training

- Logik rein und getestet in `src/shared/voice.ts`: laufende Zeitphase (Pause, Satzpause, geführter Schritt, Station, Flow-Runde) → geplante Ansagen.
- **Ansagen** (deutsche iOS-Stimme, `speechSynthesis`): zu Beginn „Pause, 1 Minute 30. Danach: …“ bzw. Übung mit Vorgabe, „Runde 3 von 5“ / „Letzte Runde“;
  „Halbzeit“ ab 2 min Dauer; „drei, zwei, eins“ vor jedem Ende auf Zeit; bei Stationen auf Zeit „Zeit“. Danach wie bisher der Signalton.
- Veraltetes wird nach Standby nicht nachgeholt (Zahlen nach 0,9 s, Ansagen nach 4 s verworfen).
- Einstellungen → TON IM TRAINING: Ansagen und Signalton getrennt (im Gerät gespeichert), „Ansage probehören“.
- **Probe Spracheingabe** (Einstellungen): testet `SpeechRecognition` auf dem Gerät (Homescreen-App ja/nein, ohne/mit Ansage davor),
  erkennt „weiter / next / nächste Übung / geschafft / fertig“ (`matchNext` in `voice.ts`), Protokoll zum Kopieren. Im Training noch nicht aktiv.
- Training: Stumm-Knopf (Lautsprecher) oben rechts schaltet Ansagen und Signalton gemeinsam ab, bleibt bis zum Wiedereinschalten; die Einstellungen bleiben unverändert.
- Musik: `navigator.audioSession.type = 'transient'` (Safari), damit Spotify leiser wird statt stoppt. Nur im Vordergrund mit Display an.

Noch offen: externer Zugang für coach-mcp (OAuth-Vorstufe wie beim Garmin-MCP, am Pi nach Freigabe, Schritte in `docs/mcp.md`),
danach der monatliche Claude-Job (Prompt in `docs/mcp.md`). Phase 4 (Web-Push, Gewichtsverlauf, Rundenzeiten) nur bei Bedarf.

# coach-mcp

MCP-Server von Coach, eingebaut in den Coach-Server: `POST /mcp` (Streamable HTTP, zustandslos, JSON-Antworten, kein SSE).
Code: `src/server/mcp.ts`, Tests: `src/server/mcp.test.ts`. Format der Pakete: `docs/austauschformat.md`.

## Werkzeuge

| Werkzeug | Art | Wofür |
|---|---|---|
| `list_workouts` | lesen | Workouts mit Status, Geräten, Anzahl Einheiten, zuletzt, Ø-RPE, Daumen. Filter `status`, `category` |
| `get_workout` | lesen | ein Workout mit allen Schritten (`name`) |
| `get_exercises` | lesen | Übungen mit Ort, Geräten, Stichworten; Standard nur aus aktiven/Entwurf-Workouts, `all: true` für alle |
| `get_equipment` | lesen | Geräte mit Art, Standort, aktiv, mitnehmbar, Gewichten |
| `get_sessions` | lesen | Verlauf der letzten `days` Tage (Standard 30): `uuid`, Workout, Dauer, RPE, Sterne (1–5), Daumen, Notiz, `note_handled`, `note_result`. `open_notes: true` = nur abgeschlossene Einheiten mit unbearbeiteter Notiz |
| `get_progress` | lesen | Fortschritt je Übung: Sätze, beste und Gesamtwiederholungen, Gewicht, Zeit je Trainingstag; erste und letzte Sitzung (`days`, `exercise`) |
| `get_plans` | lesen | Pläne mit Zeitraum, Status, Workouts |
| `check_import` | lesen | Paket prüfen, ohne zu speichern |
| `create_exercise` | anlegen | `name`, `location`, optional `equipment`, `cues`, `mistakes`, `summary`, `unilateral`; sofort in der Übungsliste (Übungen haben keinen Entwurfsstatus), vorhandene Namen werden abgelehnt |
| `create_workout` | anlegen | `workout` (+ optional neue `exercises`) als **Entwurf** |
| `update_workout` | ändern | bestehendes Workout (`name`): `new_name`, `rounds`, `rest_between_rounds_s`, `items` (ganze Liste im Format von `get_workout`). Gleiche Prüfung wie der Editor; Geräte-Workouts gesperrt; Status und Verlauf bleiben |
| `mark_note_handled` | markieren | Notiz einer Einheit (`uuid`) als bearbeitet, mit `result` (ein Satz für Paul, steht im Verlauf) |
| `create_plan` | anlegen | `plan` (+ optional `workouts`, `exercises`) als **Entwurf**. Mit `valid_from` wird er automatisch aktiv, sobald der Zeitraum beginnt; ein aktiver Plan mit vorbeigegangenem `valid_to` wird pausiert. Von Hand pausierte Pläne bleiben pausiert. |
| `list_activities` | lesen | manuell erfasste Einheiten der letzten `days` Tage (Standard 60) mit `id` |
| `log_activity` | anlegen | Einheit ohne Uhr eintragen: `kind` (`ski`, `climb`, `hike`, `other`), `minutes`, optional `date` (Standard heute), `rpe` (1–10), `note`. Zählt sofort in Heute erledigt und in die Empfehlungen (Belastung nach RPE) |
| `update_activity` | ändern | Korrektur einer manuellen Einheit (`id`): nur angegebene Felder; `rpe: null` entfernt die Anstrengung |
| `delete_activity` | löschen | manuelle Einheit (`id`) entfernen, z. B. Fehleintrag. Nur manuelle Einheiten |

Lösch- und Aktivierwerkzeuge gibt es nur für manuelle Einheiten (`delete_activity`). Übernehmen, Aktivieren, Pausieren und Löschen von Trainings macht Paul in der App.
Manuelle Einheiten sind für Ski, Klettern, Wandern und Ähnliches gedacht, die nicht auf der Uhr laufen; Korrekturen laufen über den Chat, nicht über die App.
`update_workout` ändert nur Inhalte (Zahlen, Übungen, Name), für den täglichen Notizen-Job.
Die Grundidee wird beim Anlegen geprüft (siehe Austauschformat); Verstöße kommen als Werkzeugfehler zurück, gespeichert wird dann nichts.

## Beispielaufrufe

Studioplan aus einem Foto:
```json
{ "name": "create_plan", "arguments": {
  "exercises": [{ "name": "Beinpresse", "location": "gym", "equipment": ["Fitnessstudio"], "cues": ["Rücken an der Lehne"] }],
  "workouts": [{ "name": "Studio A", "category": "strength", "format": "strength", "location": "gym", "intensity": "moderate", "est_minutes": 50,
    "items": [{ "exercise": "Beinpresse", "block": "A", "sets": 3, "reps": 12, "target_weight_kg": 80 }] }],
  "plan": { "name": "Studio Jänner", "valid_from": "2027-01-01", "valid_to": "2027-01-31", "workouts": ["Studio A"] } } }
```

Ein neues Kettlebell-Workout:
```json
{ "name": "create_workout", "arguments": { "workout": {
  "name": "KB Leiter 2-4-6", "category": "kettlebell", "format": "flow", "location": "home", "intensity": "moderate", "est_minutes": 25,
  "rounds": 3, "rest_between_rounds_s": 90,
  "items": [{ "exercise": "Swings", "reps": 10 }, { "exercise": "Goblet Squats", "reps": 8 }, { "exercise": "Rows", "reps": 8 }] } } }
```

Verlauf: `{ "name": "get_sessions", "arguments": { "days": 60 } }`

## Zugang

- **Intern** (am Pi bzw. im Docker-Netz, ohne `X-Forwarded-For`): ohne Token. Test:
  `curl -s -X POST http://127.0.0.1:8094/mcp -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`
- **Über Caddy, geheimer Pfad** (wie beim Garmin-MCP, der Hauptweg für Claude): `https://coach.paulrigger.ddnsfree.com/<COACH_MCP_PFAD>/mcp`.
  Der Pfad steht in der Coach-`.env` und in der Connector-URL. Wie ein Passwort behandeln. Ohne Token nötig.
  Caddy leitet alle Pfade des Coach-Blocks an `127.0.0.1:8094` weiter, daran ändert sich nichts.
  Pfade mit weniger als 32 Zeichen oder anderen Zeichen als A–Z, a–z, 0–9, `-` und `_` werden abgelehnt.
- **Über Caddy, Bearer-Token** (`https://coach.paulrigger.ddnsfree.com/mcp`): nur mit `Authorization: Bearer $COACH_MCP_TOKEN`.
  Ohne gesetzten Token antwortet `/mcp` von außen mit 403. Das App-Login (Cookie) gilt für `/mcp` nicht.

## Freischalten am Pi (nach Pauls Freigabe, Arbeitsregeln beachten)

1. Pfad erzeugen und in die Coach-`.env` eintragen: `COACH_MCP_PFAD=$(openssl rand -hex 24)`.
   Danach den Container neu erstellen (Paul, nicht über den Sync, weil nur die `.env` sich ändert).
2. Test von außen: `curl -s -X POST https://coach.paulrigger.ddnsfree.com/<COACH_MCP_PFAD>/mcp -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`
   Ohne Token muss eine Werkzeugliste kommen. Ein falscher Pfad gibt 404.
3. In Claude als Connector mit der URL aus Punkt 2 (ohne `tools/list`) hinzufügen und `get_equipment` prüfen.
   Caddy wird dafür nicht geändert.

## Prompt für den Monatsjob (geplanter Task in Claude, erst wenn der Connector läuft)

> Coach-Monatsjob. Nutze den Connector coach-mcp.
> 1. Lies `get_equipment` (nur aktive Geräte), `get_exercises`, `list_workouts` und `get_sessions` (60 Tage).
> 2. Kategorien im Wechsel: in ungeraden Monaten kettlebell, strength, mobility; in geraden hyrox, bodyweight, cardio. Je Kategorie 2 neue Workouts.
> 3. Keine Dubletten zu bestehenden Workouts. Was nie gestartet oder mit Daumen runter bewertet wurde, nicht in ähnlicher Form wiederholen.
>    Auf Balance achten: Drücken/Ziehen, Knie/Hüfte, hart/locker.
> 4. Vorhandene Übungen wiederverwenden. Neue nur mit kurzen Stichworten (höchstens 5) und ohne Video-Link.
> 5. Grundidee: Nur Einheiten, die Coach selbst führt (Kettlebell, Kraft, Hyrox zuhause ohne Laufen und Burpees, Eigengewicht, Mobility).
>    Keine Läufe oder Ausfahrten mit Vorgaben, kein Rudern ohne exaktes SmartRow-Preset, keine Intervalle für Garmin oder MyWhoosh.
> 6. Jedes Workout zuerst mit `check_import` prüfen, dann mit `create_workout` als Entwurf anlegen.
> 7. Zum Schluss kurz berichten: neue Entwürfe mit einem Satz je Workout, und pro neuem Workout höchstens ein altes, das Paul pausieren könnte (mit Grund).

## Prompt für den Notizen-Job (geplanter Task in Claude, täglich am Abend)

> Coach-Notizen-Job. Nutze den Connector Paulrigger_MCP (coach-mcp).
> 1. `get_sessions` mit `days: 14` und `open_notes: true`. Keine offenen Notizen: kurz „Keine neuen Notizen“ melden und Ende.
> 2. Je Notiz entscheiden, ob sie eine Änderung am Workout verlangt (Pause, Wiederholungen, Dauer, Runden, Gewicht, Übung tauschen,
>    Hinweis zur Ausführung als Notiz an der Übung). Reine Kommentare („war anstrengend“) ändern nichts.
> 3. Für Änderungen: `get_workout` lesen, nur das Verlangte ändern, mit `update_workout` speichern (ganze `items`-Liste zurückgeben).
>    Neue Übungen nur, wenn die Notiz sie klar nennt (`get_exercises`, sonst `create_exercise`). Geräte-Workouts (Garmin, Ausfahrt, SmartRow) nicht ändern.
>    Mehrdeutiges oder Größeres (neues Workout, Plan) nicht umsetzen, sondern im Ergebnis als Vorschlag nennen.
> 4. Jede bearbeitete Notiz mit `mark_note_handled` abschließen, `result` als ein Satz für Paul (vorher → nachher, oder „nichts geändert: …“).
> 5. Bericht: je Notiz eine Zeile, was geändert wurde.

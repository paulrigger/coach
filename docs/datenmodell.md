# Datenmodell

SQLite in `DATA_DIR/coach.db`, Schema und Migrationen in `src/server/db.ts`. Die Datenbank ist die einzige Wahrheit auf dem Server.

## Tabellen

| Tabelle | Inhalt |
|---|---|
| `equipment` | Geräte: Name, Art (`EQUIPMENT_CATEGORIES`), Standort (Zuhause/Unterwegs/Studio), aktiv, mobil (`portable`), Gewichte |
| `exercises` | Übungen: Name, Ort, einseitig, Hinweise (`cues`), Fehler (`common_mistakes`), Kurzbeschreibung |
| `exercise_equipment` | Welche Übung welches Gerät braucht |
| `workouts` | Workouts: Name, Kategorie, Format (strength/flow/circuit/guided), Ort, Intensität, Minuten, Status (draft/active/paused), Quelle (manual/claude/seed), `hint` (SmartRow-Preset), `runs_on` (garmin/smartrow/mywhoosh/free), `deleted_at` |
| `workout_items` | Schritte eines Workouts: Position, Block, Übung oder Label, Sätze, Wiederholungen, Dauer, Distanz, Zielgewicht, Zone, Pause, Notiz |
| `daily_suggestions` | Gespeicherte Heute-Vorschläge je Tag und Ort, mit den Eingaben (`inputs_json`) zum Erkennen veralteter Vorschläge |
| `plans` | Pläne mit Zeitraum (`valid_from`, `valid_to`) und Status (draft/active/paused) |
| `plan_workouts` | Zuordnung Plan ↔ Workout |
| `sessions` | Durchgeführte Einheiten: UUID, Workout-Snapshot (JSON), Beginn, Ende, RPE, Daumen, Sterne, Notiz, `garmin_activity_id` |
| `session_entries` | Einzelne Eingaben einer Einheit: Schritt, Runde/Satz, Art (`set`, `round`, `station`, `step`, `rest`), Wiederholungen, Gewicht, Dauer |
| `garmin_daily` | Tageswerte: Readiness, Schlaf, HRV, Erholungszeit, Belastung (JSON) |
| `garmin_activities` | Garmin-Aktivitäten: Typ, Name, Beginn, Dauer, Ø-/Max-Puls, Rohdaten |
| `manual_activities` | Einheiten ohne Uhr (Ski, Klettern, Wandern, Sonstiges): Datum (Wiener Tag), Art, Minuten, RPE, Notiz. Angelegt und korrigiert über App und Coach-Chat (MCP) |
| `settings` | Schlüssel-Wert: Wetter-Standort, Schwellen-Abweichungen |
| `seed_marks` | Welche einmaligen Migrationen schon gelaufen sind (Marke je Migration) |

## Entscheidungen, die vom Auftrag abweichen

- `daily_suggestions.location` (studio/home/away): Die Auswahl bleibt pro Ort stabil.
- `session_entries.kind`: Runden, Stationen und Pausen sind unterscheidbar.
- Gelöschte Workouts bleiben mit `deleted_at` erhalten. Verlauf und noch nicht synchronisierte Einheiten verweisen darauf.
- Verlauf hat eigene Löschung (`DELETE /api/sessions/:uuid`). Garmin-Aktivitäten werden nie gelöscht, sie kommen beim Abruf zurück.

## Regeln für Änderungen am Schema

1. Neue Spalte: in `migrateColumns` mit `ALTER TABLE` ergänzen, prüfen mit `PRAGMA table_info`. `CREATE TABLE IF NOT EXISTS` ändert bestehende Tabellen nicht.
2. Neue Startdaten oder Datenkorrekturen: über `seedOnce(db, '<marke>', …)` mit eindeutiger Marke. Die Marke wird in `seed_marks` gespeichert.
3. Gelöschte Seed-Workouts werden von Migrationen nicht neu angelegt (`deleted_at` prüfen).
4. Verlauf nie umschreiben. Änderungen an alten Einheiten nur über die Oberfläche.
5. Jede Migration braucht einen Test in `api.test.ts` oder einer eigenen Datei.

# Austauschformat (Import/Export)

Ein JSON-Paket mit `exercises`, `workouts` und/oder `plans`. Gleiches Format für **Import** (Workouts → ↓ IMPORT),
**Export** (Workouts → ↑ EXPORT) und später den MCP-Server `coach-mcp`. Prüfung: `src/shared/transfer.ts`.

Alles Importierte kommt als **Entwurf**. Nichts wird automatisch aktiv, überschrieben oder gelöscht.
Ein Plan wird mit „PLAN AKTIVIEREN“ aktiv, dabei werden seine Workouts aktiv.

## Studioplan per Foto (ohne MCP)

Foto an Claude schicken mit: „Mach daraus ein Coach-Paket nach docs/austauschformat.md“. Das JSON unter Workouts → ↓ IMPORT
einfügen → PRÜFEN → SPEICHERN → beim Plan „PLAN AKTIVIEREN“.

## Beispiel

```json
{
  "version": 1,
  "exercises": [
    { "name": "Beinpresse", "location": "gym", "equipment": ["Fitnessstudio"],
      "summary": "Füße schulterbreit, langsam ablassen, kraftvoll wegdrücken.",
      "cues": ["Rücken an der Lehne", "Knie nicht ganz durchstrecken"], "mistakes": ["Becken hebt ab"] }
  ],
  "workouts": [
    { "name": "Studio A", "category": "strength", "format": "strength", "location": "gym", "intensity": "moderate", "est_minutes": 50,
      "items": [
        { "exercise": "Beinpresse", "block": "A", "sets": 3, "reps": 12, "target_weight_kg": 80, "rest_s": 90 },
        { "exercise": "Liegestütze", "block": "B", "sets": 3, "reps": 10 }
      ] }
  ],
  "plans": [
    { "name": "Studio Jänner", "valid_from": "2027-01-01", "valid_to": "2027-01-31", "workouts": ["Studio A"] }
  ]
}
```

## Felder

| Objekt | Pflicht | Optional |
|---|---|---|
| Übung | `name` (≤ 80), `location`: gym · home · both | `summary` (≤ 160), `cues` (≤ 5), `mistakes` (≤ 2), `equipment` (Gerätenamen wie in den Einstellungen), `unilateral` |
| Workout | `name` (neu, eindeutig), `category`: cardio · rowing · strength · kettlebell · hyrox · bodyweight · mobility, `format`: strength · flow · circuit · guided · emom, `location`: gym · home · away · any, `intensity`: easy · moderate · hard, `est_minutes` (1–300), `items` (1–40) | `rounds` (1–20), `rest_between_rounds_s` (0–900), `hint` (≤ 300), `runs_on`: garmin · smartrow · mywhoosh · free |
| Schritt (item) | `exercise` (Name, vorhanden oder im Paket) oder `label` | `block` (A, B …), `sets`, `reps`, `duration_s`, `distance_m`, `target_weight_kg`, `target_zone` (Z1–Z5), `rest_s`, `note` |
| Plan | `name` (neu), `workouts` (Namen, vorhanden oder im Paket) | `valid_from`, `valid_to` (JJJJ-MM-TT) |

Namen von Übungen, Geräten und Workouts: Groß-/Kleinschreibung egal. Unbekannte Geräte sind ein Fehler (erst in den Einstellungen anlegen).

## Regeln aus der Grundidee (werden geprüft)

- `runs_on: garmin` (Laufen) und `free` (Ausfahrt): **keine** Dauer, Distanz, Zone, Sätze oder Wiederholungen. Das entscheidet die Uhr bzw. Paul.
- `runs_on: smartrow`: `hint` muss das exakte SmartRow-Preset nennen. Nichts, was man im Builder anlegen müsste.
- Workouts ohne `runs_on` führt Coach selbst durch (Kettlebell, Hyrox, Kraft, Eigengewicht, Mobility).

### EMOM (`format: "emom"`)

Every minute on the minute: jede Übung startet zu Beginn ihres Intervalls, die Wiederholungen werden darin gemacht, der Rest ist Pause.
`rounds` = Anzahl Runden (Pflicht), je Item `reps` (Pflicht) und optional `duration_s` als Intervall (Standard 60 s, 10–600).
Keine `rest_between_rounds_s`, keine `sets`. Dauer = Runden × Summe der Intervalle. Coach führt nach Uhr: Ansage „Runde, Übung, Wiederholungen“,
Piep 3-2-1 vor jedem Intervallende.

```json
{ "name": "Rücken EMOM", "category": "kettlebell", "format": "emom", "location": "home", "intensity": "moderate", "est_minutes": 20, "rounds": 5,
  "items": [ { "exercise": "Gorilla Rows", "reps": 10, "note": "5 je Seite" }, { "exercise": "Pullover im Knien", "reps": 10 },
             { "exercise": "Swings", "reps": 15 }, { "exercise": "Halos (abwechselnd)", "reps": 10, "note": "5 je Seite" } ] }
```

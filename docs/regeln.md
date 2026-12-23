# Regeln

Alle Schwellen stehen in `src/shared/rules.ts` (`RULES`). Sie sind Startwerte und werden nach Erfahrung angepasst.
Jede Regel hat einen Test in `rules.test.ts`.

## Heute-Empfehlung

Quellen: `rules.ts` (Tageslimit), `pick.ts` (Kartenauswahl), `service.ts` (Zusammenbau und Cache).

### 1. Tageslimit

Es startet bei „hart“. Jede zutreffende Regel deckelt es, es gilt die strengste.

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
- „Hart“ heißt RPE ≥ 8 oder Ø-Puls ab 150 (`hardHrAvg`, ≈ 89 % der Laktatschwelle bei 168 bpm).
- Hoch aerob zu gering: Der Belastungsfokus schiebt eine passende Ausdauer-Einheit nach vorn. Das Tageslimit bleibt davon unberührt.

### 2. Kartenauswahl (`pickCards`)

3–4 Karten aus aktiven Workouts:
1. Passend zum Tageslimit zuerst, Einheiten darüber danach.
2. Innerhalb davon: am längsten nicht gemacht zuerst, nie gemacht ganz vorne, Gleichstand zufällig.
3. Eine Karte je Kategorie, dann auffüllen.
4. Mindestens eine lockere Option.

Eine Karte ist die Empfehlung und wird hervorgehoben. Ihre Begründung nennt die zutreffenden Regeln mit Zahlen.

### 3. Wann neu berechnet wird

Garmin wird alle 30 Minuten abgerufen. Vorschläge werden beim Öffnen der App gespeichert, pro Tag und Ort.
Neu berechnet werden sie nur, wenn sich Tageslimit, Belastungsfokus oder Wetter ändern, ein Training abgeschlossen wird, oder wenn „Andere Vorschläge“ getippt wird.

### 4. Nach einem Training am selben Tag (`afterDone`, `doneToday`)

- Heute zeigt oben die Erledigt-Karte: was gemacht wurde, Dauer, RPE, Sterne, ob die Uhr mitlief (Garmin-Aktivität zugeordnet).
- Weitere Vorschläge sind zugeklappt („Noch was Kleines?“), höchstens drei, nur passende (keine „zu harten“ zum Auffüllen).
- Obergrenze: nach einer harten Einheit (RPE ≥ 8, Ø-Puls ≥ 150, oder ohne RPE ein hartes Workout) höchstens locker, sonst höchstens mittel.
- Heute erledigte Workouts kommen nicht noch einmal.
- **Ohne Uhr aufgezeichnet:** Garmin kennt das Training nicht (Belastungsfokus, Erholungszeit bleiben unverändert). Coach rechnet es trotzdem ein:
  harte Einheit für die 24-h-Regel, Rotation („zuletzt“), Obergrenze am selben Tag. Die Karte sagt das ausdrücklich.
- Beim Start fragt Coach per Ansage „Garmin gestartet?“ und zeigt drei Minuten lang einen Hinweis.
Ein Morgenjob ist bewusst nicht vorhanden, der 30-Minuten-Abruf deckt den Morgen ab.

## Ort und Wetter

- **Zuhause** ist alles da außer Studio. **Unterwegs** fragt Heute einmal am Tag „Was hast du dabei?“. Zur Auswahl stehen mobile Geräte
  (`src/shared/place.ts`). Vorschläge kommen nur für Workouts, deren Geräte dabei sind.
- Draußen-Einheiten (Ort „unterwegs“) brauchen zusätzlich passendes Wetter (`outdoorCheck` in `src/shared/weather.ts`):
  Temperatur 5–30 °C, Wind bis 35 km/h, Regenwahrscheinlichkeit bis 30 %. Tageslicht: „Noch zu dunkel“, solange weniger als
  60 min nach Sonnenaufgang sind. „Bald dunkel“, wenn bis Sonnenuntergang weniger als Dauer + 30 min bleiben.
- **Laufen** (`runs_on = garmin`): Die Uhr gibt Pace und Dauer vor. Coach schlägt den Lauf nur vor, wenn 60 min + 30 min Puffer vor
  Sonnenuntergang bleiben.
- **Ausfahrten** (`runs_on = free`): keine Watt, keine Zone, keine Dauer. Die Dauer (Rennrad 90, sonst 60 min) gilt nur für die Tageslicht-Regel.

## Rudern

Nur Einheiten, die es in SmartRow exakt als Preset gibt oder die als einfache Zeitfahrt laufen. Die Presets stehen im Hinweisfeld
(`hint`) des Workouts, z. B. „Intermediate › 04“.

## Begriffe im Ablauf (`src/shared/structure.ts`)

- **EMOM:** jede Minute (bzw. jedes Intervall) startet die nächste Übung; Wiederholungen darin, der Rest ist Pause. Läuft nach Uhr weiter,
  „weiter“ per Sprache wirkt hier nicht. Dauer = Runden × Intervalle.


- **Runde:** alle Übungen einmal nacheinander (Flow, Zirkel). **Pause nach jeder Runde**, nicht nach der letzten.
- **Satz:** dieselbe Übung mehrmals (Kraft, Intervalle, geführt). Kraft: Pause nach jedem Satz. Geführt: Pause zwischen den Sätzen.
- Jede Zeile hat die Form „3 Sätze × 8 Wdh. · Pause 1 min 30 s nach jedem Satz · Zone 4 · Hinweis“.
- **Minuten = Inhalt:** `estimateMinutes` rechnet die Dauer wie der Runner (Wdh. 3 s, 500 m ≈ 2 min, 10 s Wechsel, „je Seite“ doppelt).
  Der Import warnt bei Abweichung über 35 % und bei Einheiten unter 10 min.

## Harte Einheit und Rotation (Garmin-Aktivitäten)

- Coach-Trainings: „hart“ nach RPE oder Ø-Puls. Uhr-Aktivitäten zählen über den Ø-Puls.
- Regel „letzte harte Einheit“ (`hoursSinceLastHard`, `src/shared/activity.ts`): Coach-Trainings und Uhr-Aktivitäten der letzten 7 Tage.
- **Rotation:** `running`, `trail_running`, `treadmill_running` zählen für „Laufen“, `road_biking` für „Ausfahrt Rennrad“,
  `gravel_cycling` für Gravel, `mountain_biking` für MTB. Allgemeines `cycling` (Alltagsfahrten) zählt bewusst nicht.

## Ansagen im Training (`src/shared/voice.ts`)

- Die laufende Zeitphase (Pause, Satzpause, geführter Schritt, Station, Flow-Runde) erzeugt geplante Ansagen.
- Zu Beginn „Pause, 1 Minute 30. Danach: …“, „Runde 3 von 5“, „Letzte Runde“, ab 2 min „Halbzeit“ und „Noch 10 Sekunden“, vor jedem Ende auf Zeit drei kurze Pieptöne (3-2-1) statt gesprochener Zahlen.
- Veraltetes wird nicht nachgeholt: Zahlen nach 0,9 s, Ansagen nach 4 s verworfen.
- Der Stumm-Knopf im Training schaltet Ansagen und Signalton gemeinsam ab. Die Einstellungen bleiben unverändert.
- Audio: Coach hält die Audio-Session **nur während einer Ansage oder eines Signaltons**, danach `ambient` und AudioContext angehalten, damit Spotify weiterspielt.
  Einstellung „Musik bei Ansagen“: LEISER (`transient`, Standard, folgt dem Stumm-Schalter) oder PAUSE (`playback`, Ansage auch bei stummem iPhone).
  Nie eine Session über das ganze Training halten: Dann bleibt Spotify nach der ersten Ansage pausiert.
  Das wirkt nur im Vordergrund mit Display an.

## Bewertung und Fortschritt

- Einheiten bekommen RPE (1–10), Daumen und Sterne (1–5, wie es sich angefühlt hat).
- `get_progress` (MCP) liefert Sätze, Wiederholungen, Gewicht und Zeit je Übung und Trainingstag.
- Steigerungsregeln für Monatspläne stehen im Prompt in `docs/mcp.md`, nicht im Code.

## Anpassen (`src/shared/edit.ts`)

- **Workouts › Detail › BEARBEITEN:** Name, Runden, Rundenpause, je Übung Sätze, Wiederholungen / Zeit / Strecke, Gewicht, Pause, Notiz;
  Übungen hinzufügen, entfernen, verschieben. Gespeichert wird nur mit Verbindung; Minuten werden neu berechnet, `edited_at` gesetzt.
- **Im Training › ANPASSEN:** nur Zahlen und Notizen (Reihenfolge bleibt, damit der Fortschritt stimmt). Gilt sofort für diese Einheit;
  „Auch im Workout speichern“ schreibt es zusätzlich ins Workout. Eine laufende Rundenpause wird auf die neue Länge gesetzt.
  Laufende Pausen auch direkt mit −15 / +15 s (Runden- und Satzpausen).
- Gesperrt (Grundidee): Workouts, die auf dem Gerät laufen (Garmin-Lauf, Ausfahrt, SmartRow). Dort anpassen.
- Der Verlauf bleibt unberührt: jede Einheit hat ihre eigene Kopie des Workouts.

## Spracheingabe im Training (`web/src/lib/listen.ts`, `matchNext`)

- Mikrofon-Knopf oben im Training, Standard aus, Einstellung bleibt auf dem Gerät.
- Erkannt werden „weiter“, „next“, „nächste (Übung)“, „geschafft“, „fertig“.
- Wirkung wie der Fertig-Knopf: Runde fertig (Flow), Station fertig (Zirkel), Wiederholungs-Schritt fertig (geführt);
  in einer Pause wird die Pause übersprungen. Schritte auf Zeit laufen von selbst und reagieren nicht; Kraftsätze werden weiter getippt
  (Gewicht und Wiederholungen je Satz).
- Bestätigung: kurzer Piep und Zeile „ERKANNT: WEITER“. Nicht passend: Zeile „hier nur per Tipp“.
- Während Coach selbst spricht, wird nichts ausgewertet; nach einem Treffer 1,5 s Sperre. iOS beendet die Erkennung immer wieder selbst,
  Coach startet sie dann neu (gebremst bei vielen Neustarts). Ruht während „Training beenden“ und „Anpassen“.

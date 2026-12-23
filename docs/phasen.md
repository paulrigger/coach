# Entstehung in Phasen (Rückblick)

Der Auftrag war in vier Phasen gegliedert. Nach jeder Phase wurde der Stand vom Auftraggeber getestet, bevor die nächste begann.
Dieses Dokument hält fest, was jeweils umgesetzt wurde. Den aktuellen Stand beschreibt die übrige Dokumentation.

## Phase 1: Tracken

Umgesetzt: Login, Geräte (an/aus, umbenennen, Gewichte, ergänzen), Startdaten und Entwürfe, alle vier Formate (Kraft, Flow, Zirkel, geführt),
Übungshilfe (lesen; bearbeiten nur mit Verbindung), Heute-Karten ohne Garmin, Offline-Speicherung und Synchronisation, Verlauf, Backup.

## Phase 2: Garmin

- Lesend über den Garmin-MCP (`GARMIN_MCP_URL`). Nur `get_*`-Werkzeuge, keine Schreibzugriffe.
- Abruf höchstens alle 30 Minuten, bei Fehler 5 Minuten Sperre.
- Gespeichert: Readiness, Schlaf, HRV, Erholung, Belastungsfokus und Aktivitäten. Zuordnung zu Einheiten per Zeitfenster ±15 min.
- Heute-Empfehlung mit Begründung aus Garmin-Werten. Ohne Garmin läuft alles weiter, nur ohne Garmin-Werte.
- Ein Morgenjob wurde nach der Abwägung nicht gebaut: Der 30-Minuten-Abruf deckt den Morgen ab.

## Phase 3: Claude-Anbindung

- Austauschformat als JSON für Übungen, Workouts und Pläne, mit Prüfung und Vorschau vor dem Speichern (`docs/austauschformat.md`).
- Export aller Workouts als JSON.
- Pläne: anzeigen, aktivieren, pausieren. Kein Löschen.
- MCP-Server `coach-mcp` (`docs/mcp.md`): lesen, prüfen, Workouts und Pläne als Entwurf anlegen. Kein Lösch- oder Aktivierwerkzeug für Claude.
- Zugang über einen geheimen Pfad (`COACH_MCP_PFAD`), wie beim Garmin-MCP, über Caddy ohne Zusatzschritt.
- Später dazu: Bewertung der Einheiten mit Sternen, Fortschritt je Übung (`get_progress`), Pläne nach Datum aktiv bzw. pausiert.

## Phase 4: nur bei Bedarf

Web-Push, Gewichtsverlauf und Rundenzeiten sind nicht umgesetzt.

## Entscheidungen, die im Lauf getroffen wurden

- **Rudern als eigene Kategorie** mit sechs isolierten Einheiten (keine Hyrox-Kombinationen).
- **Wetter:** Open-Meteo, dieselbe Quelle und dieselben Variablen (`FORECAST_LAT/LON`) wie beim Smarthome-Projekt. Der Standort ist in der App wählbar.
- **Ort:** keine Filter „zuhause/unterwegs“ mehr, sondern eine Dabei-Auswahl nur unterwegs.
- **Ton:** Ansagen mit iOS-Stimme, Audio-Session nur während der Ansage (Musik leiser oder kurz pausiert, danach spielt sie weiter).
- **Löschen:** Workouts und Verlaufseinträge löschbar, Garmin-Aktivitäten nicht.
- **Pläne:** werden nach Datum automatisch aktiv oder pausiert. Von Hand pausierte Pläne bleiben pausiert.

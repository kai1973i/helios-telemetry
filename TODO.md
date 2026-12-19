# TODO – HELIOS Telemetry

Umsetzungsplan als Checkliste. Reihenfolge von oben nach unten.

## Phase 0 – Projekt-Grundgerüst

- [x] Vite + React + TypeScript + Tailwind eingerichtet
- [x] Dunkles Grundlayout: Kopfleiste, Tabs, drei Spalten
- [x] README und TODO-Liste angelegt

## Phase 1 – Grundgerüst und Design

- [x] Farbsystem festlegen (Hintergrund, Karten, Akzente grün/blau/orange/rot)
- [x] Kopfleiste: Logo, Workspace-Auswahl, Status „LIVE STREAMING“
- [x] Kopfleiste: Grid-Schalter, „Add Plugin“, „Save Preset“, Uhrzeit, Suche
- [x] Tab-Leiste mit 6 Tabs und „+ New Tab“
- [x] Drei-Spalten-Layout final ausarbeiten

## Phase 2 – Linke Plugin-Leiste

- [x] Liste „Installed“ / „Available Plugins“ mit Icon, Name, Untertitel, Ziehgriff
- [x] Buttons unten: „Drag onto grid to add“

## Phase 3 – Widgets

Jedes Widget: eigener Rahmen mit Titel, Version, Zahnrad, Schließen-Button.

- [x] **Solar Wind Velocity**: großer Wert, Trend-Badge, Speed-Gauge, Linienchart mit Min/Max
- [x] **Interplanetary Magnetic Field (Bz)**: Halbkreis-Gauge, Schwellwert-Warnung, Bx/By/Bz, Sparkline
- [x] **Kp-Index Tracker**: Balkenchart, aktueller Kp-Wert, Bewertung, Trendtext
- [x] **Aurora Oval Projection**: Globus mit Oval, Längengrade, Zoom, Opazitäts-Slider, Ansichts-Schalter
- [x] **Solar Flare Flux (GOES-Xray)**: Log-Achse A–X, Kurve, Peak-Marker, Zeitleiste
- [x] **Satellite Sensor Health**: 4 Karten (DSCOVR, SOHO, ACE, GOES-16) mit Latenz- und Thermal-Status
- [x] **Live Telemetry Alert Log**: Liste mit Zeit, Quelle, Schweregrad-Tag, Bearbeiten/Löschen

## Phase 4 – Rechte Konfigurationsleiste

- [x] Einstellungen für das gewählte Widget
- [x] Schalter, Einheiten-Auswahl, Schieberegler (Schwellwert, Aurora-Threshold, Polling Rate)
- [x] „Update Widget“ übernimmt Werte ins Widget

## Phase 5 – Interaktion

- [x] Widget aus linker Leiste ins Raster ziehen
- [x] Widget im Raster verschieben
- [x] Widget schließen; Zahnrad öffnet Konfiguration
- [x] Tabwechsel zeigt andere Widget-Sets
- [x] „Customizable Grid“ / „Save Preset“: Layout speichern und laden (localStorage)

## Phase 6 – Daten und Live-Gefühl

- [x] Beispieldaten mit Timer, damit Werte und Diagramme live wirken
- [ ] Optional: echte NOAA-SWPC-Daten (Solar Wind, Kp, GOES-Röntgen, Aurora)
- [ ] Polling Rate aus der Konfiguration mit dem Datentimer verbinden (aktuell fester 2-s-Takt)

## Phase 7 – Feinschliff und Prüfung

- [ ] Responsives Verhalten für kleinere Fenster im Browser prüfen
- [x] Leuchtende Akzente wie im Bild
- [x] Build prüfen (`npm run build`)
- [ ] Seite im Browser vollständig durchklicken (Drag & Drop, Preset-Reload, Tabs)

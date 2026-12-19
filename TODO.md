# TODO – HELIOS Telemetry

Umsetzungsplan als Checkliste. Reihenfolge von oben nach unten.

## Phase 0 – Projekt-Grundgerüst

- [x] Vite + React + TypeScript + Tailwind eingerichtet
- [x] Dunkles Grundlayout: Kopfleiste, Tabs, drei Spalten
- [x] README und TODO-Liste angelegt

## Phase 1 – Grundgerüst und Design

- [ ] Farbsystem festlegen (Hintergrund, Karten, Akzente grün/blau/orange/rot)
- [ ] Kopfleiste: Logo, Workspace-Auswahl, Status „LIVE STREAMING“
- [ ] Kopfleiste: Grid-Schalter, „Add Plugin“, „Save Preset“, Uhrzeit, Suche
- [ ] Tab-Leiste mit 6 Tabs und „+ New Tab“
- [ ] Drei-Spalten-Layout final ausarbeiten

## Phase 2 – Linke Plugin-Leiste

- [ ] Liste „Installed“ / „Available Plugins“ mit Icon, Name, Untertitel, Ziehgriff
- [ ] Buttons unten: „Drag onto grid to add“

## Phase 3 – Widgets

Jedes Widget: eigener Rahmen mit Titel, Version, Zahnrad, Schließen-Button.

- [ ] **Solar Wind Velocity**: großer Wert, Trend-Badge, Speed-Gauge, Linienchart mit Min/Max
- [ ] **Interplanetary Magnetic Field (Bz)**: Halbkreis-Gauge, Schwellwert-Warnung, Bx/By/Bz, Sparkline
- [ ] **Kp-Index Tracker**: Balkenchart, aktueller Kp-Wert, Bewertung, Trendtext
- [ ] **Aurora Oval Projection**: Globus mit Oval, Längengrade, Zoom, Opazitäts-Slider, Ansichts-Schalter
- [ ] **Solar Flare Flux (GOES-Xray)**: Log-Achse A–X, Kurve, Peak-Marker, Zeitleiste
- [ ] **Satellite Sensor Health**: 4 Karten (DSCOVR, SOHO, ACE, GOES-16) mit Latenz- und Thermal-Status
- [ ] **Live Telemetry Alert Log**: Liste mit Zeit, Quelle, Schweregrad-Tag, Bearbeiten/Löschen

## Phase 4 – Rechte Konfigurationsleiste

- [ ] Einstellungen für das gewählte Widget
- [ ] Schalter, Einheiten-Auswahl, Schieberegler (Schwellwert, Aurora-Threshold, Polling Rate)
- [ ] „Update Widget“ übernimmt Werte ins Widget

## Phase 5 – Interaktion

- [ ] Widget aus linker Leiste ins Raster ziehen
- [ ] Widget im Raster verschieben
- [ ] Widget schließen; Zahnrad öffnet Konfiguration
- [ ] Tabwechsel zeigt andere Widget-Sets
- [ ] „Customizable Grid“ / „Save Preset“: Layout speichern und laden (localStorage)

## Phase 6 – Daten und Live-Gefühl

- [ ] Beispieldaten mit Timer, damit Werte und Diagramme live wirken
- [ ] Optional: echte NOAA-SWPC-Daten (Solar Wind, Kp, GOES-Röntgen, Aurora)

## Phase 7 – Feinschliff und Prüfung

- [ ] Responsives Verhalten für kleinere Fenster
- [ ] Leuchtende Akzente wie im Bild
- [ ] Build prüfen und Seite im Browser ansehen

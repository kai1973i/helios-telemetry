# HELIOS Telemetry

Modular Space Weather Dashboard – ein dunkles, plugin-basiertes Dashboard für Weltraumwetter mit Plugins, Widgets und konfigurierbarem Raster.

## Stand

Die Desktop-UI steht mit allen sieben Widgets und Beispieldaten:

- **Host-Shell**: Kopfleiste mit Logo, Workspace-Auswahl, „LIVE STREAMING“-Badge, Layout-Schalter (Customizable / Fixed Grid), „+ Add Plugin“, „Save Preset“, Zeitstempel und Suche. Tab-Leiste mit sechs Tabs und „+ New Tab“.
- **Linke Sidebar** (einklappbar): durchsuchbare Plugin-Liste mit Ziehgriffen. Plugins lassen sich ins Grid ziehen, per „+“ oder Doppelklick hinzufügen.
- **Haupt-Grid**: sieben echte Widgets (Solar Wind Velocity, IMF Bz, Kp-Index, Aurora Oval Projection, Solar Flare Flux, Satellite Sensor Health, Live Telemetry Alert Log) mit eigenen SVG-Charts, Gauges und Polarkarte. Jedes Widget hat Version, Zahnrad und Schließen-Button.
- **Rechter Inspector** (einklappbar): schema-getriebene Konfiguration für das ausgewählte Widget (Toggles, Einheiten-Umschalter km/s ↔ mph, Slider, Select) mit „Update Widget“.
- **Live-Daten**: Beispieldaten aktualisieren sich alle 2 Sekunden (mit Timer-Cleanup). „Save Preset“ speichert das Layout in localStorage und stellt es beim Neuladen wieder her.

Die nächsten Schritte stehen in [TODO.md](TODO.md).

## Entwicklung

```bash
npm install
npm run dev
```

Build prüfen:

```bash
npm run build
```

## Struktur

- `src/App.tsx` – Zustand, Tabs, Layout, Drag & Drop, Preset
- `src/data/plugins.ts` – Plugin-Metadaten, Konfigurations-Schemas, Start-Tabs
- `src/hooks/useTelemetry.ts` – simulierte Live-Telemetrie
- `src/components/` – TopBar, TabBar, Sidebar, Inspector, WidgetFrame, Icon
- `src/components/widgets/` – die sieben Widgets und der Renderer

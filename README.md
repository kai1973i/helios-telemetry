# HELIOS Telemetry

Modular Space Weather Dashboard – ein dunkles, plugin-basiertes Dashboard für Weltraumwetter mit Plugins, Widgets und konfigurierbarem Raster. Das Projekt besteht aus einem React-Frontend (Vite, TypeScript, Tailwind CSS) und einem Node/TypeScript-Backend (Telemetrie-Stream, Plugin-Registry, Presets, Alerts, Substorm-Inferenz).

## Stand

- **Host-Shell**: Kopfleiste mit Logo, Workspace-Auswahl, Stream-Status, Layout-Schalter, „+ Add Plugin“, „Save Preset“, Zeitstempel und Suche. Tab-Leiste mit Tabs aus dem Backend-Workspace und „+ New Tab“.
- **Linke Sidebar** (einklappbar): Plugin-Liste aus der Backend-Registry mit Ziehgriffen, Drag & Drop und „+“.
- **Haupt-Grid**: sieben Widgets (Solar Wind Velocity, IMF Bz, Kp-Index, Aurora Oval Projection, Solar Flare Flux, Satellite Sensor Health, Live Telemetry Alert Log) mit SVG-Charts, Gauges und Polarkarte.
- **Rechter Inspector** (einklappbar): schema-getriebene Konfiguration aus dem Backend-`configSchema` mit „Update Widget“. Speichert per API mit ETag/Version.
- **Backend-Anbindung**: Plugins, Configs, Workspace-Layout und Presets kommen über die REST-API. Telemetrie und Alerts laufen über den SSE-Stream (`/api/v1/stream/sse`). „Save Preset“ legt das Preset serverseitig an oder aktualisiert es.
- **Ohne Token**: Das Frontend liest den Token nur aus `VITE_API_TOKEN`. Fehlt er, zeigt die Seite einen Read-only-Hinweis; Telemetrie bleibt live, Einstellungen und Presets werden nicht gespeichert.

## Entwicklung

Backend (Port 8787):

```bash
cd backend
npm install
npm start
```

Frontend (Port 5173, Vite-Proxy auf 8787):

```bash
npm install
npm run dev
```

Optional für Schreibzugriffe (Operator-Token nur in der Umgebung, nie committen):

```bash
VITE_API_TOKEN=<operator-token> npm run dev
```

Build prüfen:

```bash
npm run build
```

Backend-Tests:

```bash
cd backend
npm run smoke
```

## Deployment (GitHub Pages)

Der Workflow `.github/workflows/pages.yml` baut das Frontend und veröffentlicht es auf GitHub Pages:
https://kai1973i.github.io/helios-telemetry/

- Der Build nutzt `VITE_BASE=/helios-telemetry/`.
- Setze in den Repository-Einstellungen unter *Settings → Secrets and variables → Actions → Variables* die Variable `VITE_API_BASE` auf die öffentliche Backend-Adresse inklusive `/api/v1` (z. B. `https://api.example.com/api/v1`).
- Das Backend muss die Pages-Adresse per CORS erlauben (`HELIOS_CORS_ORIGINS=https://kai1973i.github.io`).
- Ohne Token ist die veröffentlichte Seite im Read-only-Modus: Live-Telemetrie funktioniert, Einstellungen und Presets werden nicht gespeichert. Keinen Operator-Token in den öffentlichen Build geben, er wäre für alle sichtbar.
- In *Settings → Pages* muss als Quelle **GitHub Actions** gewählt sein.

## Struktur

- `.github/workflows/ci.yml` – Frontend-Build, Backend-Typecheck und Smoke-Tests
- `.github/workflows/pages.yml` – Build und Deployment auf GitHub Pages
- `src/api/client.ts` – REST-Client und SSE-Verbindung
- `src/data/catalog.ts` – Plugin-Katalog aus Manifesten und Schema, Layout-Umwandlung
- `src/data/plugins.ts` – lokale Präsentations-Metadaten, Icons, Grid-Spans, Start-Tabs
- `src/hooks/useTelemetry.ts` – REST-Snapshot plus SSE-Live-Stream
- `src/components/` – TopBar, TabBar, Sidebar, Inspector, WidgetFrame, Icon, Widgets
- `backend/` – API, Ingestion, Streams, Alerts, Inferenz (siehe `backend/README.md`)
- `TODO.md` – offene und erledigte Punkte

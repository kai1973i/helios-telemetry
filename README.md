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

## Docker hinter Nginx Proxy Manager (proxy_net)

Das Compose-Setup startet zwei Container:

- `helios-frontend` (Nginx, Port 80 intern): liefert die gebaute React-App und leitet `/api/` sowie `/ws` an das Backend weiter. Der Container hängt am externen Netzwerk `proxy_net`.
- `helios-backend` (Port 8787 intern): nur im privaten Compose-Netz `internal`, nicht auf `proxy_net` und ohne veröffentlichten Host-Port. Daten liegen im Volume `helios_data`.

Voraussetzungen: Docker mit Compose, ein bestehendes Netzwerk `proxy_net` mit Nginx Proxy Manager (`docker network create proxy_net`, falls es fehlt).

Start (starke Keys statt der Entwicklungs-Tokens setzen):

```bash
export HELIOS_API_KEYS="<admin-key>:admin,<operator-key>:operator"
docker compose up -d --build
```

Nginx Proxy Manager:

- Neuen Proxy Host anlegen: Domain z. B. `helios.example.com` → Scheme `http`, Forward Hostname `helios-frontend`, Forward Port `80`.
- Unter *Advanced* → *Custom Nginx Configuration* für den SSE-Live-Stream ergänzen: `proxy_buffering off;` und `proxy_read_timeout 3600s;` (Websockets Support kann zusätzlich aktiviert werden).
- API und Stream laufen über dieselbe Domain. Deshalb bleibt `VITE_API_BASE` leer (Standard `/api/v1`), CORS ist nicht nötig. `HELIOS_CORS_ORIGINS` kann auf `https://helios.example.com` oder die eigene Domain gesetzt werden.
- Das Frontend hat keinen Token eingebaut und ist daher read-only. Live-Telemetrie funktioniert, Einstellungen und Presets werden nicht gespeichert.
- Update: `docker compose up -d --build`.

## Forgejo- und Portainer-CI/CD

`.forgejo/workflows/ci.yml` läuft in Forgejo Actions:

- Job **Test and build**: Frontend `npm ci` und `npm run build`, danach Backend `npm ci`, Typecheck, Server starten und `npm run smoke` (17 End-to-End-Checks).
- Job **Deploy on Portainer** (nur Push auf `main`): ruft den Portainer-Stack-Webhook auf und stößt ein Redeploy an.

Einrichten:

1. Forgejo Runner mit Label `docker` (Docker-Modus). Die Jobs laufen im Container `node:24-bookworm`.
2. Secret `PORTAINER_WEBHOOK_URL` im Forgejo-Repository anlegen. Die URL stammt aus Portainer → Stack → *Webhooks* → *Create stack webhook*. Fehlt das Secret, wird der Deploy-Job erfolgreich übersprungen.
3. In Portainer einen Stack per *Git Repository* anlegen: Repository-URL, Compose-Pfad `docker-compose.yml`, Umgebungsvariable `HELIOS_API_KEYS` (Pflicht, starke Keys). Optional `HELIOS_CORS_ORIGINS`, `HELIOS_DEV_ALLOW_ANONYMOUS`, `VITE_API_BASE`.
4. Das Host-Netzwerk `proxy_net` muss existieren. NPM leitet auf `helios-frontend:80` (DNS-Alias im Compose-Netz `proxy_net`).
5. Portainer baut die Images aus den `build:`-Kontexten im Stack-Repo. Wer fertige Registry-Images nutzen will, setzt `HELIOS_BACKEND_IMAGE` und `HELIOS_FRONTEND_IMAGE` in der Stack-Umgebung.

## Struktur

- `.github/workflows/ci.yml` – Frontend-Build, Backend-Typecheck und Smoke-Tests
- `.github/workflows/pages.yml` – Build und Deployment auf GitHub Pages
- `.forgejo/workflows/ci.yml` – Forgejo-Actions-CI mit Tests und Portainer-Deploy
- `Dockerfile`, `docker/nginx/default.conf`, `docker-compose.yml` – Container-Setup hinter Nginx Proxy Manager (`proxy_net`)
- `src/api/client.ts` – REST-Client und SSE-Verbindung
- `src/data/catalog.ts` – Plugin-Katalog aus Manifesten und Schema, Layout-Umwandlung
- `src/data/plugins.ts` – lokale Präsentations-Metadaten, Icons, Grid-Spans, Start-Tabs
- `src/hooks/useTelemetry.ts` – REST-Snapshot plus SSE-Live-Stream
- `src/components/` – TopBar, TabBar, Sidebar, Inspector, WidgetFrame, Icon, Widgets
- `backend/` – API, Ingestion, Streams, Alerts, Inferenz (siehe `backend/README.md`)
- `TODO.md` – offene und erledigte Punkte

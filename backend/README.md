# HELIOS // MODULAR TELEMETRY – Backend

Backend für das plugin-basierte Space-Weather-Dashboard. Es liefert die Daten und Konfiguration für die 7 Frontend-Widgets, verwaltet Plugins, Workspaces, Layout-Presets, Alerts und die Substorm-Inferenz.

Stack: **Node 24 + TypeScript (ESM)**, `node:http`, `ws` (WebSocket), `tsx` für Start/Dev. Keine externen Dienste nötig.

## Schnellstart

```bash
cd backend
npm install
npm run dev            # tsx watch src/server.ts
# oder
npm start              # tsx src/server.ts

# in einem zweiten Terminal:
npm run smoke          # 17 End-to-End-Checks gegen http://127.0.0.1:8787
```

Der Server ist standardmäßig auf `http://localhost:8787` erreichbar. CORS ist offen (`*`), anonyme Lesezugriffe sind im Dev-Modus erlaubt. Damit kann das Frontend (`npm run dev` im Root, Port 5173) sofort gegen das Backend arbeiten.

Beim ersten Start wird `backend/data/state.json` aus Seed-Daten erzeugt (Workspace „Solar Wind Analysis“ mit 6 Tabs und Widget-Positionen, 9 Plugin-Manifeste, 13 Alert-Regeln, Plugin-Konfigurationen). Die Datei ist per `.gitignore` ausgeschlossen.

### Docker

```bash
docker compose up --build   # aus dem Repo-Root, Dienst auf :8787
```

Docker Compose ist nur vorbereitet und wurde in dieser Umgebung nicht gestartet (kein Docker installiert).

## Architektur

```
backend/
  src/
    config.ts        Umgebungsvariablen, API-Keys, Pfade
    types.ts         Alle Domänentypen (Manifest, Workspace, Preset, Alert, Inferenz, Stream-Envelope)
    util.ts          Fehlerklasse HttpError, IDs, Logging, Zahlen-Helfer
    validate.ts      Kompakter JSON-Schema-Validator + Defaults aus Schema
    manifests.ts     9 Kern-Plugin-Manifeste inkl. configSchema, Manifest-Validierung
    store.ts         JSON-Datei-Persistenz, Seed-Daten, Audit, Alert-Log, Presets
    buffers.ts       RingBuffer + TimeSeriesCache (Last-Known-Good, Stale-Markierung, Historie)
    adapters.ts      Datenquellen-Adapter: Mock (DSCOVR, SOHO, ACE, GOES-16, Magnetometer, Aurora) + Replay
    ingestion.ts     Tick-Loop, Rate-Limit, Backoff, Fehlerisolierung, Satelliten-Aggregation, Metriken
    stream.ts        StreamHub: WebSocket (/ws) und SSE (/api/v1/stream/sse), Filter, Pause/Resume
    alerts.ts        AlertEngine: Threshold-, Trend-, Sensor-Ausfall- und Inferenz-Regeln, Dedupe
    webhooks.ts      Webhook-Versand mit Timeout, Retry, Dedupe und Queue-Tiefe
    inference.ts     Async-Worker-Queue für Substorm-Onset-Wahrscheinlichkeiten (Mock-Modell)
    metrics.ts       Zähler für /api/v1/metrics und /metrics
    routes.ts        Alle REST-Routen, Auth/RBAC, OpenAPI-Auslieferung, Fehlerformat
    server.ts        Bootstrap, Verdrahtung, Upgrade-Handler, Graceful Shutdown
  scripts/
    smoke.ts         End-to-End-Smoke-Test
    generate-replay.mjs  erzeugt data/replay.jsonl (90 Frames, M2.4-Flare, Wind-Surge)
  docs/
    openapi.yaml     OpenAPI 3.0.3 Vertrag
    ws-events.json   WebSocket-/SSE-Event-Verträge
    schemas/         JSON Schemas für Plugin-Manifest und Preset-Export
  data/
    replay.jsonl     Replay-Daten für Offline-Tests
  Dockerfile
docker-compose.yml
```

### Datenfluss

1. **Adapter** (`adapters.ts`) liefern alle ~1 s Rohwerte (Mock: deterministische Random-Walks mit periodischer Wind-Surge und M2.4-Flare; Replay: Frames aus `replay.jsonl`).
2. **Ingestion** prüft Rate-Limits, ruft Adapter isoliert in `try/catch`, schreibt frische Werte in den **TimeSeriesCache** (Ringpuffer pro Kanal, Standard 7200 Samples), setzt Backoff bei Fehlern und markiert dann die Kanäle des Adapters als `stale` (Last-Known-Good bleibt lesbar). Die Satelliten-Gesundheit wird aus den Adapter-Zuständen zu Kanal `sat.health` aggregiert.
3. **StreamHub** sendet jeden Batch als `telemetry`-Event (Stream `raw`) an SSE-/WS-Clients, gefiltert nach Kanälen und Streams, mit Pause/Resume.
4. **AlertEngine** bewertet denselben Batch gegen Regeln (Threshold, Trend, Sensor-Ausfall, Inferenz) und schreibt Alerts ins Log, sendet `alert`-Events und stößt Webhooks an (Dedupe über `dedupeKey` + Cooldown).
5. **InferenceService** läuft als getrennte Async-Queue (Default alle 5 s). Er liest nur aus dem Cache (5-Minuten-Bins über 60 Minuten), berechnet Wahrscheinlichkeiten für 15/30/45/60 Minuten und veröffentlicht sie ausschließlich auf dem Stream `inference` (`inference.substorm`). Rohkanäle enthalten keine Modellwerte.
6. **REST-Routen** lesen/schreiben Store, Cache und Services mit Auth/RBAC, Schema-Validierung und ETag-Prüfung.

### DB-/Time-Series-Wahl

- **Konfiguration/Persistenz:** JSON-Datei (`data/state.json`) mit atomarem Schreiben (temp + rename) und gebündeltem Flush (250 ms). Das reicht für Dev, Offline-Tests und ein Einzelprozess-Setup ohne DB-Server.
- **Telemetrie:** In-Memory-Ringpuffer pro Kanal (konfigurierbare Kapazität). Kein externer Time-Series-Server nötig; Replay-Daten liegen als JSONL vor.
- **Produktionspfad:** Workspaces/Presets/Plugin-Configs/Audit → PostgreSQL (JSONB-Spalten, `version` für Optimistic Concurrency). Telemetrie/Historie → TimescaleDB oder InfluxDB mit Retention-Policies. Ingestion-Entkopplung → Redis Streams oder NATS JetStream. Die Schnittstellen im Code (Adapter, Cache, Store) sind klein genug, um sie dahinter auszutauschen.

## Auth und Rollen

Tokens werden über `HELIOS_API_KEYS` gesetzt (Format `key:role,...`). Dev-Standard:

| Token             | Rolle      | Rechte |
|-------------------|------------|--------|
| `helios-admin`    | `admin`    | Alles, inkl. Custom-Plugin installieren/entfernen |
| `helios-operator` | `operator` | Configs, Workspaces, Presets, Regeln, Alerts, Webhooks, Replay, Fail-Injection, Inferenz-Jobs |
| `helios-viewer`   | `viewer`   | Nur lesen, Stream-Kontrolle für eigene Verbindung |

Header: `Authorization: Bearer <key>` oder `X-API-Key: <key>`. Für SSE/WS zusätzlich `?token=<key>`. Ungültige Tokens ergeben `401`, zu niedrige Rolle `403`. Solange `HELIOS_DEV_ALLOW_ANONYMOUS=true` (Standard) gelten Anfragen ohne Token als `viewer`. Für Betrieb `false` setzen.

## API-Überblick

Vollständiger Vertrag: [`docs/openapi.yaml`](docs/openapi.yaml), auch live unter `GET /api/v1/openapi.yaml`.

- **System:** `GET /health`, `GET /api/v1/health`, `GET /api/v1/openapi.yaml`, `GET /metrics`
- **Plugins:** `GET /api/v1/plugins`, `GET /api/v1/plugins/:id`, `POST /api/v1/plugins` (admin), `DELETE /api/v1/plugins/:id` (admin), `GET/PUT /api/v1/plugins/:id/config` (PUT mit `If-Match` oder `version`; 428/412/422)
- **Workspaces:** `GET/POST /api/v1/workspaces`, `GET/PUT /api/v1/workspaces/:id`, `GET /api/v1/workspaces/:id/tabs` (mit `activePluginCount`)
- **Presets:** `GET/POST /api/v1/presets`, `GET/PUT/DELETE /api/v1/presets/:id`, `GET /api/v1/presets/:id/export`, `POST /api/v1/presets/import`, `POST /api/v1/presets/:id/apply`
- **Telemetrie:** `GET /api/v1/telemetry/latest`, `GET /api/v1/telemetry/channels`, `GET /api/v1/telemetry/history?channel=…&window=…`, `GET /api/v1/telemetry/health`
- **Streaming:** `GET /api/v1/stream/sse`, `WS /ws`, `GET /api/v1/stream/clients`, `POST /api/v1/stream/control`
- **Alerts:** `GET /api/v1/alerts?plugin=&severity=&status=&from=&to=&q=&limit=`, `GET /api/v1/alerts/summary`, `POST /api/v1/alerts/:id/ack|resolve`, `DELETE /api/v1/alerts/:id`, `GET /api/v1/alert-rules`, `PUT /api/v1/alert-rules/:id`
- **Webhooks:** `GET/POST /api/v1/webhooks`, `DELETE /api/v1/webhooks/:id`, `POST /api/v1/webhooks/:id/test`
- **Inferenz:** `GET /api/v1/inference/substorm/latest?horizon=30`, `GET /api/v1/inference/substorm/history`, `POST/GET /api/v1/inference/substorm/jobs`, `GET /api/v1/inference/substorm/jobs/:id`
- **Adapter/Replay:** `GET /api/v1/adapters`, `POST /api/v1/adapters/:id/fail`, `POST /api/v1/replay/start|stop`, `GET /api/v1/replay/status`
- **Observability:** `GET /api/v1/metrics`, `GET /metrics`, `GET /api/v1/audit?action=&target=&limit=`

Fehlerformat: `{ "error": { "code": "…", "message": "…", "details": … } }`. Beispiele: `CONFIG_VALIDATION_FAILED` (422 mit `details.issues`), `PRECONDITION_REQUIRED` (428), `PRECONDITION_FAILED` (412 mit `details.currentVersion`/`currentEtag`), `FORBIDDEN` (403), `PLUGIN_NOT_FOUND` (404).

### Optimistic Concurrency

`GET` auf Config, Workspace, Preset liefert `ETag: "v<version>"` (plus `version`/`etag` im Body). Schreibende `PUT`-Aufrufe (und `POST …/apply`) verlangen `If-Match: "v<version>"` oder `version`/`baseVersion` im Body. Fehlt die Vorbedingung → `428`, passt die Version nicht → `412` mit aktueller Version. Jede erfolgreiche Änderung erhöht die Version und schreibt einen Audit-Eintrag.

## Live-Streams

Verträge: [`docs/ws-events.json`](docs/ws-events.json).

```bash
# SSE (gefiltert auf einen Kanal)
curl -N "http://localhost:8787/api/v1/stream/sse?channels=solar_wind.speed&streams=raw&token=helios-operator"

# WebSocket mit ws CLI oder Browser
ws://localhost:8787/ws?token=helios-operator&streams=raw,inference
```

Envelope: `{ type, stream, ts, sequence, data }`. Events: `hello`, `snapshot`, `telemetry`, `adapter_health`, `alert`, `alert_update`, `inference`, `heartbeat`, `control`, `pong`, `error`. Streams: `raw`, `inference`, `alerts`, `health`.

- **Filter:** `?channels=a,b` und `?streams=raw,inference` bei Verbindungsaufbau; später per Client-Nachricht `{type:"subscribe"|"unsubscribe", …}` (WS) oder `POST /api/v1/stream/control` (SSE, mit `clientId` aus dem `hello`-Event).
- **Pause/Resume:** `{type:"pause"}` / `{type:"resume"}` (WS) bzw. `control` mit `action: "pause" | "resume"` (SSE). Verworfene Events werden in `stream.droppedWhilePaused` gezählt.

## Kanäle und Frontend-Mapping

`GET /api/v1/telemetry/latest` liefert flache `readings` plus ein `widgets`-Objekt, das zu den Frontend-Widgets passt:

| Frontend-Widget | Backend-Daten |
|---|---|
| Solar Wind Velocity | `widgets.solarWind` (`speed` km/s, `speedMph`, `density`, `trendPct`, `history`, `thresholdWarning` aus Plugin-Config `signalThreshold`) |
| Interplanetary Magnetic Field (Bz) | `widgets.imf` (`bz`, `by`, `bx`, `bt`, `threshold`, `thresholdWarning` aus `bzThreshold`, `history`) |
| Kp-Index Tracker | `widgets.kp` (`value`, `rating`, `history`) |
| Aurora Oval Projection | `widgets.aurora` (`activity`, `payload.ovalLatitude`, `history`) + Kanal `aurora.oval.activity` |
| Solar Flare Flux (GOES-Xray) | `widgets.xray` (`flux`, `fluxClass`, `history`) |
| Satellite Sensor Health | `widgets.sats` (DSCOVR, SOHO, ACE, GOES-16 mit `latency`, `thermal`, `status`) + Kanal `sat.health` |
| Live Telemetry Alert Log | `widgets.alerts` + `GET /api/v1/alerts` + Stream-Events `alert` / `alert_update` |
| Substorm Onset Forecast (optional) | `widgets.substorm` + `GET /api/v1/inference/substorm/latest` + Stream `inference` |

Plugin-Konfigurationen im Backend entsprechen den Keys des Frontends (`unit`, `showGauge`, `signalThreshold`, `bzThreshold`, `pollingRate`, …). Die Plugin-IDs sind identisch (`solar-wind`, `imf-bz`, `kp-index`, `aurora-oval`, `xray-flux`, `sat-health`, `alert-log`, `substorm-onset-forecast`, `custom-js-plugin`).

## Graceful Degradation, Replay und Tests

```bash
# Datenquelle GOES-16 simuliert ausfallen lassen (operator)
curl -X POST http://localhost:8787/api/v1/adapters/goes-16/fail \
  -H "Authorization: Bearer helios-operator" -H "content-type: application/json" -d '{"fail":true}'
# → goes-16 wird degraded, nach 3 Fehlern down; goes.xray_flux wird stale (Last-Known-Good),
#   sat.health zeigt GOES-16 als degraded/offline, Alert "Telemetry source outage" wird erzeugt,
#   alle anderen Kanäle laufen normal weiter.

curl -X POST http://localhost:8787/api/v1/adapters/goes-16/fail \
  -H "Authorization: Bearer helios-operator" -H "content-type: application/json" -d '{"fail":false}'
```

```bash
# Replay-Modus (offline, 90 Frames in data/replay.jsonl, Loop)
curl -X POST http://localhost:8787/api/v1/replay/start -H "Authorization: Bearer helios-operator" \
  -H "content-type: application/json" -d '{"speed":4}'
curl -X POST http://localhost:8787/api/v1/replay/stop -H "Authorization: Bearer helios-operator"
```

Alert-Regeln (Seed): Bz ≤ −10 nT, Wind ≥ 650/780 km/s, Wind-Trend +45 km/s in 120 s, Kp ≥ 5/7, X-Ray ≥ M/X-Klasse, Sat-Latenz ≥ 900 ms, Sensor-Thermal ≥ 75 °C, Quellen-Ausfall, Aurora-Aktivität ≥ 0.75, Substorm-Onset-Wahrscheinlichkeit ≥ 0.65 (30 min). Jede Regel hat `cooldownMs`; Wiederholungen innerhalb des Cooldowns erzeugen keinen neuen Alert, sondern erhöhen `count`/`lastSeenAt`. Webhooks werden pro Alert und Webhook dedupliziert, mit Timeout und einem Retry zugestellt.

## Substorm-Inferenz

- Async-Queue mit Jobs (`POST /api/v1/inference/substorm/jobs`), periodischem Scheduler (Standard 5 s) und `GET …/jobs/:id`.
- Preprocessing: 5-Minuten-Bins über 60 Minuten (`features.bins = 12`, `binMinutes = 5`, `windowMinutes = 60`), Mittelwerte von Speed, Bz, Kp, X-ray, Aurora.
- Modell: heuristisches logistisches Mock-Modell (`substorm-logreg-mock-0.3.0`). Outputs für Horizonte 15/30/45/60 Minuten mit `probability`, `lower`, `upper`.
- Enthalten: `modelVersion`, `calibration` (Methode, ECE, Status, Class-Imbalance-Hinweis), `latencyMs`, `inputWatermark`, `disclaimer`.
- **Kein operatives Modell**: Nur für UI- und Pipeline-Tests. Ein echtes Modell würde als separater Worker (z. B. Python-Dienst) an dieselbe Job-Queue angebunden.

## Observability

- **Logs:** strukturiertes JSON auf stdout (`ts`, `level`, `msg`, plus Felder).
- **`GET /api/v1/metrics`:** `ingestion.lagMs`, `ingestion.pluginErrorRate`, `ingestion.ticks/samples/errors`, `inference.queueDepth/jobsDone/lastLatencyMs`, `webhook.queueDepth/deliveries/failures/deduped`, `stream.sseClients/wsClients/droppedWhilePaused`, Alert-Zusammenfassung, Adapter-Health.
- **`GET /metrics`:** Prometheus-Text (`helios_…` Zähler, `helios_adapter_up{adapter,status}`, `helios_alerts_open`).
- **Audit-Log:** `GET /api/v1/audit` für Config-, Workspace-, Preset-, Regel-, Webhook-, Plugin-, Replay- und Alert-Aktionen.

## Umgebungsvariablen

| Variable | Standard | Bedeutung |
|---|---|---|
| `HELIOS_PORT` | `8787` | HTTP/WS-Port |
| `HELIOS_HOST` | `0.0.0.0` | Bind-Adresse |
| `HELIOS_DATA_DIR` | `backend/data` | Datenverzeichnis |
| `HELIOS_STATE_FILE` | `<data>/state.json` | Persistenzdatei |
| `HELIOS_REPLAY_FILE` | `<data>/replay.jsonl` | Replay-Datei |
| `HELIOS_TICK_MS` | `1000` | Ingestion-Intervall |
| `HELIOS_REPLAY_SPEED` | `1` | Replay-Geschwindigkeit (0.25–20) |
| `HELIOS_INFERENCE_INTERVAL_MS` | `5000` | Inferenz-Intervall |
| `HELIOS_ALERT_COOLDOWN_MS` | `60000` | Fallback-Cooldown |
| `HELIOS_WEBHOOK_TIMEOUT_MS` | `3000` | Webhook-Timeout |
| `HELIOS_API_KEYS` | `helios-admin:admin,helios-operator:operator,helios-viewer:viewer` | Tokens/Rollen |
| `HELIOS_DEV_ALLOW_ANONYMOUS` | `true` | Anonyme Lesezugriffe erlauben |
| `HELIOS_CORS_ORIGINS` | `*` | Erlaubte Origins (Komma-Liste) |

## Custom-Plugins und Sandboxing

Custom-Plugins werden als Manifest installiert (`POST /api/v1/plugins`, admin). Der Server speichert nur Metadaten und `configSchema`; er führt keinen Plugin-Code aus. Manifeste mit Stream-Abos brauchen `sandbox`-Metadaten (`runtime: "isolated-js"`, `memoryLimitMb` 8–512, `timeoutMs` 10–5000, `network: false`, `allowedChannels`). Das Frontend bekommt diese Metadaten über `GET /api/v1/plugins` und kann die Ausführung im Browser/Sandbox danach begrenzen.

## Einschränkungen

- Persistenz ist eine einzelne JSON-Datei: nicht für mehrere Prozesse/Instanzen geeignet.
- Inferenz-Historie und Alert-Regel-Versionen liegen im Speicher bzw. in `state.json`; Regel-Versionen starten nach Neustart wieder bei 1.
- Kein TLS, keine Benutzerverwaltung: API-Keys sind statisch (Dev).
- Der Mock-Generator ist deterministisch und erzeugt periodisch Surge und Flare, damit Alerts und Charts testbar sind.

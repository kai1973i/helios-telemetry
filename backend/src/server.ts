import http from 'node:http'
import type { Duplex } from 'node:stream'
import { AlertEngine } from './alerts'
import { TimeSeriesCache } from './buffers'
import { config as appConfig } from './config'
import { InferenceService } from './inference'
import { Ingestion } from './ingestion'
import { Metrics } from './metrics'
import { createHandler } from './routes'
import { Store } from './store'
import { StreamHub } from './stream'
import type { Role } from './types'
import { log } from './util'
import { WebhookDispatcher } from './webhooks'

const startedAt = Date.now()
const store = new Store(appConfig.stateFile)
const cache = new TimeSeriesCache(appConfig.maxBufferSamples)
const metrics = new Metrics()

const isValidToken = (token: string | null): boolean => typeof token === 'string' && token.length > 0 && token in appConfig.apiKeys

const hub = new StreamHub(cache, metrics, {
  allowAnonymous: appConfig.allowAnonymousRead,
  isValidToken,
})

const ingestion = new Ingestion(cache, metrics, {
  tickMs: appConfig.tickMs,
  replayFile: appConfig.replayFile,
  replaySpeed: appConfig.replaySpeed,
})
ingestion.setHub(hub)

const webhooks = new WebhookDispatcher(store, metrics, appConfig.webhookTimeoutMs)
const alerts = new AlertEngine(store, cache, hub, metrics, webhooks, appConfig.alertCooldownMs)

const inference = new InferenceService(cache, hub, metrics, store, webhooks, appConfig.inferenceIntervalMs)
inference.onResult((result) => alerts.handleInference(result, Date.now()))

ingestion.onBatch((batch, now) => alerts.handleBatch(batch, now))
ingestion.onOutage((adapterId, adapterName, _status, now) => alerts.handleOutage(adapterId, adapterName, now))
ingestion.onRecovered((adapterId, adapterName, now) => {
  log('info', 'telemetry source recovered', { adapterId, adapterName, recoveredAt: now })
})

const appConfigForRoutes = {
  apiKeys: appConfig.apiKeys as Record<string, Role>,
  allowAnonymousRead: appConfig.allowAnonymousRead,
  corsOrigins: appConfig.corsOrigins,
  inferenceIntervalMs: appConfig.inferenceIntervalMs,
  alertCooldownMs: appConfig.alertCooldownMs,
  tickMs: appConfig.tickMs,
  replaySpeed: appConfig.replaySpeed,
}

const { handler, routes } = createHandler({
  store,
  cache,
  hub,
  ingestion,
  inference,
  metrics,
  webhooks: webhooks as unknown as { enqueueForAlert: Function; enqueueForInference: Function; enqueue: Function },
  alerts,
  config: appConfigForRoutes,
  startedAt,
})

const server = http.createServer((req, res) => {
  void handler(req, res)
})

server.on('upgrade', (req, socket, head) => {
  hub.handleUpgrade(req, socket as Duplex, head)
})

server.on('error', (err) => {
  log('error', 'http server error', { error: String(err) })
})

server.listen(appConfig.port, appConfig.host, () => {
  log('info', 'HELIOS telemetry backend listening', {
    url: `http://${appConfig.host}:${appConfig.port}`,
    routes: routes.length,
    tickMs: appConfig.tickMs,
    inferenceIntervalMs: appConfig.inferenceIntervalMs,
    anonymousRead: appConfig.allowAnonymousRead,
    stateFile: appConfig.stateFile,
  })
  ingestion.start()
  inference.start()
})

let shuttingDown = false
function shutdown(signal: string): void {
  if (shuttingDown) return
  shuttingDown = true
  log('info', 'shutting down', { signal })
  ingestion.stop()
  inference.stop()
  hub.close()
  store.flush()
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(0), 1500).unref()
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))

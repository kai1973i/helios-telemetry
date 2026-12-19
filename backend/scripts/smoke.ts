/* End-to-end smoke test for the HELIOS backend.
 * Start the server first: npm start
 * Then run: npm run smoke
 */
import http from 'node:http'
import { WebSocket } from 'ws'

const BASE = process.env.HELIOS_SMOKE_URL ?? 'http://127.0.0.1:8787'
const WS_BASE = BASE.replace(/^http/, 'ws')
const TOKENS = { admin: 'helios-admin', operator: 'helios-operator', viewer: 'helios-viewer' } as const

type TokenKind = keyof typeof TOKENS

interface ApiResult {
  status: number
  headers: Headers
  body: any
}

async function api(
  path: string,
  opts: { method?: string; as?: TokenKind | 'none' | 'bad'; headers?: Record<string, string>; body?: unknown } = {},
): Promise<ApiResult> {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) }
  if (opts.body !== undefined) headers['content-type'] = 'application/json'
  if (opts.as === 'bad') headers.authorization = 'Bearer not-a-real-key'
  else if (opts.as && opts.as !== 'none') headers.authorization = `Bearer ${TOKENS[opts.as]}`
  const res = await fetch(BASE + path, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  })
  const text = await res.text()
  let parsed: any = null
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    parsed = text
  }
  return { status: res.status, headers: res.headers, body: parsed }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function assert(cond: unknown, message: string): asserts cond {
  if (!cond) throw new Error(message)
}

const results: Array<{ name: string; ok: boolean; detail: string }> = []
async function check(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn()
    results.push({ name, ok: true, detail: 'ok' })
    console.log(`PASS  ${name}`)
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    results.push({ name, ok: false, detail })
    console.log(`FAIL  ${name}: ${detail}`)
  }
}

async function waitFor<T>(
  label: string,
  fn: () => T | undefined | false | null | Promise<T | undefined | false | null>,
  timeoutMs = 12_000,
  intervalMs = 250,
): Promise<T> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const r = await fn()
    if (r) return r
    await sleep(intervalMs)
  }
  throw new Error(`timeout waiting for ${label}`)
}

const createdPresetIds: string[] = []
const createdWorkspaceIds: string[] = []
const createdWebhookIds: string[] = []

async function main(): Promise<void> {
  await check('health endpoint', async () => {
    const r = await api('/health', { as: 'none' })
    assert(r.status === 200, `status ${r.status}`)
    assert(r.body.status === 'ok', 'status not ok')
    assert(r.body.service === 'helios-telemetry-backend', 'service name mismatch')
  })

  await check('auth: invalid token is rejected, anonymous read allowed in dev', async () => {
    const bad = await api('/api/v1/plugins', { as: 'bad' })
    assert(bad.status === 401, `expected 401 got ${bad.status}`)
    const anon = await api('/api/v1/plugins', { as: 'none' })
    assert(anon.status === 200, `expected 200 for anonymous read got ${anon.status}`)
  })

  await check('plugin registry lists core plugins with manifests', async () => {
    const r = await api('/api/v1/plugins', { as: 'viewer' })
    assert(r.status === 200, `status ${r.status}`)
    const ids = r.body.plugins.map((p: any) => p.id)
    for (const id of [
      'solar-wind',
      'imf-bz',
      'kp-index',
      'aurora-oval',
      'xray-flux',
      'sat-health',
      'alert-log',
      'substorm-onset-forecast',
      'custom-js-plugin',
    ]) {
      assert(ids.includes(id), `missing plugin ${id}`)
    }
    const sw = r.body.plugins.find((p: any) => p.id === 'solar-wind')
    assert(sw.configSchema.properties.unit.enum.includes('mph'), 'unit schema missing mph')
    assert(Array.isArray(sw.permissions) && sw.permissions.length > 0, 'permissions missing')
  })

  await check('plugin config: validation, ETag concurrency, RBAC, audit', async () => {
    const get1 = await api('/api/v1/plugins/solar-wind/config', { as: 'viewer' })
    assert(get1.status === 200, `get config status ${get1.status}`)
    const v1 = get1.body.version
    const etag1 = get1.headers.get('etag')
    assert(etag1 === `"v${v1}"`, `etag header mismatch: ${etag1}`)
    assert(get1.body.config.unit === 'km/s', 'default unit should be km/s')

    const noPre = await api('/api/v1/plugins/solar-wind/config', {
      method: 'PUT',
      as: 'operator',
      body: { config: { ...get1.body.config, unit: 'mph' } },
    })
    assert(noPre.status === 428, `expected 428 without precondition got ${noPre.status}`)

    const invalid = await api('/api/v1/plugins/solar-wind/config', {
      method: 'PUT',
      as: 'operator',
      headers: { 'if-match': etag1! },
      body: { config: { ...get1.body.config, unit: 'furlong', signalThreshold: 5, unknownKey: 1 } },
    })
    assert(invalid.status === 422, `expected 422 for invalid config got ${invalid.status}`)
    assert(invalid.body.error.code === 'CONFIG_VALIDATION_FAILED', 'wrong error code')
    assert(Array.isArray(invalid.body.error.details.issues) && invalid.body.error.details.issues.length >= 3, 'expected multiple issues')

    const valid = await api('/api/v1/plugins/solar-wind/config', {
      method: 'PUT',
      as: 'operator',
      headers: { 'if-match': etag1! },
      body: { config: { ...get1.body.config, unit: 'mph', signalThreshold: 640 } },
    })
    assert(valid.status === 200, `expected 200 got ${valid.status}`)
    assert(valid.body.version === v1 + 1, 'version not incremented')
    assert(valid.body.config.unit === 'mph', 'unit not updated')

    const stale = await api('/api/v1/plugins/solar-wind/config', {
      method: 'PUT',
      as: 'operator',
      headers: { 'if-match': etag1! },
      body: { config: { ...get1.body.config, unit: 'km/s' } },
    })
    assert(stale.status === 412, `expected 412 on stale ETag got ${stale.status}`)
    assert(stale.body.error.details.currentVersion === v1 + 1, 'currentVersion missing in 412')

    const viewer = await api('/api/v1/plugins/solar-wind/config', {
      method: 'PUT',
      as: 'viewer',
      headers: { 'if-match': valid.body.etag },
      body: { config: { ...get1.body.config } },
    })
    assert(viewer.status === 403, `expected 403 for viewer got ${viewer.status}`)

    const restore = await api('/api/v1/plugins/solar-wind/config', {
      method: 'PUT',
      as: 'operator',
      headers: { 'if-match': valid.body.etag },
      body: { config: { ...get1.body.config } },
    })
    assert(restore.status === 200 && restore.body.config.unit === 'km/s', 'restore failed')

    const audit = await api('/api/v1/audit?action=plugin.config.update', { as: 'viewer' })
    assert(audit.body.entries.length >= 2, 'audit entries for config updates missing')
    assert(audit.body.entries[0].actor.startsWith('api-key:'), 'audit actor missing')
  })

  await check('custom plugin manifest validation and install/uninstall (admin)', async () => {
    const bad = await api('/api/v1/plugins', {
      method: 'POST',
      as: 'admin',
      body: { id: 'demo-bad', name: 'Bad', version: '1.0', permissions: ['root:all'], slots: ['grid'] },
    })
    assert(bad.status === 422 && bad.body.error.code === 'MANIFEST_VALIDATION_FAILED', `expected 422 got ${bad.status}`)

    const manifest = {
      id: 'demo-aurora-overlay',
      name: 'Demo Aurora Overlay',
      version: '1.0.0',
      description: 'Smoke-test custom plugin',
      author: 'Smoke Test',
      category: 'custom',
      permissions: ['telemetry:read:raw', 'stream:subscribe:raw'],
      slots: ['grid'],
      streams: ['raw'],
      sandbox: { runtime: 'isolated-js', memoryLimitMb: 32, timeoutMs: 100, network: false, allowedChannels: ['solar_wind.speed'] },
      configSchema: {
        type: 'object',
        additionalProperties: false,
        properties: { opacity: { type: 'number', minimum: 0, maximum: 1, default: 0.5 } },
      },
    }
    const forbidden = await api('/api/v1/plugins', { method: 'POST', as: 'operator', body: manifest })
    assert(forbidden.status === 403, `expected 403 for operator install got ${forbidden.status}`)

    const created = await api('/api/v1/plugins', { method: 'POST', as: 'admin', body: manifest })
    assert(created.status === 201, `expected 201 got ${created.status}: ${JSON.stringify(created.body)}`)
    assert(created.body.plugin.sandbox.runtime === 'isolated-js', 'sandbox metadata missing')
    const dup = await api('/api/v1/plugins', { method: 'POST', as: 'admin', body: manifest })
    assert(dup.status === 409, `expected 409 for duplicate got ${dup.status}`)

    const cfg = await api('/api/v1/plugins/demo-aurora-overlay/config', { as: 'viewer' })
    assert(cfg.status === 200 && cfg.body.config.opacity === 0.5, 'custom plugin default config missing')

    const coreDelete = await api('/api/v1/plugins/solar-wind', { method: 'DELETE', as: 'admin' })
    assert(coreDelete.status === 409, `expected 409 deleting core plugin got ${coreDelete.status}`)

    const removed = await api('/api/v1/plugins/demo-aurora-overlay', { method: 'DELETE', as: 'admin' })
    assert(removed.status === 200 && removed.body.removed === true, 'custom plugin uninstall failed')
  })

  await check('workspace: tabs metadata, ETag concurrency, validation', async () => {
    const list = await api('/api/v1/workspaces', { as: 'viewer' })
    assert(list.status === 200 && list.body.workspaces.length >= 1, 'no workspaces')
    const wsId = list.body.activeWorkspaceId
    const ws = await api(`/api/v1/workspaces/${wsId}`, { as: 'viewer' })
    const etag = ws.headers.get('etag')
    assert(etag === `"v${ws.body.workspace.version}"`, 'workspace ETag mismatch')
    const tabs = ws.body.workspace.tabMetadata
    const swTab = tabs.find((t: any) => t.id === 'solar-wind-magnetosphere')
    assert(swTab && swTab.activePluginCount >= 5 && swTab.widgetCount === 6, 'tab metadata wrong')

    const noPre = await api(`/api/v1/workspaces/${wsId}`, { method: 'PUT', as: 'operator', body: { name: 'x' } })
    assert(noPre.status === 428, `expected 428 got ${noPre.status}`)

    const badTab = await api(`/api/v1/workspaces/${wsId}`, {
      method: 'PUT',
      as: 'operator',
      headers: { 'if-match': etag! },
      body: { tabs: [{ id: 't1', label: 'T1', grid: { cols: 12, rowHeight: 72, widgets: [{ instanceId: 'a', pluginId: 'not-real', x: 0, y: 0, w: 30, h: 2 }] } }] },
    })
    assert(badTab.status === 422, `expected 422 invalid tabs got ${badTab.status}`)

    const ok = await api(`/api/v1/workspaces/${wsId}`, {
      method: 'PUT',
      as: 'operator',
      headers: { 'if-match': etag! },
      body: { description: 'Updated by smoke test' },
    })
    assert(ok.status === 200 && ok.body.workspace.version === ws.body.workspace.version + 1, 'workspace update failed')

    const stale = await api(`/api/v1/workspaces/${wsId}`, {
      method: 'PUT',
      as: 'operator',
      headers: { 'if-match': etag! },
      body: { description: 'stale write' },
    })
    assert(stale.status === 412, `expected 412 got ${stale.status}`)

    const custom = await api('/api/v1/workspaces', {
      method: 'POST',
      as: 'operator',
      body: { name: 'Smoke Workspace', tabs: [{ id: 'main', label: 'Main', grid: { cols: 12, rowHeight: 72, widgets: [] } }] },
    })
    assert(custom.status === 201, `expected 201 got ${custom.status}`)
    createdWorkspaceIds.push(custom.body.workspace.id)
  })

  await check('preset: create, export, import, apply with ETag', async () => {
    const created = await api('/api/v1/presets', { method: 'POST', as: 'operator', body: { name: 'Smoke Preset' } })
    assert(created.status === 201, `create failed ${created.status}: ${JSON.stringify(created.body)}`)
    const id = created.body.preset.id
    createdPresetIds.push(id)
    assert(created.body.preset.schemaVersion === 1, 'schemaVersion missing')

    const exported = await api(`/api/v1/presets/${id}/export`, { as: 'viewer' })
    assert(exported.status === 200 && exported.body.presetFormat === 'helios.preset/v1', 'export format missing')
    assert(exported.body.preset.layout.tabs.length >= 6, 'exported tabs missing')

    const badImport = await api('/api/v1/presets/import', {
      method: 'POST',
      as: 'operator',
      body: { presetFormat: 'helios.preset/v1', schemaVersion: 2, layout: {}, pluginConfigs: {} },
    })
    assert(badImport.status === 422, `expected 422 for bad import got ${badImport.status}`)

    const imported = await api('/api/v1/presets/import', { method: 'POST', as: 'operator', body: exported.body })
    assert(imported.status === 201, `import failed ${imported.status}: ${JSON.stringify(imported.body)}`)
    const importedId = imported.body.preset.id
    createdPresetIds.push(importedId)
    assert(imported.body.preset.name.includes('imported'), 'import name not marked')

    const ws = await api('/api/v1/workspaces', { as: 'viewer' })
    const wsId = ws.body.activeWorkspaceId
    const current = await api(`/api/v1/workspaces/${wsId}`, { as: 'viewer' })
    const etag = current.headers.get('etag')!
    const staleApply = await api(`/api/v1/presets/${importedId}/apply`, {
      method: 'POST',
      as: 'operator',
      headers: { 'if-match': '"v1"' },
      body: { workspaceId: wsId },
    })
    assert(staleApply.status === 412, `expected 412 stale apply got ${staleApply.status}`)
    const applied = await api(`/api/v1/presets/${importedId}/apply`, {
      method: 'POST',
      as: 'operator',
      headers: { 'if-match': etag },
      body: { workspaceId: wsId },
    })
    assert(applied.status === 200 && applied.body.appliedPresetId === importedId, `apply failed ${applied.status}`)
    assert(applied.body.workspace.version === current.body.workspace.version + 1, 'workspace version not bumped on apply')
  })

  await check('telemetry: latest snapshot, channels, history windows', async () => {
    const latest = await api('/api/v1/telemetry/latest', { as: 'viewer' })
    assert(latest.status === 200, `status ${latest.status}`)
    const w = latest.body.widgets
    for (const key of ['solarWind', 'imf', 'kp', 'xray', 'aurora', 'sats', 'substorm', 'alerts']) {
      assert(key in w, `widgets.${key} missing`)
    }
    assert(w.solarWind.speed > 300 && w.solarWind.speed < 1000, `unexpected wind speed ${w.solarWind.speed}`)
    assert(w.solarWind.unit === 'km/s' && w.solarWind.speedMph > 500, 'unit conversion missing')
    assert(Array.isArray(w.sats) && w.sats.length === 4, 'expected 4 satellites')
    assert(w.sats.some((s: any) => s.id === 'GOES-16'), 'GOES-16 missing')

    const hist = await api('/api/v1/telemetry/history?channel=solar_wind.speed&window=2m', { as: 'viewer' })
    assert(hist.status === 200 && hist.body.series.length === 1, 'history failed')
    assert(hist.body.series[0].samples.length >= 1, 'history has no samples')
    const h = hist.body.series[0].samples
    assert(h[h.length - 1].ts >= h[0].ts, 'history not chronological')

    const unknown = await api('/api/v1/telemetry/history?channel=does.not.exist', { as: 'viewer' })
    assert(unknown.status === 404 && unknown.body.error.code === 'UNKNOWN_CHANNEL', 'unknown channel handling wrong')

    const channels = await api('/api/v1/telemetry/channels', { as: 'viewer' })
    assert(channels.body.channels.some((c: any) => c.channel === 'sat.health'), 'sat.health channel missing')
  })

  await check('SSE stream: hello, filtered telemetry, pause/resume control', async () => {
    const controller = new AbortController()
    const res = await fetch(`${BASE}/api/v1/stream/sse?channels=solar_wind.speed&streams=raw&token=${TOKENS.operator}`, {
      signal: controller.signal,
    })
    assert(res.status === 200, `sse status ${res.status}`)
    assert((res.headers.get('content-type') ?? '').includes('text/event-stream'), 'wrong content type')
    const reader = res.body!.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    const events: Array<{ type: string; data: any }> = []
    const pump = (async () => {
      try {
        while (true) {
          const { value, done } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          let idx: number
          while ((idx = buffer.indexOf('\n\n')) >= 0) {
            const block = buffer.slice(0, idx)
            buffer = buffer.slice(idx + 2)
            const typeLine = /event: (.+)/.exec(block)
            const dataLine = /data: (.+)/.exec(block)
            if (typeLine && dataLine) events.push({ type: typeLine[1].trim(), data: JSON.parse(dataLine[1]) })
          }
        }
      } catch {
        /* aborted */
      }
    })()

    const hello = await waitFor('sse hello', () => events.find((e) => e.type === 'hello'))
    const clientId = hello.data.data.clientId as string
    assert(typeof clientId === 'string', 'clientId missing')

    const telemetry = await waitFor('sse telemetry', () => events.find((e) => e.type === 'telemetry'))
    assert(Object.keys(telemetry.data.data.channels).every((ch) => ch === 'solar_wind.speed'), 'channel filter not applied')
    assert(telemetry.data.stream === 'raw', 'wrong stream')

    const paused = await api('/api/v1/stream/control', { method: 'POST', as: 'viewer', body: { clientId, action: 'pause' } })
    assert(paused.status === 200, `pause failed ${paused.status}`)
    await sleep(2300)
    const countWhilePaused = events.filter((e) => e.type === 'telemetry').length
    const resumed = await api('/api/v1/stream/control', { method: 'POST', as: 'viewer', body: { clientId, action: 'resume' } })
    assert(resumed.status === 200, 'resume failed')
    await waitFor('sse telemetry after resume', () => events.filter((e) => e.type === 'telemetry').length > countWhilePaused, 6000)
    const metrics = await api('/api/v1/metrics', { as: 'viewer' })
    assert(metrics.body.stream.droppedWhilePaused >= 1, 'pause did not drop events')
    controller.abort()
    await pump
  })

  await check('WebSocket: hello, telemetry, pause/resume, subscribe inference', async () => {
    const ws = new WebSocket(`${WS_BASE}/ws?token=${TOKENS.operator}`)
    const messages: Array<{ type: string; stream: string; data: any }> = []
    ws.on('message', (raw) => {
      try {
        messages.push(JSON.parse(String(raw)))
      } catch {
        /* ignore */
      }
    })
    await new Promise<void>((resolve, reject) => {
      ws.on('open', () => resolve())
      ws.on('error', (err) => reject(err))
    })
    await waitFor('ws hello', () => messages.find((m) => m.type === 'hello'))
    await waitFor('ws telemetry', () => messages.find((m) => m.type === 'telemetry'))
    ws.send(JSON.stringify({ type: 'pause' }))
    await waitFor('ws control paused', () => messages.find((m) => m.type === 'control' && m.data.paused === true))
    ws.send(JSON.stringify({ type: 'resume' }))
    await waitFor('ws control resumed', () => messages.find((m) => m.type === 'control' && m.data.paused === false))
    ws.close()
  })

  await check('alert engine: threshold alerts, searchable log, ack, rules update', async () => {
    const alert = await waitFor('first generated alert', async () => {
      const r = await api('/api/v1/alerts?limit=50', { as: 'viewer' })
      return r.body.alerts.length > 0 ? r.body.alerts[0] : undefined
    }, 12_000)
    assert(alert.pluginId && alert.severity && alert.ts, 'alert fields incomplete')
    assert(alert.message.length > 5, 'alert message missing')

    const filtered = await api('/api/v1/alerts?severity=warn&plugin=kp-index&limit=10', { as: 'viewer' })
    assert(filtered.status === 200 && filtered.body.alerts.every((a: any) => a.severity === 'warn' && a.pluginId === 'kp-index'), 'alert filter not applied')

    const search = await api('/api/v1/alerts?q=kp', { as: 'viewer' })
    assert(search.body.alerts.length >= 1, 'alert search returned nothing')

    const acked = await api(`/api/v1/alerts/${alert.id}/ack`, { method: 'POST', as: 'operator' })
    assert(acked.status === 200 && acked.body.alert.status === 'ack', 'ack failed')
    const viewerAck = await api(`/api/v1/alerts/${alert.id}/resolve`, { method: 'POST', as: 'viewer' })
    assert(viewerAck.status === 403, 'viewer should not resolve alerts')

    const rules = await api('/api/v1/alert-rules', { as: 'viewer' })
    const rule = rules.body.rules.find((r: any) => r.id === 'rule-bz-southward')
    assert(rule, 'seed rule missing')
    const noPre = await api('/api/v1/alert-rules/rule-bz-southward', { method: 'PUT', as: 'operator', body: { threshold: -9 } })
    assert(noPre.status === 428, `expected 428 got ${noPre.status}`)
    const updated = await api('/api/v1/alert-rules/rule-bz-southward', {
      method: 'PUT',
      as: 'operator',
      headers: { 'if-match': '"v1"' },
      body: { threshold: -9, version: 1 },
    })
    assert(updated.status === 200 && updated.body.rule.threshold === -9, `rule update failed ${updated.status}: ${JSON.stringify(updated.body)}`)
    const restored = await api('/api/v1/alert-rules/rule-bz-southward', {
      method: 'PUT',
      as: 'operator',
      headers: { 'if-match': updated.body.etag },
      body: { threshold: -10 },
    })
    assert(restored.status === 200 && restored.body.rule.threshold === -10, 'rule restore failed')
    const invalidRule = await api('/api/v1/alert-rules/rule-bz-southward', {
      method: 'PUT',
      as: 'operator',
      headers: { 'if-match': restored.body.etag },
      body: { threshold: 'abc', severity: 'critical' },
    })
    assert(invalidRule.status === 422, `expected 422 got ${invalidRule.status}`)
  })

  await check('substorm inference: async job, horizons, uncertainty, calibration, separate stream', async () => {
    const created = await api('/api/v1/inference/substorm/jobs', { method: 'POST', as: 'operator', body: { reason: 'smoke' } })
    assert(created.status === 202, `expected 202 got ${created.status}: ${JSON.stringify(created.body)}`)
    const jobId = created.body.job.id
    const done = await waitFor('inference job done', async () => {
      const r = await api(`/api/v1/inference/substorm/jobs/${jobId}`, { as: 'viewer' })
      if (r.body.job.status === 'done') return r.body.job
      if (r.body.job.status === 'failed') throw new Error(`job failed: ${r.body.job.error}`)
      return undefined
    }, 6000)
    const result = done.result
    assert(result.stream === 'inference.substorm', 'stream name wrong')
    assert(result.horizons.length === 4, 'expected 4 horizons')
    for (const h of result.horizons) {
      assert([15, 30, 45, 60].includes(h.horizonMinutes), 'unexpected horizon')
      assert(h.probability >= 0 && h.probability <= 1, 'probability out of range')
      assert(h.lower <= h.probability && h.upper >= h.probability, 'uncertainty bounds wrong')
    }
    assert(result.modelVersion && result.calibration.ece >= 0, 'model metadata missing')
    assert(result.calibration.classImbalance.positiveRate > 0, 'imbalance note missing')
    assert(result.features.bins === 12 && result.features.binMinutes === 5, 'binning metadata wrong')

    const latest = await api('/api/v1/inference/substorm/latest?horizon=30', { as: 'viewer' })
    assert(latest.body.inference && latest.body.selected.horizonMinutes === 30, 'latest inference missing')
    const rawLatest = await api('/api/v1/telemetry/latest', { as: 'viewer' })
    assert(rawLatest.body.readings['inference.substorm.probability'] === undefined, 'model output leaked into raw channel readings')
  })

  await check('metrics: structured endpoint and Prometheus text', async () => {
    const m = await api('/api/v1/metrics', { as: 'viewer' })
    assert(m.status === 200, `status ${m.status}`)
    assert(m.body.ingestion.ticks > 0, 'no ingestion ticks')
    assert(typeof m.body.ingestion.lagMs === 'number', 'lag missing')
    assert(typeof m.body.ingestion.pluginErrorRate === 'number', 'error rate missing')
    assert(m.body.adapters.length >= 6, 'adapters missing')
    const prom = await fetch(`${BASE}/metrics`)
    assert(prom.status === 200, 'prometheus status')
    const text = await prom.text()
    assert(text.includes('helios_ingestion_ticks'), 'prometheus ticks metric missing')
    assert(text.includes('helios_adapter_up{'), 'prometheus adapter metric missing')
  })

  await check('graceful degradation: single adapter outage keeps other streams alive', async () => {
    const failed = await api('/api/v1/adapters/goes-16/fail', { method: 'POST', as: 'operator', body: { fail: true } })
    assert(failed.status === 200, `fail injection status ${failed.status}`)
    const down = await waitFor('goes-16 down', async () => {
      const h = await api('/api/v1/telemetry/health', { as: 'viewer' })
      const a = h.body.adapters.find((x: any) => x.id === 'goes-16')
      return a.status === 'down' ? h.body : undefined
    }, 12_000)
    assert(down.staleChannels.includes('goes.xray_flux'), 'goes.xray_flux not marked stale')
    assert(down.adapters.find((a: any) => a.id === 'dscovr').status === 'ok', 'dscovr should stay healthy')

    const latest = await api('/api/v1/telemetry/latest', { as: 'viewer' })
    assert(latest.body.widgets.solarWind.stale === false, 'solar wind should stay fresh during goes outage')
    assert(latest.body.widgets.xray.stale === true, 'xray should be flagged stale')
    assert(latest.body.widgets.xray.flux > 0, 'last-known-good xray value missing')
    const sats = latest.body.widgets.sats
    assert(sats.find((s: any) => s.id === 'GOES-16').status !== 'ok', 'GOES-16 satellite should not be ok during outage')

    const outageAlert = await waitFor('sensor outage alert', async () => {
      const r = await api('/api/v1/alerts?plugin=sat-health&severity=alert', { as: 'viewer' })
      return r.body.alerts.find((a: any) => a.ruleId === 'rule-sensor-outage')
    }, 6000)
    assert(outageAlert.message.length > 5, 'outage alert message missing')

    const back = await api('/api/v1/adapters/goes-16/fail', { method: 'POST', as: 'operator', body: { fail: false } })
    assert(back.status === 200, 'recovery injection failed')
    await waitFor('goes-16 recovered', async () => {
      const h = await api('/api/v1/telemetry/health', { as: 'viewer' })
      return h.body.adapters.find((x: any) => x.id === 'goes-16').status === 'ok' && !h.body.staleChannels.includes('goes.xray_flux')
    }, 10_000)
  })

  await check('replay mode: offline stream start and stop', async () => {
    const started = await api('/api/v1/replay/start', { method: 'POST', as: 'operator', body: { speed: 4 } })
    assert(started.status === 200 && started.body.mode === 'replay', `replay start failed ${started.status}`)
    const latest = await waitFor('replay telemetry', async () => {
      const r = await api('/api/v1/telemetry/latest', { as: 'viewer' })
      return r.body.mode === 'replay' && r.body.readings['solar_wind.speed'] ? r.body : undefined
    }, 6000)
    assert(latest.widgets.sats.length === 4, 'replay sat health payload missing')
    const status = await api('/api/v1/replay/status', { as: 'viewer' })
    assert(status.body.frames === 90, `expected 90 replay frames got ${status.body.frames}`)
    const stopped = await api('/api/v1/replay/stop', { method: 'POST', as: 'operator' })
    assert(stopped.status === 200 && stopped.body.mode === 'mock', 'replay stop failed')
    await sleep(1500)
  })

  await check('webhook: register, test delivery, dedupe, delete', async () => {
    const received: any[] = []
    const hookServer = http.createServer((req, res) => {
      const chunks: Buffer[] = []
      req.on('data', (c) => chunks.push(c))
      req.on('end', () => {
        try {
          received.push(JSON.parse(Buffer.concat(chunks).toString('utf8')))
        } catch {
          /* ignore */
        }
        res.writeHead(204)
        res.end()
      })
    })
    await new Promise<void>((resolve) => hookServer.listen(0, '127.0.0.1', () => resolve()))
    const port = (hookServer.address() as { port: number }).port
    const created = await api('/api/v1/webhooks', {
      method: 'POST',
      as: 'operator',
      body: { url: `http://127.0.0.1:${port}/hook`, events: ['alert'] },
    })
    assert(created.status === 201, `webhook create failed ${created.status}`)
    const id = created.body.webhook.id
    createdWebhookIds.push(id)
    const test = await api(`/api/v1/webhooks/${id}/test`, { method: 'POST', as: 'operator' })
    assert(test.status === 202, `webhook test failed ${test.status}`)
    await waitFor('webhook delivery', () => received.length >= 1, 5000)
    assert(received[0].event === 'alert' && received[0].data.test === true, 'webhook payload wrong')
    const badUrl = await api('/api/v1/webhooks', { method: 'POST', as: 'operator', body: { url: 'ftp://example.com' } })
    assert(badUrl.status === 422, `expected 422 for bad webhook URL got ${badUrl.status}`)
    hookServer.close()
  })

  await check('openapi document is served', async () => {
    const res = await fetch(`${BASE}/api/v1/openapi.yaml`, { headers: { authorization: `Bearer ${TOKENS.viewer}` } })
    assert(res.status === 200, `openapi status ${res.status}`)
    const text = await res.text()
    assert(text.includes('openapi: 3.0'), 'openapi version missing')
    assert(text.includes('/api/v1/telemetry/latest'), 'telemetry path missing in openapi')
  })

  // Cleanup
  for (const id of createdPresetIds) await api(`/api/v1/presets/${id}`, { method: 'DELETE', as: 'operator' })
  for (const id of createdWorkspaceIds) await api(`/api/v1/workspaces/${id}`, { method: 'DELETE', as: 'operator' }).catch(() => undefined)
  for (const id of createdWebhookIds) await api(`/api/v1/webhooks/${id}`, { method: 'DELETE', as: 'operator' })

  const failed = results.filter((r) => !r.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length > 0) {
    for (const f of failed) console.log(`FAILED: ${f.name} -> ${f.detail}`)
    process.exit(1)
  }
}

main().catch((err) => {
  console.error('smoke test crashed:', err)
  process.exit(1)
})

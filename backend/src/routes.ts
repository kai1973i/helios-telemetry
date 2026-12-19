import fs from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AlertQuery } from './alerts'
import type { TimeSeriesCache } from './buffers'
import type { Ingestion, IngestionMode } from './ingestion'
import type { InferenceService } from './inference'
import type { Metrics } from './metrics'
import { validateManifest, validateConfigFor } from './manifests'
import type { Store } from './store'
import type { StreamHub } from './stream'
import type {
  AlertRule,
  AuditEntry,
  PluginConfigRecord,
  PluginManifest,
  Preset,
  Role,
  Workspace,
  WorkspaceTab,
} from './types'
import { HttpError, log, newId, nowIso, parseDurationMs } from './util'
import { defaultsFromSchema, validateSchema } from './validate'

export interface AppConfig {
  apiKeys: Record<string, Role>
  allowAnonymousRead: boolean
  corsOrigins: string[]
  inferenceIntervalMs: number
  alertCooldownMs: number
  tickMs: number
  replaySpeed: number
}

export interface Deps {
  store: Store
  cache: TimeSeriesCache
  hub: StreamHub
  ingestion: Ingestion
  inference: InferenceService
  metrics: Metrics
  webhooks: { enqueueForAlert: Function; enqueueForInference: Function; enqueue: Function }
  alerts: {
    list: (q: AlertQuery) => unknown[]
    updateStatus: (id: string, action: 'ack' | 'resolve' | 'reopen', actor: string) => unknown | null
    delete: (id: string) => boolean
    summary: () => unknown
  }
  config: AppConfig
  startedAt: number
}

interface Auth {
  role: Role
  actor: string
}

interface Ctx {
  req: IncomingMessage
  url: URL
  params: Record<string, string>
  query: URLSearchParams
  body: any
  auth: Auth
  res?: ServerResponse
}

interface RouteResult {
  status?: number
  body?: unknown
  headers?: Record<string, string>
  raw?: { contentType: string; data: string }
}

type Handler = (ctx: Ctx) => Promise<RouteResult> | RouteResult

interface Route {
  method: string
  regex: RegExp
  keys: string[]
  role: Role | 'public'
  handler: Handler
}

const ROLE_RANK: Record<Role, number> = { viewer: 0, operator: 1, admin: 2 }

const RESERVED_ACTIONS: Record<string, string> = {}

function route(method: string, path: string, role: Role | 'public', handler: Handler): Route {
  const keys: string[] = []
  const pattern = path
    .split('/')
    .map((seg) => {
      if (seg.startsWith(':')) {
        keys.push(seg.slice(1))
        return '([^/]+)'
      }
      return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    })
    .join('/')
  return { method, regex: new RegExp(`^${pattern}$`), keys, role, handler }
}

function etagFor(version: number): string {
  return `"v${version}"`
}

function parsePreconditionVersion(req: IncomingMessage, body: any): number | undefined {
  const ifMatch = req.headers['if-match']
  let raw: string | undefined
  if (typeof ifMatch === 'string' && ifMatch.trim().length > 0) {
    raw = ifMatch.trim()
  } else if (body && typeof body === 'object') {
    const candidate = body.version ?? body.baseVersion ?? body.expectedVersion
    if (typeof candidate === 'number' && Number.isFinite(candidate)) return candidate
    if (typeof candidate === 'string' && /^"?v?\d+"?$/.test(candidate.trim())) {
      raw = candidate.trim()
    }
  }
  if (raw === undefined) return undefined
  const cleaned = raw.replace(/^W\//, '').replace(/"/g, '').trim()
  const m = /^v?(\d+)$/.exec(cleaned)
  if (!m) return NaN
  return Number(m[1])
}

function requirePrecondition(req: IncomingMessage, body: any, currentVersion: number, currentEtag: string): void {
  const provided = parsePreconditionVersion(req, body)
  if (provided === undefined) {
    throw new HttpError(428, 'PRECONDITION_REQUIRED', 'Send If-Match header or body.version to guard concurrent edits', {
      currentVersion,
      currentEtag,
    })
  }
  if (!Number.isFinite(provided) || provided !== currentVersion) {
    throw new HttpError(412, 'PRECONDITION_FAILED', `Version mismatch: current version is ${currentVersion}`, {
      currentVersion,
      currentEtag,
    })
  }
}

function readBody(req: IncomingMessage, maxBytes = 1_000_000): Promise<any> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > maxBytes) {
        reject(new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (chunks.length === 0) return resolve(undefined)
      const raw = Buffer.concat(chunks).toString('utf8').trim()
      if (!raw) return resolve(undefined)
      try {
        resolve(JSON.parse(raw))
      } catch {
        reject(new HttpError(400, 'INVALID_JSON', 'Request body must be valid JSON'))
      }
    })
    req.on('error', (err) => reject(err))
  })
}

function resolveAuth(req: IncomingMessage, url: URL, config: AppConfig): Auth | null {
  let token: string | null = null
  const authHeader = req.headers.authorization
  if (typeof authHeader === 'string') {
    const m = /^Bearer\s+(.+)$/i.exec(authHeader.trim())
    if (m) token = m[1].trim()
  }
  const apiKeyHeader = req.headers['x-api-key']
  if (!token && typeof apiKeyHeader === 'string' && apiKeyHeader.trim()) token = apiKeyHeader.trim()
  if (!token) {
    const q = url.searchParams.get('token')
    if (q) token = q
  }
  if (token) {
    const role = config.apiKeys[token]
    if (!role) return null
    return { role, actor: `api-key:${role}` }
  }
  if (config.allowAnonymousRead) return { role: 'viewer', actor: 'anonymous' }
  return null
}

function decorateWorkspace(ws: Workspace) {
  const tabMetadata = ws.tabs.map((t) => {
    const pluginIds = [...new Set(t.grid.widgets.map((w) => w.pluginId))]
    return {
      id: t.id,
      label: t.label,
      order: t.order,
      activePluginCount: pluginIds.length,
      widgetCount: t.grid.widgets.length,
      pluginIds,
    }
  })
  return {
    ...ws,
    etag: etagFor(ws.version),
    tabMetadata,
    tabCount: ws.tabs.length,
  }
}

function validateTabs(tabs: unknown, plugins: PluginManifest[]): string[] {
  const issues: string[] = []
  if (!Array.isArray(tabs) || tabs.length === 0) return ['tabs must be a non-empty array']
  const pluginIds = new Set(plugins.map((p) => p.id))
  const instanceIds = new Set<string>()
  tabs.forEach((raw, ti) => {
    const t = raw as Partial<WorkspaceTab> | null
    const tp = `tabs[${ti}]`
    if (!t || typeof t !== 'object') {
      issues.push(`${tp} must be an object`)
      return
    }
    if (typeof t.id !== 'string' || t.id.length === 0) issues.push(`${tp}.id is required`)
    if (typeof t.label !== 'string' || t.label.length === 0) issues.push(`${tp}.label is required`)
    const grid = t.grid as unknown as { cols?: unknown; rowHeight?: unknown; widgets?: unknown } | undefined
    if (!grid || typeof grid !== 'object') {
      issues.push(`${tp}.grid is required`)
      return
    }
    const cols = typeof grid.cols === 'number' && grid.cols >= 1 && grid.cols <= 24 ? grid.cols : null
    if (cols === null) issues.push(`${tp}.grid.cols must be 1..24`)
    if (typeof grid.rowHeight !== 'number' || grid.rowHeight < 20 || grid.rowHeight > 400) {
      issues.push(`${tp}.grid.rowHeight must be 20..400`)
    }
    if (!Array.isArray(grid.widgets)) {
      issues.push(`${tp}.grid.widgets must be an array`)
      return
    }
    grid.widgets.forEach((rawWidget, wi) => {
      const w = rawWidget as Record<string, unknown> | null
      const wp = `${tp}.grid.widgets[${wi}]`
      if (!w || typeof w !== 'object') {
        issues.push(`${wp} must be an object`)
        return
      }
      if (typeof w.instanceId !== 'string' || w.instanceId.length === 0) issues.push(`${wp}.instanceId is required`)
      else if (instanceIds.has(w.instanceId)) issues.push(`${wp}.instanceId must be unique`)
      else instanceIds.add(w.instanceId)
      if (typeof w.pluginId !== 'string' || !pluginIds.has(w.pluginId)) {
        issues.push(`${wp}.pluginId "${String(w.pluginId)}" is not an installed plugin`)
      }
      for (const key of ['x', 'y'] as const) {
        if (typeof w[key] !== 'number' || !Number.isInteger(w[key]) || (w[key] as number) < 0) {
          issues.push(`${wp}.${key} must be a non-negative integer`)
        }
      }
      if (typeof w.w !== 'number' || !Number.isInteger(w.w) || w.w < 1 || (cols !== null && w.w > cols)) {
        issues.push(`${wp}.w must be an integer between 1 and ${cols ?? 24}`)
      }
      if (typeof w.h !== 'number' || !Number.isInteger(w.h) || w.h < 1 || w.h > 24) {
        issues.push(`${wp}.h must be an integer between 1 and 24`)
      }
      if (w.config !== undefined && (typeof w.config !== 'object' || w.config === null || Array.isArray(w.config))) {
        issues.push(`${wp}.config must be an object`)
      }
    })
  })
  return issues
}

export function createHandler(deps: Deps) {
  const { store, cache, hub, ingestion, inference, metrics, config } = deps
  const routes: Route[] = []

  // ---------- OpenAPI / docs ----------
  const openApiFile = new URL('../docs/openapi.yaml', import.meta.url)

  // ---------- plugins ----------
  const configView = (pluginId: string) => {
    const manifest = store.plugin(pluginId)!
    const rec = store.state.pluginConfigs[pluginId]
    return {
      pluginId,
      version: rec.version,
      etag: etagFor(rec.version),
      config: rec.config,
      schema: manifest.configSchema,
      updatedAt: rec.updatedAt,
      updatedBy: rec.updatedBy,
    }
  }

  routes.push(
    route('GET', '/api/v1/plugins', 'viewer', () => ({
      body: {
        plugins: store.plugins().map((p) => ({
          ...p,
          configVersion: store.state.pluginConfigs[p.id]?.version ?? 0,
        })),
        count: store.plugins().length,
      },
    })),
    route('GET', '/api/v1/plugins/:id', 'viewer', ({ params }) => {
      const manifest = store.plugin(params.id)
      if (!manifest) throw new HttpError(404, 'PLUGIN_NOT_FOUND', `Plugin ${params.id} is not installed`)
      return { body: { plugin: manifest, configVersion: store.state.pluginConfigs[manifest.id]?.version ?? 0 } }
    }),
    route('POST', '/api/v1/plugins', 'admin', ({ body, auth }) => {
      const issues = validateManifest(body)
      if (issues.length > 0) {
        throw new HttpError(422, 'MANIFEST_VALIDATION_FAILED', 'Plugin manifest is invalid', { issues })
      }
      if (store.plugin(String(body.id))) {
        throw new HttpError(409, 'PLUGIN_ALREADY_INSTALLED', `Plugin ${body.id} is already installed`)
      }
      let manifest: PluginManifest
      try {
        manifest = store.installPlugin(body, auth.actor)
      } catch (err) {
        throw new HttpError(422, 'MANIFEST_VALIDATION_FAILED', err instanceof Error ? err.message : String(err))
      }
      store.addAudit({ actor: auth.actor, role: auth.role, action: 'plugin.install', target: manifest.id, details: { version: manifest.version } })
      store.scheduleSave()
      return { status: 201, body: { plugin: manifest }, headers: { Location: `/api/v1/plugins/${manifest.id}` } }
    }),
    route('DELETE', '/api/v1/plugins/:id', 'admin', ({ params, auth }) => {
      const manifest = store.plugin(params.id)
      if (!manifest) throw new HttpError(404, 'PLUGIN_NOT_FOUND', `Plugin ${params.id} is not installed`)
      if (manifest.isCore) {
        throw new HttpError(409, 'CORE_PLUGIN_IMMUTABLE', 'Core plugins cannot be uninstalled; disable the widget instead')
      }
      store.uninstallPlugin(params.id)
      store.addAudit({ actor: auth.actor, role: auth.role, action: 'plugin.uninstall', target: params.id })
      store.scheduleSave()
      return { body: { removed: true, pluginId: params.id } }
    }),
    route('GET', '/api/v1/plugins/:id/config', 'viewer', ({ params, res }) => {
      const manifest = store.plugin(params.id)
      if (!manifest || !store.state.pluginConfigs[params.id]) {
        throw new HttpError(404, 'PLUGIN_NOT_FOUND', `Plugin ${params.id} is not installed`)
      }
      const view = configView(params.id)
      res?.setHeader('ETag', view.etag)
      return { body: view, headers: { ETag: view.etag } }
    }),
    route('PUT', '/api/v1/plugins/:id/config', 'operator', ({ req, params, body, auth, res }) => {
      const manifest = store.plugin(params.id)
      const rec = store.state.pluginConfigs[params.id]
      if (!manifest || !rec) throw new HttpError(404, 'PLUGIN_NOT_FOUND', `Plugin ${params.id} is not installed`)
      const currentEtag = etagFor(rec.version)
      requirePrecondition(req, body, rec.version, currentEtag)
      if (!body || typeof body !== 'object' || !body.config || typeof body.config !== 'object' || Array.isArray(body.config)) {
        throw new HttpError(422, 'CONFIG_VALIDATION_FAILED', 'Body must be { "config": { ... } }', {
          issues: [{ path: '$.config', message: 'is required and must be an object' }],
        })
      }
      const merged = { ...defaultsFromSchema(manifest.configSchema), ...body.config }
      const issues = validateConfigFor(manifest, merged)
      if (issues.length > 0) {
        throw new HttpError(422, 'CONFIG_VALIDATION_FAILED', 'Configuration does not match configSchema', { issues })
      }
      const updated: PluginConfigRecord = {
        pluginId: params.id,
        version: rec.version + 1,
        config: merged,
        updatedAt: nowIso(),
        updatedBy: auth.actor,
      }
      store.state.pluginConfigs[params.id] = updated
      store.addAudit({
        actor: auth.actor,
        role: auth.role,
        action: 'plugin.config.update',
        target: params.id,
        details: { fromVersion: rec.version, toVersion: updated.version, config: merged },
      })
      store.scheduleSave()
      const view = configView(params.id)
      res?.setHeader('ETag', view.etag)
      return { body: view, headers: { ETag: view.etag } }
    }),
  )

  // ---------- workspaces ----------
  const getWorkspace = (id: string): Workspace => {
    const ws = store.state.workspaces.find((w) => w.id === id)
    if (!ws) throw new HttpError(404, 'WORKSPACE_NOT_FOUND', `Workspace ${id} does not exist`)
    return ws
  }

  routes.push(
    route('GET', '/api/v1/workspaces', 'viewer', () => ({
      body: {
        activeWorkspaceId: store.state.activeWorkspaceId,
        workspaces: store.state.workspaces.map(decorateWorkspace),
      },
    })),
    route('POST', '/api/v1/workspaces', 'operator', ({ body, auth }) => {
      if (!body || typeof body !== 'object' || typeof body.name !== 'string' || body.name.trim().length === 0) {
        throw new HttpError(422, 'WORKSPACE_VALIDATION_FAILED', 'Body must include a non-empty name')
      }
      const ts = nowIso()
      const tabs: WorkspaceTab[] =
        body.tabs === undefined
          ? [{ id: 'live-telemetry', label: 'Live Telemetry', order: 0, grid: { cols: 12, rowHeight: 72, widgets: [] } }]
          : body.tabs
      const issues = validateTabs(tabs, store.plugins())
      if (issues.length > 0) throw new HttpError(422, 'WORKSPACE_VALIDATION_FAILED', 'Invalid workspace tabs', { issues })
      const ws: Workspace = {
        id: newId('ws'),
        name: String(body.name).trim(),
        description: typeof body.description === 'string' ? body.description : undefined,
        schemaVersion: 1,
        version: 1,
        activeTabId: typeof body.activeTabId === 'string' && tabs.some((t: WorkspaceTab) => t.id === body.activeTabId) ? body.activeTabId : tabs[0].id,
        customizable: body.customizable !== false,
        tabs: tabs.map((t, i) => ({ ...t, order: typeof t.order === 'number' ? t.order : i })),
        createdAt: ts,
        updatedAt: ts,
        updatedBy: auth.actor,
      }
      store.state.workspaces.push(ws)
      store.addAudit({ actor: auth.actor, role: auth.role, action: 'workspace.create', target: ws.id, details: { name: ws.name } })
      store.scheduleSave()
      return { status: 201, body: { workspace: decorateWorkspace(ws), etag: etagFor(ws.version) }, headers: { ETag: etagFor(ws.version) } }
    }),
    route('GET', '/api/v1/workspaces/:id', 'viewer', ({ params, res }) => {
      const ws = getWorkspace(params.id)
      res?.setHeader('ETag', etagFor(ws.version))
      return { body: { workspace: decorateWorkspace(ws), etag: etagFor(ws.version) }, headers: { ETag: etagFor(ws.version) } }
    }),
    route('GET', '/api/v1/workspaces/:id/tabs', 'viewer', ({ params }) => {
      const ws = getWorkspace(params.id)
      const decorated = decorateWorkspace(ws)
      return {
        body: {
          workspaceId: ws.id,
          activeTabId: ws.activeTabId,
          etag: decorated.etag,
          tabs: ws.tabs.map((t, i) => ({ ...t, ...decorated.tabMetadata[i] })),
        },
      }
    }),
    route('PUT', '/api/v1/workspaces/:id', 'operator', ({ req, params, body, auth, res }) => {
      const ws = getWorkspace(params.id)
      requirePrecondition(req, body, ws.version, etagFor(ws.version))
      if (!body || typeof body !== 'object') throw new HttpError(422, 'WORKSPACE_VALIDATION_FAILED', 'Body must be an object')
      const next: Workspace = { ...ws }
      if (body.name !== undefined) {
        if (typeof body.name !== 'string' || body.name.trim().length === 0) {
          throw new HttpError(422, 'WORKSPACE_VALIDATION_FAILED', 'name must be a non-empty string')
        }
        next.name = body.name.trim()
      }
      if (body.description !== undefined) next.description = String(body.description)
      if (body.customizable !== undefined) {
        if (typeof body.customizable !== 'boolean') throw new HttpError(422, 'WORKSPACE_VALIDATION_FAILED', 'customizable must be boolean')
        next.customizable = body.customizable
      }
      if (body.tabs !== undefined) {
        const issues = validateTabs(body.tabs, store.plugins())
        if (issues.length > 0) throw new HttpError(422, 'WORKSPACE_VALIDATION_FAILED', 'Invalid workspace tabs', { issues })
        next.tabs = (body.tabs as WorkspaceTab[]).map((t, i) => ({
          id: t.id,
          label: t.label,
          order: typeof t.order === 'number' ? t.order : i,
          grid: { cols: t.grid.cols, rowHeight: t.grid.rowHeight, widgets: t.grid.widgets },
        }))
      }
      if (body.activeTabId !== undefined) {
        if (typeof body.activeTabId !== 'string' || !next.tabs.some((t) => t.id === body.activeTabId)) {
          throw new HttpError(422, 'WORKSPACE_VALIDATION_FAILED', 'activeTabId must reference an existing tab')
        }
        next.activeTabId = body.activeTabId
      }
      next.version = ws.version + 1
      next.updatedAt = nowIso()
      next.updatedBy = auth.actor
      const idx = store.state.workspaces.findIndex((w) => w.id === ws.id)
      store.state.workspaces[idx] = next
      store.addAudit({
        actor: auth.actor,
        role: auth.role,
        action: 'workspace.update',
        target: ws.id,
        details: { fromVersion: ws.version, toVersion: next.version, tabCount: next.tabs.length },
      })
      store.scheduleSave()
      res?.setHeader('ETag', etagFor(next.version))
      return { body: { workspace: decorateWorkspace(next), etag: etagFor(next.version) }, headers: { ETag: etagFor(next.version) } }
    }),
  )

  // ---------- presets ----------
  const normalizePresetConfigs = (raw: unknown): { configs: Record<string, Record<string, unknown>>; issues: string[] } => {
    const issues: string[] = []
    const configs: Record<string, Record<string, unknown>> = {}
    if (raw === undefined) return { configs, issues }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { configs, issues: ['pluginConfigs must be an object'] }
    for (const [pluginId, cfg] of Object.entries(raw as Record<string, unknown>)) {
      const manifest = store.plugin(pluginId)
      if (!manifest) {
        issues.push(`pluginConfigs.${pluginId}: plugin is not installed`)
        continue
      }
      if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) {
        issues.push(`pluginConfigs.${pluginId}: must be an object`)
        continue
      }
      const merged = { ...defaultsFromSchema(manifest.configSchema), ...(cfg as Record<string, unknown>) }
      for (const issue of validateConfigFor(manifest, merged)) {
        issues.push(`pluginConfigs.${pluginId}.${issue.path.replace(/^\$\.?/, '')}: ${issue.message}`)
      }
      configs[pluginId] = merged
    }
    return { configs, issues }
  }

  const presetStoreView = (p: Preset) => ({ ...p, etag: etagFor(p.version) })

  routes.push(
    route('GET', '/api/v1/presets', 'viewer', ({ query }) => {
      const wsId = query.get('workspaceId')
      const list = wsId ? store.state.presets.filter((p) => p.workspaceId === wsId) : store.state.presets
      return { body: { presets: list.map(presetStoreView), count: list.length } }
    }),
    route('POST', '/api/v1/presets', 'operator', ({ body, auth }) => {
      if (!body || typeof body !== 'object' || typeof body.name !== 'string' || body.name.trim().length === 0) {
        throw new HttpError(422, 'PRESET_VALIDATION_FAILED', 'Body must include a non-empty name')
      }
      const ws = body.workspaceId ? getWorkspace(String(body.workspaceId)) : getWorkspace(store.state.activeWorkspaceId)
      const layout = body.layout ?? {
        activeTabId: ws.activeTabId,
        customizable: ws.customizable,
        tabs: ws.tabs.map((t) => JSON.parse(JSON.stringify(t))),
      }
      if (!layout || typeof layout !== 'object') throw new HttpError(422, 'PRESET_VALIDATION_FAILED', 'layout must be an object')
      const issues = validateTabs(layout.tabs, store.plugins())
      if (issues.length > 0) throw new HttpError(422, 'PRESET_VALIDATION_FAILED', 'Preset layout is invalid', { issues })
      if (typeof layout.activeTabId !== 'string' || !layout.tabs.some((t: WorkspaceTab) => t.id === layout.activeTabId)) {
        throw new HttpError(422, 'PRESET_VALIDATION_FAILED', 'layout.activeTabId must reference an existing tab')
      }
      const rawConfigs = body.pluginConfigs
      const normalized = normalizePresetConfigs(rawConfigs)
      if (normalized.issues.length > 0) {
        throw new HttpError(422, 'PRESET_VALIDATION_FAILED', 'Preset plugin configs are invalid', { issues: normalized.issues })
      }
      const pluginConfigs: Record<string, Record<string, unknown>> =
        rawConfigs === undefined
          ? Object.fromEntries(Object.entries(store.state.pluginConfigs).map(([id, rec]) => [id, rec.config]))
          : normalized.configs
      const ts = nowIso()
      const preset: Preset = {
        id: newId('pre'),
        name: String(body.name).trim(),
        workspaceId: ws.id,
        schemaVersion: 1,
        version: 1,
        layout: {
          activeTabId: layout.activeTabId,
          customizable: layout.customizable !== false,
          tabs: (layout.tabs as WorkspaceTab[]).map((t, i) => ({
            ...t,
            order: typeof t.order === 'number' ? t.order : i,
          })),
        },
        pluginConfigs,
        createdAt: ts,
        updatedAt: ts,
      }
      store.savePresetRecord(preset)
      store.addAudit({ actor: auth.actor, role: auth.role, action: 'preset.create', target: preset.id, details: { name: preset.name, workspaceId: ws.id } })
      return { status: 201, body: { preset: presetStoreView(preset), etag: etagFor(preset.version) }, headers: { ETag: etagFor(preset.version) } }
    }),
    route('GET', '/api/v1/presets/:id', 'viewer', ({ params, res }) => {
      const preset = store.state.presets.find((p) => p.id === params.id)
      if (!preset) throw new HttpError(404, 'PRESET_NOT_FOUND', `Preset ${params.id} does not exist`)
      res?.setHeader('ETag', etagFor(preset.version))
      return { body: { preset: presetStoreView(preset), etag: etagFor(preset.version) }, headers: { ETag: etagFor(preset.version) } }
    }),
    route('PUT', '/api/v1/presets/:id', 'operator', ({ req, params, body, auth, res }) => {
      const preset = store.state.presets.find((p) => p.id === params.id)
      if (!preset) throw new HttpError(404, 'PRESET_NOT_FOUND', `Preset ${params.id} does not exist`)
      requirePrecondition(req, body, preset.version, etagFor(preset.version))
      const next: Preset = { ...preset, version: preset.version + 1, updatedAt: nowIso() }
      if (body?.name !== undefined) {
        if (typeof body.name !== 'string' || body.name.trim().length === 0) throw new HttpError(422, 'PRESET_VALIDATION_FAILED', 'name must be a non-empty string')
        next.name = body.name.trim()
      }
      if (body?.layout !== undefined) {
        const issues = validateTabs(body.layout?.tabs, store.plugins())
        if (issues.length > 0) throw new HttpError(422, 'PRESET_VALIDATION_FAILED', 'Preset layout is invalid', { issues })
        next.layout = { ...body.layout }
      }
      if (body?.pluginConfigs !== undefined) {
        const normalized = normalizePresetConfigs(body.pluginConfigs)
        if (normalized.issues.length > 0) throw new HttpError(422, 'PRESET_VALIDATION_FAILED', 'Preset plugin configs are invalid', { issues: normalized.issues })
        next.pluginConfigs = normalized.configs
      }
      store.savePresetRecord(next)
      store.addAudit({ actor: auth.actor, role: auth.role, action: 'preset.update', target: next.id, details: { fromVersion: preset.version, toVersion: next.version } })
      res?.setHeader('ETag', etagFor(next.version))
      return { body: { preset: presetStoreView(next), etag: etagFor(next.version) }, headers: { ETag: etagFor(next.version) } }
    }),
    route('DELETE', '/api/v1/presets/:id', 'operator', ({ params, auth }) => {
      if (!store.removePreset(params.id)) throw new HttpError(404, 'PRESET_NOT_FOUND', `Preset ${params.id} does not exist`)
      store.addAudit({ actor: auth.actor, role: auth.role, action: 'preset.delete', target: params.id })
      return { body: { removed: true, presetId: params.id } }
    }),
    route('GET', '/api/v1/presets/:id/export', 'viewer', ({ params }) => {
      const preset = store.state.presets.find((p) => p.id === params.id)
      if (!preset) throw new HttpError(404, 'PRESET_NOT_FOUND', `Preset ${params.id} does not exist`)
      const envelope = {
        presetFormat: 'helios.preset/v1',
        schemaVersion: 1,
        exportedAt: nowIso(),
        preset: {
          name: preset.name,
          workspaceId: preset.workspaceId,
          layout: preset.layout,
          pluginConfigs: preset.pluginConfigs,
        },
      }
      return {
        body: envelope,
        headers: { 'Content-Disposition': `attachment; filename="helios-preset-${preset.id}.json"` },
      }
    }),
    route('POST', '/api/v1/presets/import', 'operator', ({ body, auth }) => {
      if (!body || typeof body !== 'object') throw new HttpError(422, 'PRESET_VALIDATION_FAILED', 'Body must be a preset JSON object')
      const issues: string[] = []
      if (body.presetFormat !== undefined && body.presetFormat !== 'helios.preset/v1') {
        issues.push('presetFormat must be "helios.preset/v1"')
      }
      if (body.schemaVersion !== 1) issues.push('schemaVersion must be 1')
      const src = body.preset && typeof body.preset === 'object' ? body.preset : body
      const layout = src.layout
      if (!layout || typeof layout !== 'object') issues.push('layout is required')
      else {
        issues.push(...validateTabs(layout.tabs, store.plugins()))
        if (typeof layout.activeTabId !== 'string' || !Array.isArray(layout.tabs) || !layout.tabs.some((t: WorkspaceTab) => t.id === layout.activeTabId)) {
          issues.push('layout.activeTabId must reference an existing tab')
        }
      }
      const normalized = normalizePresetConfigs(src.pluginConfigs)
      issues.push(...normalized.issues)
      if (issues.length > 0) throw new HttpError(422, 'PRESET_VALIDATION_FAILED', 'Imported preset is invalid', { issues })

      const targetWsId =
        typeof src.workspaceId === 'string' && store.state.workspaces.some((w) => w.id === src.workspaceId)
          ? src.workspaceId
          : store.state.activeWorkspaceId
      const ts = nowIso()
      const name = typeof src.name === 'string' && src.name.trim() ? `${src.name.trim()} (imported)` : 'Imported preset'
      const preset: Preset = {
        id: newId('pre'),
        name,
        workspaceId: targetWsId,
        schemaVersion: 1,
        version: 1,
        layout: {
          activeTabId: layout.activeTabId,
          customizable: layout.customizable !== false,
          tabs: (layout.tabs as WorkspaceTab[]).map((t, i) => ({ ...t, order: typeof t.order === 'number' ? t.order : i })),
        },
        pluginConfigs: normalized.configs,
        createdAt: ts,
        updatedAt: ts,
      }
      store.savePresetRecord(preset)
      store.addAudit({ actor: auth.actor, role: auth.role, action: 'preset.import', target: preset.id, details: { name: preset.name, source: 'helios.preset/v1' } })
      return { status: 201, body: { preset: presetStoreView(preset), etag: etagFor(preset.version) }, headers: { ETag: etagFor(preset.version) } }
    }),
    route('POST', '/api/v1/presets/:id/apply', 'operator', ({ req, params, body, auth }) => {
      const preset = store.state.presets.find((p) => p.id === params.id)
      if (!preset) throw new HttpError(404, 'PRESET_NOT_FOUND', `Preset ${params.id} does not exist`)
      const ws = store.state.workspaces.find((w) => w.id === (body?.workspaceId ?? preset.workspaceId)) ?? getWorkspace(store.state.activeWorkspaceId)
      requirePrecondition(req, body, ws.version, etagFor(ws.version))
      // Apply layout to workspace
      ws.tabs = preset.layout.tabs.map((t, i) => ({
        id: t.id,
        label: t.label,
        order: typeof t.order === 'number' ? t.order : i,
        grid: { cols: t.grid.cols, rowHeight: t.grid.rowHeight, widgets: t.grid.widgets.map((w) => ({ ...w })) },
      }))
      ws.activeTabId = preset.layout.tabs.some((t) => t.id === preset.layout.activeTabId) ? preset.layout.activeTabId : ws.tabs[0].id
      ws.customizable = preset.layout.customizable
      ws.version++
      ws.updatedAt = nowIso()
      ws.updatedBy = auth.actor
      // Apply validated preset configs as new plugin-config versions
      for (const [pluginId, cfg] of Object.entries(preset.pluginConfigs)) {
        const rec = store.state.pluginConfigs[pluginId]
        if (!rec) continue
        rec.config = { ...cfg }
        rec.version++
        rec.updatedAt = nowIso()
        rec.updatedBy = auth.actor
      }
      store.addAudit({
        actor: auth.actor,
        role: auth.role,
        action: 'preset.apply',
        target: ws.id,
        details: { presetId: preset.id, workspaceVersion: ws.version },
      })
      store.scheduleSave()
      return {
        body: { workspace: decorateWorkspace(ws), etag: etagFor(ws.version), appliedPresetId: preset.id },
        headers: { ETag: etagFor(ws.version) },
      }
    }),
  )

  // ---------- streams (SSE/WS control) ----------
  routes.push(
    route('GET', '/api/v1/stream/clients', 'viewer', () => ({ body: { clients: hub.clientsList(), count: hub.clientsList().length } })),
    route('POST', '/api/v1/stream/control', 'viewer', ({ body, auth }) => {
      if (!body || typeof body !== 'object' || typeof body.clientId !== 'string' || typeof body.action !== 'string') {
        throw new HttpError(422, 'STREAM_CONTROL_INVALID', 'Body must include clientId and action (pause | resume | subscribe | unsubscribe | reset)')
      }
      const ok = hub.control(body.clientId, body.action, {
        channels: Array.isArray(body.channels) ? body.channels.map(String) : undefined,
        streams: Array.isArray(body.streams) ? body.streams.map(String) : undefined,
      })
      if (!ok) throw new HttpError(404, 'UNKNOWN_CLIENT_OR_ACTION', `Unknown stream client ${body.clientId} or unsupported action ${body.action}`)
      const client = hub.getClient(body.clientId)
      return {
        body: {
          ok: true,
          actor: auth.actor,
          client: client
            ? {
                id: client.id,
                paused: client.paused,
                channels: client.filter.channels ? [...client.filter.channels] : null,
                streams: client.filter.streams ? [...client.filter.streams] : null,
              }
            : null,
        },
      }
    }),
  )

  // ---------- telemetry ----------
  const pluginConfigValue = <T>(pluginId: string, key: string, fallback: T): T => {
    const rec = store.state.pluginConfigs[pluginId]
    const val = rec?.config?.[key]
    return (val === undefined ? fallback : val) as T
  }

  const buildLatest = () => {
    const readings = cache.snapshotReadings()
    const speedReading = cache.reading('solar_wind.speed')
    const speedHist = cache.latestSamples('solar_wind.speed', 60)
    const speed = speedReading?.value ?? 612
    const first = speedHist[0]?.value
    const trendPct = first && speedHist.length > 1 ? ((speed - first) / first) * 100 : 0
    const signalThreshold = pluginConfigValue('solar-wind', 'signalThreshold', 600)
    const bzThreshold = pluginConfigValue('imf-bz', 'bzThreshold', -10)
    const bz = cache.reading('imf.bz')?.value ?? -8.4
    const kpReading = cache.reading('kp.index')
    const kp = kpReading?.value ?? 5.2
    const xrayReading = cache.reading('goes.xray_flux')
    const xray = xrayReading?.value ?? 4e-6
    const aurora = cache.reading('aurora.oval.activity')
    const satReading = cache.reading('sat.health')
    const satPayload = (satReading?.payload as { satellites?: unknown[] } | undefined) ?? {}
    const adapters = ingestion.health()
    const overall = adapters.some((a) => a.status === 'down') ? 'down' : adapters.some((a) => a.status === 'degraded') ? 'degraded' : 'ok'
    const history = (ch: string, n = 60) => cache.latestSamples(ch, n).map((s) => ({ ts: s.ts, value: s.value }))
    const pct = Math.round(trendPct * 10) / 10
    return {
      schemaVersion: 1,
      updatedAt: nowIso(),
      tick: ingestion.getTick(),
      mode: ingestion.getMode(),
      readings,
      channels: cache.channels().map((ch) => ({ channel: ch, unit: cache.unit(ch) })),
      widgets: {
        solarWind: {
          speed,
          unit: 'km/s',
          speedMph: Math.round(speed * 2.23694 * 10) / 10,
          density: cache.reading('solar_wind.density')?.value ?? null,
          trendPct: pct,
          trendDirection: pct > 0.2 ? 'up' : pct < -0.2 ? 'down' : 'flat',
          thresholdWarning: speed >= signalThreshold,
          signalThreshold,
          history: history('solar_wind.speed'),
          stale: speedReading?.stale ?? false,
        },
        imf: {
          bz,
          by: cache.reading('imf.by')?.value ?? null,
          bx: cache.reading('imf.bx')?.value ?? null,
          bt: cache.reading('imf.bt')?.value ?? null,
          threshold: bzThreshold,
          thresholdWarning: bz <= bzThreshold,
          history: history('imf.bz'),
          stale: cache.reading('imf.bz')?.stale ?? false,
        },
        kp: {
          value: kp,
          rating: kp >= 5 ? 'storm-level' : kp >= 4 ? 'active' : 'quiet',
          history: history('kp.index'),
          stale: kpReading?.stale ?? false,
        },
        xray: {
          flux: xray,
          fluxClass: (xrayReading?.payload as { class?: string } | undefined)?.class ?? null,
          history: history('goes.xray_flux'),
          stale: xrayReading?.stale ?? false,
        },
        aurora: {
          activity: aurora?.value ?? null,
          payload: aurora?.payload ?? null,
          history: history('aurora.oval.activity'),
          stale: aurora?.stale ?? false,
        },
        sats: satPayload.satellites ?? [],
        substorm: inference.latest() ?? null,
        alerts: deps.alerts.list({ limit: 10 }),
      },
      health: { overall, adapters, staleChannels: cache.allStale(Date.now(), 8000) },
    }
  }

  routes.push(
    route('GET', '/api/v1/telemetry/latest', 'viewer', () => ({ body: buildLatest() })),
    route('GET', '/api/v1/telemetry/channels', 'viewer', () => ({
      body: {
        channels: cache.channels().map((ch) => ({
          channel: ch,
          unit: cache.unit(ch),
          samples: cache.latestSamples(ch, Number.MAX_SAFE_INTEGER).length,
          latest: cache.reading(ch) ?? null,
        })),
      },
    })),
    route('GET', '/api/v1/telemetry/history', 'viewer', ({ query }) => {
      const rawChannels = (query.get('channels') ?? query.get('channel') ?? '').split(',').map((s) => s.trim()).filter(Boolean)
      if (rawChannels.length === 0) throw new HttpError(400, 'MISSING_CHANNEL', 'Provide ?channel= or ?channels=a,b')
      const known = new Set(cache.channels())
      const unknown = rawChannels.filter((c) => !known.has(c))
      if (unknown.length > 0) throw new HttpError(404, 'UNKNOWN_CHANNEL', `Unknown channel(s): ${unknown.join(', ')}`, { channels: cache.channels() })
      const now = Date.now()
      const to = query.get('to') ? toMs(query.get('to')!) : now
      const from = query.get('from') ? toMs(query.get('from')!) : to - parseDurationMs(query.get('window'), 15 * 60_000)
      if (!Number.isFinite(from) || !Number.isFinite(to) || from > to) {
        throw new HttpError(422, 'INVALID_WINDOW', 'from/to must be valid timestamps and from <= to')
      }
      const limit = Math.min(10_000, Math.max(1, Number(query.get('limit') ?? 1000) || 1000))
      return {
        body: {
          schemaVersion: 1,
          from: new Date(from).toISOString(),
          to: new Date(to).toISOString(),
          window: query.get('window') ?? null,
          series: rawChannels.map((ch) => {
            const samples = cache.history(ch, from, to, limit)
            return { channel: ch, unit: cache.unit(ch), count: samples.length, samples }
          }),
        },
      }
    }),
    route('GET', '/api/v1/telemetry/health', 'viewer', () => {
      const adapters = ingestion.health()
      const overall = adapters.some((a) => a.status === 'down') ? 'down' : adapters.some((a) => a.status === 'degraded') ? 'degraded' : 'ok'
      return {
        body: {
          overall,
          mode: ingestion.getMode(),
          tick: ingestion.getTick(),
          lastTickAt: metrics.get('ingestion.lastTickAt') || null,
          adapters,
          staleChannels: cache.allStale(Date.now(), 8000),
          stream: { clients: hub.clientsList() },
        },
      }
    }),
  )

  // ---------- adapters / replay ----------
  routes.push(
    route('GET', '/api/v1/adapters', 'viewer', () => ({
      body: {
        mode: ingestion.getMode(),
        replaySpeed: ingestion.getReplaySpeed(),
        replayFrames: (ingestion as unknown as { replayAdapter: { frameCount: number } }).replayAdapter?.frameCount ?? 0,
        adapters: ingestion.health(),
        staleChannels: cache.allStale(Date.now(), 8000),
      },
    })),
    route('POST', '/api/v1/adapters/:id/fail', 'operator', ({ params, body, auth }) => {
      if (!body || typeof body.fail !== 'boolean') throw new HttpError(422, 'INVALID_BODY', 'Body must be { "fail": boolean }')
      const ok = ingestion.injectFailure(params.id, body.fail)
      if (!ok) throw new HttpError(404, 'ADAPTER_NOT_FOUND', `Adapter ${params.id} is not active`)
      store.addAudit({ actor: auth.actor, role: auth.role, action: 'adapter.fail_injection', target: params.id, details: { fail: body.fail } })
      return { body: { adapterId: params.id, injectedFailure: body.fail, adapters: ingestion.health() } }
    }),
    route('POST', '/api/v1/replay/start', 'operator', ({ body, auth }) => {
      const speed = typeof body?.speed === 'number' ? body.speed : undefined
      if (speed !== undefined) ingestion.setReplaySpeed(speed)
      ingestion.setMode('replay' as IngestionMode)
      store.addAudit({ actor: auth.actor, role: auth.role, action: 'replay.start', target: 'ingestion', details: { speed: ingestion.getReplaySpeed() } })
      return { body: { mode: ingestion.getMode(), speed: ingestion.getReplaySpeed() } }
    }),
    route('POST', '/api/v1/replay/stop', 'operator', ({ auth }) => {
      ingestion.setMode('mock')
      store.addAudit({ actor: auth.actor, role: auth.role, action: 'replay.stop', target: 'ingestion' })
      return { body: { mode: ingestion.getMode() } }
    }),
    route('GET', '/api/v1/replay/status', 'viewer', () => ({
      body: {
        mode: ingestion.getMode(),
        speed: ingestion.getReplaySpeed(),
        frames: (ingestion as unknown as { replayAdapter: { frameCount: number } }).replayAdapter?.frameCount ?? 0,
      },
    })),
  )

  // ---------- alerts ----------
  routes.push(
    route('GET', '/api/v1/alerts', 'viewer', ({ query }) => {
      const q: AlertQuery = {
        pluginId: query.get('plugin') ?? undefined,
        severity: query.get('severity') ?? undefined,
        status: query.get('status') ?? undefined,
        from: query.get('from') ?? undefined,
        to: query.get('to') ?? undefined,
        q: query.get('q') ?? undefined,
        limit: query.get('limit') ? Number(query.get('limit')) : undefined,
      }
      const alerts = deps.alerts.list(q)
      return { body: { alerts, count: alerts.length, summary: deps.alerts.summary() } }
    }),
    route('GET', '/api/v1/alerts/summary', 'viewer', () => ({ body: deps.alerts.summary() })),
    route('POST', '/api/v1/alerts/:id/ack', 'operator', ({ params, auth }) => {
      const alert = deps.alerts.updateStatus(params.id, 'ack', auth.actor)
      if (!alert) throw new HttpError(404, 'ALERT_NOT_FOUND', `Alert ${params.id} does not exist`)
      store.addAudit({ actor: auth.actor, role: auth.role, action: 'alert.ack', target: params.id })
      return { body: { alert } }
    }),
    route('POST', '/api/v1/alerts/:id/resolve', 'operator', ({ params, auth }) => {
      const alert = deps.alerts.updateStatus(params.id, 'resolve', auth.actor)
      if (!alert) throw new HttpError(404, 'ALERT_NOT_FOUND', `Alert ${params.id} does not exist`)
      store.addAudit({ actor: auth.actor, role: auth.role, action: 'alert.resolve', target: params.id })
      return { body: { alert } }
    }),
    route('DELETE', '/api/v1/alerts/:id', 'operator', ({ params, auth }) => {
      if (!deps.alerts.delete(params.id)) throw new HttpError(404, 'ALERT_NOT_FOUND', `Alert ${params.id} does not exist`)
      store.addAudit({ actor: auth.actor, role: auth.role, action: 'alert.delete', target: params.id })
      return { body: { removed: true, alertId: params.id } }
    }),
  )

  // ---------- alert rules ----------
  const ruleVersions = new Map<string, number>()
  const ruleVersion = (id: string): number => ruleVersions.get(id) ?? 1
  routes.push(
    route('GET', '/api/v1/alert-rules', 'viewer', () => ({ body: { rules: store.state.alertRules, count: store.state.alertRules.length } })),
    route('PUT', '/api/v1/alert-rules/:id', 'operator', ({ req, params, body, auth }) => {
      const rule = store.state.alertRules.find((r) => r.id === params.id)
      if (!rule) throw new HttpError(404, 'RULE_NOT_FOUND', `Alert rule ${params.id} does not exist`)
      if (!body || typeof body !== 'object') throw new HttpError(422, 'RULE_VALIDATION_FAILED', 'Body must be an object')
      const issues: string[] = []
      if (body.operator !== undefined && !['gte', 'lte'].includes(body.operator)) issues.push('operator must be "gte" or "lte"')
      if (body.threshold !== undefined && (typeof body.threshold !== 'number' || !Number.isFinite(body.threshold))) issues.push('threshold must be a finite number')
      if (body.severity !== undefined && !['alert', 'warn', 'info'].includes(body.severity)) issues.push('severity must be alert | warn | info')
      if (body.enabled !== undefined && typeof body.enabled !== 'boolean') issues.push('enabled must be boolean')
      if (body.cooldownMs !== undefined && (typeof body.cooldownMs !== 'number' || body.cooldownMs < 0 || body.cooldownMs > 3_600_000)) issues.push('cooldownMs must be 0..3600000')
      if (body.name !== undefined && (typeof body.name !== 'string' || body.name.trim().length === 0)) issues.push('name must be a non-empty string')
      if (body.message !== undefined && (typeof body.message !== 'string' || body.message.length > 300)) issues.push('message must be a string up to 300 chars')
      if (issues.length > 0) throw new HttpError(422, 'RULE_VALIDATION_FAILED', 'Invalid alert rule update', { issues })
      const currentVersion = ruleVersion(rule.id)
      requirePrecondition(req, body, currentVersion, etagFor(currentVersion))
      const before = { ...rule }
      const next: AlertRule = { ...rule }
      if (body.name !== undefined) next.name = body.name.trim()
      if (body.operator !== undefined) next.operator = body.operator
      if (body.threshold !== undefined) next.threshold = body.threshold
      if (body.severity !== undefined) next.severity = body.severity
      if (body.enabled !== undefined) next.enabled = body.enabled
      if (body.cooldownMs !== undefined) next.cooldownMs = body.cooldownMs
      if (body.message !== undefined) next.message = body.message
      const idx = store.state.alertRules.indexOf(rule)
      store.state.alertRules[idx] = next
      const nextVersion = currentVersion + 1
      ruleVersions.set(rule.id, nextVersion)
      store.addAudit({ actor: auth.actor, role: auth.role, action: 'alert_rule.update', target: rule.id, details: { before, after: next } })
      store.save()
      return { body: { rule: next, etag: etagFor(nextVersion) }, headers: { ETag: etagFor(nextVersion) } }
    }),
  )

  // ---------- webhooks ----------
  routes.push(
    route('GET', '/api/v1/webhooks', 'viewer', () => ({ body: { webhooks: store.state.webhooks, count: store.state.webhooks.length } })),
    route('POST', '/api/v1/webhooks', 'operator', ({ body, auth }) => {
      if (!body || typeof body !== 'object' || typeof body.url !== 'string') {
        throw new HttpError(422, 'WEBHOOK_VALIDATION_FAILED', 'Body must include url')
      }
      let parsed: URL
      try {
        parsed = new URL(body.url)
      } catch {
        throw new HttpError(422, 'WEBHOOK_VALIDATION_FAILED', 'url must be a valid http(s) URL')
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new HttpError(422, 'WEBHOOK_VALIDATION_FAILED', 'url must use http or https')
      }
      const events = Array.isArray(body.events) && body.events.length > 0 ? body.events : ['alert']
      for (const e of events) if (!['alert', 'inference'].includes(e)) throw new HttpError(422, 'WEBHOOK_VALIDATION_FAILED', `events contains unsupported value ${String(e)}`)
      const webhook = {
        id: newId('whk'),
        url: parsed.toString(),
        events,
        pluginIds: Array.isArray(body.pluginIds) ? body.pluginIds.map(String) : null,
        enabled: body.enabled !== false,
        createdAt: nowIso(),
        createdBy: auth.actor,
      }
      store.state.webhooks.push(webhook)
      store.addAudit({ actor: auth.actor, role: auth.role, action: 'webhook.create', target: webhook.id, details: { url: webhook.url, events } })
      store.scheduleSave()
      return { status: 201, body: { webhook } }
    }),
    route('DELETE', '/api/v1/webhooks/:id', 'operator', ({ params, auth }) => {
      const idx = store.state.webhooks.findIndex((w) => w.id === params.id)
      if (idx < 0) throw new HttpError(404, 'WEBHOOK_NOT_FOUND', `Webhook ${params.id} does not exist`)
      store.state.webhooks.splice(idx, 1)
      store.addAudit({ actor: auth.actor, role: auth.role, action: 'webhook.delete', target: params.id })
      store.scheduleSave()
      return { body: { removed: true, webhookId: params.id } }
    }),
    route('POST', '/api/v1/webhooks/:id/test', 'operator', ({ params, auth }) => {
      const webhook = store.state.webhooks.find((w) => w.id === params.id)
      if (!webhook) throw new HttpError(404, 'WEBHOOK_NOT_FOUND', `Webhook ${params.id} does not exist`)
      deps.webhooks.enqueue(webhook, {
        event: 'alert',
        data: { test: true, message: 'HELIOS webhook test event', requestedBy: auth.actor },
        dedupeKey: `test:${webhook.id}:${newId('t')}`,
      })
      return { status: 202, body: { queued: true, webhookId: webhook.id } }
    }),
  )

  // ---------- inference ----------
  routes.push(
    route('GET', '/api/v1/inference/substorm/latest', 'viewer', ({ query }) => {
      const latest = inference.latest() ?? null
      const horizon = query.get('horizon') ? Number(query.get('horizon')) : undefined
      const selected =
        latest && horizon !== undefined ? (latest.horizons.find((h) => h.horizonMinutes === horizon) ?? null) : undefined
      return { body: { inference: latest, ...(selected !== undefined ? { selected } : {}), stream: 'inference.substorm' } }
    }),
    route('GET', '/api/v1/inference/substorm/history', 'viewer', ({ query }) => {
      const limit = Number(query.get('limit') ?? 50) || 50
      const history = inference.history(limit)
      return { body: { history, count: history.length } }
    }),
    route('POST', '/api/v1/inference/substorm/jobs', 'operator', ({ body, auth }) => {
      const job = inference.enqueue(typeof body?.reason === 'string' ? body.reason : 'manual')
      store.addAudit({ actor: auth.actor, role: auth.role, action: 'inference.job.create', target: job.id })
      return { status: 202, body: { job }, headers: { Location: `/api/v1/inference/substorm/jobs/${job.id}` } }
    }),
    route('GET', '/api/v1/inference/substorm/jobs', 'viewer', ({ query }) => {
      const limit = Number(query.get('limit') ?? 20) || 20
      return { body: { jobs: inference.jobsList(limit) } }
    }),
    route('GET', '/api/v1/inference/substorm/jobs/:id', 'viewer', ({ params }) => {
      const job = inference.getJob(params.id)
      if (!job) throw new HttpError(404, 'JOB_NOT_FOUND', `Inference job ${params.id} does not exist`)
      return { body: { job } }
    }),
  )

  // ---------- audit / metrics ----------
  routes.push(
    route('GET', '/api/v1/audit', 'viewer', ({ query }) => {
      const limit = Math.min(1000, Math.max(1, Number(query.get('limit') ?? 100) || 100))
      const action = query.get('action')
      const target = query.get('target')
      let entries: AuditEntry[] = [...store.state.audit].reverse()
      if (action) entries = entries.filter((e) => e.action === action)
      if (target) entries = entries.filter((e) => e.target === target)
      entries = entries.slice(0, limit)
      return { body: { entries, count: entries.length } }
    }),
    route('GET', '/api/v1/metrics', 'viewer', () => {
      const adapters = ingestion.health()
      const counters = metrics.snapshot()
      const errorSum = adapters.reduce((a, ad) => a + ad.errorCount, 0)
      const ticks = Math.max(1, metrics.get('ingestion.ticks'))
      const runs = Math.max(1, ticks * Math.max(1, adapters.length))
      return {
        body: {
          ts: nowIso(),
          uptimeSec: Math.round((Date.now() - (deps.startedAt ?? Date.now())) / 1000),
          memoryMb: Math.round((process.memoryUsage().rss / (1024 * 1024)) * 10) / 10,
          ingestion: {
            lagMs: metrics.get('ingestion.lagMs'),
            queueDepth: 0,
            ticks,
            samples: metrics.get('ingestion.samples'),
            errors: metrics.get('ingestion.errors'),
            pluginErrorRate: Math.round((errorSum / runs) * 10000) / 10000,
          },
          inference: {
            queueDepth: metrics.get('inference.queueDepth'),
            jobsQueued: metrics.get('inference.jobsQueued'),
            jobsDone: metrics.get('inference.jobsDone'),
            jobsFailed: metrics.get('inference.jobsFailed'),
            lastLatencyMs: metrics.get('inference.lastLatencyMs'),
          },
          webhooks: {
            queueDepth: metrics.get('webhook.queueDepth'),
            deliveries: metrics.get('webhook.deliveries'),
            failures: metrics.get('webhook.failures'),
            deduped: metrics.get('webhook.deduped'),
          },
          stream: {
            sseClients: metrics.get('stream.sseClients'),
            wsClients: metrics.get('stream.wsClients'),
            eventsBroadcast: metrics.get('stream.eventsBroadcast'),
            eventsSent: metrics.get('stream.eventsSent'),
            droppedWhilePaused: metrics.get('stream.droppedWhilePaused'),
            clients: hub.clientsList(),
          },
          alerts: deps.alerts.summary(),
          adapters,
          counters,
        },
      }
    }),
  )

  // ---------- HTTP request handler ----------
  const handler = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : ''
    const allowedOrigin =
      config.corsOrigins.includes('*') ? (origin || '*') : config.corsOrigins.includes(origin) ? origin : ''
    if (allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin)
      res.setHeader('Vary', 'Origin')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-API-Key, If-Match')
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS')
      res.setHeader('Access-Control-Expose-Headers', 'ETag, Location, Content-Disposition')
    }
    if (req.method === 'OPTIONS') {
      res.statusCode = 204
      res.end()
      return
    }

    const sendJson = (status: number, data: unknown, headers: Record<string, string> = {}) => {
      const payload = JSON.stringify(data)
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(payload), ...headers })
      res.end(payload)
    }

    try {
      if (url.pathname === '/health' || url.pathname === '/api/v1/health') {
        const adapters = ingestion.health()
        const overall = adapters.some((a) => a.status === 'down') ? 'down' : adapters.some((a) => a.status === 'degraded') ? 'degraded' : 'ok'
        sendJson(200, {
          status: 'ok',
          service: 'helios-telemetry-backend',
          version: '0.1.0',
          time: nowIso(),
          uptimeSec: Math.round((Date.now() - (deps.startedAt ?? Date.now())) / 1000),
          mode: ingestion.getMode(),
          overallHealth: overall,
          adapters: adapters.map((a) => ({ id: a.id, status: a.status })),
          staleChannels: cache.allStale(Date.now(), 8000),
        })
        return
      }

      if (url.pathname === '/api/v1/openapi.yaml' && req.method === 'GET') {
        try {
          const yaml = fs.readFileSync(openApiFile, 'utf8')
          res.writeHead(200, { 'content-type': 'application/yaml; charset=utf-8' })
          res.end(yaml)
        } catch {
          sendJson(404, { error: { code: 'OPENAPI_NOT_FOUND', message: 'OpenAPI document is not available' } })
        }
        return
      }

      if (url.pathname === '/metrics' && req.method === 'GET') {
        const snapshot = metrics.snapshot()
        const lines: string[] = [
          '# HELP helios_uptime_seconds Process uptime in seconds',
          '# TYPE helios_uptime_seconds gauge',
          `helios_uptime_seconds ${Math.round((Date.now() - (deps.startedAt ?? Date.now())) / 1000)}`,
        ]
        for (const [key, value] of Object.entries(snapshot)) {
          const name = `helios_${key.replace(/[^a-zA-Z0-9_]/g, '_')}`
          lines.push(`# TYPE ${name} gauge`, `${name} ${value}`)
        }
        const adapters = ingestion.health()
        lines.push('# TYPE helios_adapter_up gauge')
        for (const a of adapters) lines.push(`helios_adapter_up{adapter="${a.id}",status="${a.status}"} ${a.status === 'ok' ? 1 : 0}`)
        lines.push('# TYPE helios_alerts_open gauge', `helios_alerts_open ${store.state.alerts.filter((a) => a.status === 'open').length}`)
        res.writeHead(200, { 'content-type': 'text/plain; version=0.0.4; charset=utf-8' })
        res.end(lines.join('\n') + '\n')
        return
      }

      // SSE endpoint (long-lived)
      if (url.pathname === '/api/v1/stream/sse' && req.method === 'GET') {
        const auth = resolveAuth(req, url, config)
        if (!auth) {
          sendJson(401, { error: { code: 'UNAUTHORIZED', message: 'Missing or invalid API token' } })
          return
        }
        const channels = url.searchParams.get('channels')?.split(',').map((s) => s.trim()).filter(Boolean)
        const streams = url.searchParams.get('streams')?.split(',').map((s) => s.trim()).filter(Boolean)
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache, no-transform',
          connection: 'keep-alive',
          'x-accel-buffering': 'no',
        })
        res.write(': connected to HELIOS stream\n\n')
        const send = (event: unknown) => {
          const e = event as { type: string }
          res.write(`event: ${e.type}\ndata: ${JSON.stringify(event)}\n\n`)
        }
        const client = hub.addClient('sse', send, () => res.end(), channels, streams)
        const cleanup = () => {
          hub.removeClient(client.id)
        }
        req.on('close', cleanup)
        req.on('error', cleanup)
        metrics.inc('stream.sseConnections')
        return
      }

      // Normal REST routes
      const matchingPath = routes.filter((r) => r.regex.test(url.pathname))
      const found = matchingPath.find((r) => r.method === req.method)
      if (!found) {
        if (matchingPath.length > 0) {
          sendJson(405, { error: { code: 'METHOD_NOT_ALLOWED', message: `${req.method} is not allowed for ${url.pathname}` } })
        } else {
          sendJson(404, { error: { code: 'NOT_FOUND', message: `No route for ${req.method} ${url.pathname}` } })
        }
        return
      }

      let auth: Auth | null = null
      if (found.role === 'public') {
        auth = { role: 'viewer', actor: 'public' }
      } else {
        auth = resolveAuth(req, url, config)
        if (!auth) {
          sendJson(401, { error: { code: 'UNAUTHORIZED', message: 'Missing or invalid API token' } })
          return
        }
        if (ROLE_RANK[auth.role] < ROLE_RANK[found.role]) {
          sendJson(403, {
            error: {
              code: 'FORBIDDEN',
              message: `Role "${auth.role}" cannot perform this action; requires "${found.role}"`,
              requiredRole: found.role,
              actualRole: auth.role,
            },
          })
          return
        }
      }

      const m = found.regex.exec(url.pathname)!
      const params: Record<string, string> = {}
      found.keys.forEach((key, i) => {
        params[key] = decodeURIComponent(m[i + 1])
      })

      let body: any
      if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'DELETE') {
        body = await readBody(req)
      }

      const result = await found.handler({ req, url, params, query: url.searchParams, body, auth, res })
      if (result.raw) {
        res.writeHead(result.status ?? 200, { 'content-type': result.raw.contentType })
        res.end(result.raw.data)
        return
      }
      const headers: Record<string, string> = { ...(result.headers ?? {}) }
      if (result.status === 204) {
        res.writeHead(204, headers)
        res.end()
        return
      }
      sendJson(result.status ?? 200, result.body ?? {}, headers)
    } catch (err) {
      if (err instanceof HttpError) {
        sendJson(err.status, { error: { code: err.code, message: err.message, ...(err.details !== undefined ? { details: err.details } : {}) } })
        return
      }
      log('error', 'unhandled request error', { method: req.method, path: url.pathname, error: err instanceof Error ? err.stack ?? err.message : String(err) })
      sendJson(500, { error: { code: 'INTERNAL_ERROR', message: 'Unexpected server error' } })
    }
  }

  return { handler, routes }
}

function toMs(raw: string): number {
  if (/^\d+$/.test(raw)) return Number(raw)
  return Date.parse(raw)
}

export { RESERVED_ACTIONS }

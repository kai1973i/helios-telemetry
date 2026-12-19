import type { ConfigValue, WidgetConfig } from '../types'

const rawBase = (import.meta.env.VITE_API_BASE as string | undefined)?.trim()
const API_BASE = rawBase ? rawBase.replace(/\/+$/, '') : '/api/v1'
// Only read from the environment. Never ship a default token in the bundle.
const API_TOKEN = (import.meta.env.VITE_API_TOKEN as string | undefined)?.trim() ?? ''
/** True when a token is configured; without it the UI stays read-only. */
export const hasApiToken = API_TOKEN.length > 0

export class ApiRequestError extends Error {
  status: number
  code: string
  details?: unknown

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message)
    this.name = 'ApiRequestError'
    this.status = status
    this.code = code
    this.details = details
  }
}

export interface JsonSchemaProperty {
  type?: string | string[]
  title?: string
  description?: string
  enum?: unknown[]
  default?: unknown
  minimum?: number
  maximum?: number
  minLength?: number
  maxLength?: number
  pattern?: string
}

export interface PluginManifest {
  id: string
  name: string
  version: string
  description: string
  author: string
  category: string
  permissions: string[]
  slots: string[]
  streams: string[]
  isCore: boolean
  configVersion?: number
  configSchema: {
    type?: string
    properties?: Record<string, JsonSchemaProperty>
    required?: string[]
    additionalProperties?: boolean
  }
}

export interface PluginConfigView {
  pluginId: string
  version: number
  etag: string
  config: Record<string, unknown>
  updatedAt: string
  updatedBy: string
}

export interface BackendWidget {
  instanceId: string
  pluginId: string
  x: number
  y: number
  w: number
  h: number
  config?: Record<string, unknown>
}

export interface BackendTab {
  id: string
  label: string
  order?: number
  grid: { cols: number; rowHeight: number; widgets: BackendWidget[] }
}

export interface BackendWorkspace {
  id: string
  name: string
  description?: string
  schemaVersion: number
  version: number
  etag?: string
  activeTabId: string
  customizable: boolean
  tabs: BackendTab[]
  tabMetadata?: Array<{
    id: string
    label: string
    activePluginCount: number
    widgetCount: number
    pluginIds: string[]
  }>
}

export interface PresetLayout {
  activeTabId: string
  customizable: boolean
  tabs: BackendTab[]
}

export interface BackendPreset {
  id: string
  name: string
  workspaceId: string
  schemaVersion: number
  version: number
  etag?: string
  layout: PresetLayout
  pluginConfigs: Record<string, Record<string, unknown>>
  updatedAt?: string
}

export interface ApiAlert {
  id: string
  ts: string
  time: string
  pluginId: string
  ruleId?: string
  source?: string
  severity: 'alert' | 'warn' | 'info'
  title: string
  message?: string
  status: 'open' | 'ack' | 'resolved' | string
  count?: number
}

export interface ChannelReading {
  value: number
  ts: number
  unit: string
  stale: boolean
  payload?: unknown
}

interface WidgetHistoryPoint {
  ts: number
  value: number
}

export interface LatestTelemetry {
  schemaVersion: number
  updatedAt: string
  tick: number
  mode: string
  readings: Record<string, ChannelReading>
  widgets: {
    solarWind: {
      speed: number
      unit?: string
      speedMph?: number
      density?: number | null
      trendPct?: number
      thresholdWarning?: boolean
      signalThreshold?: number
      history?: WidgetHistoryPoint[]
    }
    imf: {
      bz: number
      bx?: number | null
      by?: number | null
      bt?: number | null
      threshold?: number
      thresholdWarning?: boolean
      history?: WidgetHistoryPoint[]
    }
    kp: { value: number; rating?: string; history?: WidgetHistoryPoint[] }
    xray: { flux: number; fluxClass?: string | null; history?: WidgetHistoryPoint[] }
    aurora?: { activity: number | null; payload?: unknown; history?: WidgetHistoryPoint[] }
    sats?: Array<{ id: string; name: string; latency: number; thermal: number; status?: string }>
    substorm?: unknown
    alerts?: ApiAlert[]
  }
  health?: unknown
}

function apiUrl(path: string): string {
  return `${API_BASE}${path.startsWith('/') ? path : `/${path}`}`
}

interface RequestOptions {
  method?: string
  body?: unknown
  version?: number
  auth?: boolean
}

async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<{ data: T; etag: string | null }> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (options.auth !== false && API_TOKEN) headers.Authorization = `Bearer ${API_TOKEN}`
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'
  if (options.version !== undefined) headers['If-Match'] = `"v${options.version}"`

  let response: Response
  try {
    response = await fetch(apiUrl(path), {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    })
  } catch {
    throw new ApiRequestError(0, 'NETWORK_ERROR', 'Backend is not reachable')
  }

  const etag = response.headers.get('ETag')
  if (!response.ok) {
    let code = 'HTTP_ERROR'
    let message = `Request failed with status ${response.status}`
    let details: unknown
    try {
      const payload = (await response.json()) as { error?: { code?: string; message?: string; details?: unknown } }
      if (payload?.error) {
        code = payload.error.code ?? code
        message = payload.error.message ?? message
        details = payload.error.details
      }
    } catch {
      // body was not JSON
    }
    throw new ApiRequestError(response.status, code, message, details)
  }

  const data = response.status === 204 ? (null as T) : ((await response.json()) as T)
  return { data, etag }
}

// ---------- plugins ----------

export async function getPlugins(): Promise<{ plugins: PluginManifest[]; count: number }> {
  return (await apiRequest<{ plugins: PluginManifest[]; count: number }>('/plugins')).data
}

export async function getPluginConfig(id: string): Promise<PluginConfigView> {
  return (await apiRequest<PluginConfigView>(`/plugins/${encodeURIComponent(id)}/config`)).data
}

export async function putPluginConfig(
  id: string,
  config: WidgetConfig,
  version: number,
): Promise<PluginConfigView> {
  const { data } = await apiRequest<PluginConfigView>(`/plugins/${encodeURIComponent(id)}/config`, {
    method: 'PUT',
    body: { config, version },
    version,
  })
  return data
}

// ---------- workspaces / presets ----------

export async function getWorkspaces(): Promise<{
  activeWorkspaceId: string
  workspaces: BackendWorkspace[]
}> {
  return (
    await apiRequest<{ activeWorkspaceId: string; workspaces: BackendWorkspace[] }>('/workspaces')
  ).data
}

export async function putWorkspace(
  id: string,
  payload: {
    activeTabId?: string
    customizable?: boolean
    tabs?: BackendTab[]
    version?: number
  },
  version: number,
): Promise<{ workspace: BackendWorkspace; etag?: string }> {
  const { data } = await apiRequest<{ workspace: BackendWorkspace; etag?: string }>(
    `/workspaces/${encodeURIComponent(id)}`,
    { method: 'PUT', body: { ...payload, version }, version },
  )
  return data
}

export async function getPresets(workspaceId?: string): Promise<{ presets: BackendPreset[]; count: number }> {
  const query = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : ''
  return (await apiRequest<{ presets: BackendPreset[]; count: number }>(`/presets${query}`)).data
}

export async function getPreset(id: string): Promise<{ preset: BackendPreset; etag?: string }> {
  return (
    await apiRequest<{ preset: BackendPreset; etag?: string }>(`/presets/${encodeURIComponent(id)}`)
  ).data
}

export async function createPreset(payload: {
  name: string
  workspaceId?: string
  layout: PresetLayout
  pluginConfigs?: Record<string, Record<string, unknown>>
}): Promise<{ preset: BackendPreset; etag?: string }> {
  return (
    await apiRequest<{ preset: BackendPreset; etag?: string }>('/presets', {
      method: 'POST',
      body: payload,
    })
  ).data
}

export async function updatePreset(
  id: string,
  payload: {
    name?: string
    layout?: PresetLayout
    pluginConfigs?: Record<string, Record<string, unknown>>
    version?: number
  },
  version: number,
): Promise<{ preset: BackendPreset; etag?: string }> {
  return (
    await apiRequest<{ preset: BackendPreset; etag?: string }>(`/presets/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: { ...payload, version },
      version,
    })
  ).data
}

// ---------- telemetry / alerts / stream ----------

export async function getLatestTelemetry(): Promise<LatestTelemetry> {
  return (await apiRequest<LatestTelemetry>('/telemetry/latest')).data
}

export async function getAlerts(params: { limit?: number } = {}): Promise<{ alerts: ApiAlert[] }> {
  const query = params.limit ? `?limit=${params.limit}` : ''
  return (await apiRequest<{ alerts: ApiAlert[] }>(`/alerts${query}`)).data
}

export async function deleteAlert(id: string): Promise<void> {
  await apiRequest(`/alerts/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

/**
 * Opens the backend SSE stream. EventSource reconnects automatically.
 * Relative URLs go through the Vite dev proxy (see vite.config.ts).
 */
export function createTelemetryStream(): EventSource {
  const params = new URLSearchParams({ streams: 'raw,alerts,health' })
  if (API_TOKEN) params.set('token', API_TOKEN)
  return new EventSource(apiUrl(`/stream/sse?${params.toString()}`))
}

export function toWidgetConfig(raw: Record<string, unknown> | undefined | null): WidgetConfig {
  const out: WidgetConfig = {}
  if (!raw) return out
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      out[key] = value as ConfigValue
    }
  }
  return out
}

export type Role = 'viewer' | 'operator' | 'admin'

export interface JsonSchema {
  type?: string | string[]
  title?: string
  description?: string
  enum?: unknown[]
  const?: unknown
  minimum?: number
  maximum?: number
  minLength?: number
  maxLength?: number
  pattern?: string
  default?: unknown
  items?: JsonSchema
  properties?: Record<string, JsonSchema>
  required?: string[]
  additionalProperties?: boolean | JsonSchema
}

export interface SandboxMeta {
  runtime: 'isolated-js'
  memoryLimitMb: number
  timeoutMs: number
  network: boolean
  allowedChannels: string[]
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
  streams: Array<'raw' | 'inference' | 'alerts' | 'health'>
  configSchema: JsonSchema
  sandbox?: SandboxMeta
  isCore: boolean
  installedAt: string
}

export interface PluginConfigRecord {
  pluginId: string
  version: number
  config: Record<string, unknown>
  updatedAt: string
  updatedBy: string
}

export interface GridWidget {
  instanceId: string
  pluginId: string
  x: number
  y: number
  w: number
  h: number
  config?: Record<string, unknown>
}

export interface WorkspaceTab {
  id: string
  label: string
  order: number
  grid: { cols: number; rowHeight: number; widgets: GridWidget[] }
}

export interface Workspace {
  id: string
  name: string
  description?: string
  schemaVersion: 1
  version: number
  activeTabId: string
  customizable: boolean
  tabs: WorkspaceTab[]
  createdAt: string
  updatedAt: string
  updatedBy?: string
}

export interface Preset {
  id: string
  name: string
  workspaceId: string
  schemaVersion: 1
  version: number
  layout: {
    activeTabId: string
    customizable: boolean
    tabs: Array<Omit<WorkspaceTab, 'grid'> & { grid: { cols: number; rowHeight: number; widgets: GridWidget[] } }>
  }
  pluginConfigs: Record<string, Record<string, unknown>>
  createdAt: string
  updatedAt: string
}

export interface Sample {
  ts: number
  value: number
  payload?: unknown
}

export interface ChannelReading {
  value: number
  ts: number
  unit: string
  stale: boolean
  payload?: unknown
}

export type AdapterStatus = 'ok' | 'degraded' | 'down' | 'disabled'

export interface AdapterHealth {
  id: string
  name: string
  status: AdapterStatus
  mode: 'mock' | 'replay'
  channels: string[]
  consecutiveFailures: number
  errorCount: number
  lastSuccessAt: number | null
  lastError: string | null
  lastErrorAt: number | null
  latencyMs: number | null
  backoffUntil: number | null
  rateLimitMs: number
  injectedFailure: boolean
}

export interface AdapterPollResult {
  samples: Array<{ channel: string; value: number; payload?: unknown; unit?: string }>
}

export interface TelemetryAdapter {
  readonly id: string
  readonly name: string
  readonly channels: string[]
  readonly rateLimitMs: number
  poll(now: number, ctx: { tick: number; mode: 'mock' | 'replay' }): Promise<AdapterPollResult>
}

export type AlertSeverity = 'alert' | 'warn' | 'info'

export interface Alert {
  id: string
  ts: string
  time: string
  pluginId: string
  source: string
  ruleId: string
  severity: AlertSeverity
  title: string
  message: string
  value: number | null
  threshold: number | null
  status: 'open' | 'ack' | 'resolved'
  dedupeKey: string
  count: number
  firstSeenAt: string
  lastSeenAt: string
  acknowledgedBy?: string
  resolvedBy?: string
}

export type RuleKind = 'threshold' | 'trend' | 'sensor_outage' | 'inference'

export interface AlertRule {
  id: string
  pluginId: string
  name: string
  kind: RuleKind
  metric: string
  operator: 'gte' | 'lte'
  threshold: number
  severity: AlertSeverity
  enabled: boolean
  cooldownMs: number
  lookbackMs?: number
  horizonMinutes?: number
  message: string
}

export interface Webhook {
  id: string
  url: string
  events: Array<'alert' | 'inference'> 
  pluginIds: string[] | null
  enabled: boolean
  createdAt: string
  createdBy: string
}

export interface AuditEntry {
  id: string
  ts: string
  actor: string
  role: Role
  action: string
  target: string
  details?: Record<string, unknown>
}

export interface SubstormHorizon {
  horizonMinutes: 15 | 30 | 45 | 60
  probability: number
  lower: number
  upper: number
}

export interface SubstormInference {
  id: string
  ts: string
  stream: 'inference.substorm'
  modelVersion: string
  modelType: string
  horizons: SubstormHorizon[]
  features: {
    bins: number
    binMinutes: number
    windowMinutes: number
    sampleCount: number
    meanBzNt: number
    minBzNt: number
    meanSpeedKms: number
    meanKp: number
    log10MeanXray: number
    meanAuroraActivity: number
  }
  calibration: {
    method: string
    ece: number
    status: string
    classImbalance: { positiveRate: number; note: string }
  }
  inputWatermark: number
  latencyMs: number
  disclaimer: string
}

export interface StreamEvent {
  type: string
  stream: 'raw' | 'inference' | 'alerts' | 'health' | 'control'
  ts: string
  sequence: number
  data: unknown
}

export interface StreamFilter {
  channels: Set<string> | null
  streams: Set<string> | null
}

export interface AuditInput {
  actor: string
  role: Role
  action: string
  target: string
  details?: Record<string, unknown>
}

export interface StateShape {
  schemaVersion: 1
  activeWorkspaceId: string
  workspaces: Workspace[]
  presets: Preset[]
  pluginConfigs: Record<string, PluginConfigRecord>
  customPlugins: PluginManifest[]
  alerts: Alert[]
  alertRules: AlertRule[]
  webhooks: Webhook[]
  audit: AuditEntry[]
  inferenceHistory: SubstormInference[]
}

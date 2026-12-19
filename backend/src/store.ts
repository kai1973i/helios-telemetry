import fs from 'node:fs'
import path from 'node:path'
import { config as appConfig } from './config'
import { CORE_PLUGINS, validateManifest } from './manifests'
import type {
  Alert,
  AlertRule,
  AuditInput,
  AuditEntry,
  PluginConfigRecord,
  PluginManifest,
  Preset,
  Role,
  StateShape,
  Workspace,
  WorkspaceTab,
} from './types'
import { defaultsFromSchema } from './validate'
import { log, newId, nowIso } from './util'

function widget(instanceId: string, pluginId: string, x: number, y: number, w: number, h: number) {
  return { instanceId, pluginId, x, y, w, h }
}

function tab(id: string, label: string, order: number, widgets: ReturnType<typeof widget>[]): WorkspaceTab {
  return { id, label, order, grid: { cols: 12, rowHeight: 72, widgets } }
}

export const SEED_ALERT_RULES: AlertRule[] = [
  {
    id: 'rule-bz-southward',
    pluginId: 'imf-bz',
    name: 'Southward IMF Bz',
    kind: 'threshold',
    metric: 'imf.bz',
    operator: 'lte',
    threshold: -10,
    severity: 'warn',
    enabled: true,
    cooldownMs: 60_000,
    message: 'IMF Bz is strongly southward (<= {{threshold}} nT)',
  },
  {
    id: 'rule-solar-wind-storm',
    pluginId: 'solar-wind',
    name: 'Solar wind storm speed',
    kind: 'threshold',
    metric: 'solar_wind.speed',
    operator: 'gte',
    threshold: 650,
    severity: 'warn',
    enabled: true,
    cooldownMs: 60_000,
    message: 'Solar wind speed crossed the storm threshold (>= {{threshold}} km/s)',
  },
  {
    id: 'rule-solar-wind-extreme',
    pluginId: 'solar-wind',
    name: 'Solar wind extreme speed',
    kind: 'threshold',
    metric: 'solar_wind.speed',
    operator: 'gte',
    threshold: 780,
    severity: 'alert',
    enabled: true,
    cooldownMs: 60_000,
    message: 'Solar wind speed is extreme (>= {{threshold}} km/s)',
  },
  {
    id: 'rule-solar-wind-trend',
    pluginId: 'solar-wind',
    name: 'Solar wind speed rising',
    kind: 'trend',
    metric: 'solar_wind.speed',
    operator: 'gte',
    threshold: 45,
    severity: 'info',
    enabled: true,
    cooldownMs: 120_000,
    lookbackMs: 120_000,
    message: 'Solar wind speed rose by {{value}} km/s within {{lookback}}',
  },
  {
    id: 'rule-kp-storm',
    pluginId: 'kp-index',
    name: 'Geomagnetic storm (Kp)',
    kind: 'threshold',
    metric: 'kp.index',
    operator: 'gte',
    threshold: 5,
    severity: 'warn',
    enabled: true,
    cooldownMs: 60_000,
    message: 'Kp index reached storm level (>= {{threshold}})',
  },
  {
    id: 'rule-kp-severe',
    pluginId: 'kp-index',
    name: 'Severe geomagnetic storm (Kp)',
    kind: 'threshold',
    metric: 'kp.index',
    operator: 'gte',
    threshold: 7,
    severity: 'alert',
    enabled: true,
    cooldownMs: 60_000,
    message: 'Kp index reached severe storm level (>= {{threshold}})',
  },
  {
    id: 'rule-xray-m-class',
    pluginId: 'xray-flux',
    name: 'M-class solar flare',
    kind: 'threshold',
    metric: 'goes.xray_flux',
    operator: 'gte',
    threshold: 1e-5,
    severity: 'warn',
    enabled: true,
    cooldownMs: 60_000,
    message: 'GOES X-ray flux reached M-class (>= {{threshold}} W/m²)',
  },
  {
    id: 'rule-xray-x-class',
    pluginId: 'xray-flux',
    name: 'X-class solar flare',
    kind: 'threshold',
    metric: 'goes.xray_flux',
    operator: 'gte',
    threshold: 1e-4,
    severity: 'alert',
    enabled: true,
    cooldownMs: 60_000,
    message: 'GOES X-ray flux reached X-class (>= {{threshold}} W/m²)',
  },
  {
    id: 'rule-sat-latency',
    pluginId: 'sat-health',
    name: 'Satellite feed latency high',
    kind: 'threshold',
    metric: 'sat.health.maxLatency',
    operator: 'gte',
    threshold: 900,
    severity: 'warn',
    enabled: true,
    cooldownMs: 60_000,
    message: 'Satellite feed latency is high (>= {{threshold}} ms)',
  },
  {
    id: 'rule-sat-thermal',
    pluginId: 'sat-health',
    name: 'Sensor thermal limit',
    kind: 'threshold',
    metric: 'sat.health.maxThermal',
    operator: 'gte',
    threshold: 75,
    severity: 'warn',
    enabled: true,
    cooldownMs: 60_000,
    message: 'Satellite sensor temperature is above limit (>= {{threshold}} °C)',
  },
  {
    id: 'rule-sensor-outage',
    pluginId: 'sat-health',
    name: 'Telemetry source outage',
    kind: 'sensor_outage',
    metric: 'adapter.health',
    operator: 'lte',
    threshold: 0,
    severity: 'alert',
    enabled: true,
    cooldownMs: 60_000,
    message: 'Telemetry source {{source}} is not delivering fresh data; last-known-good values are served',
  },
  {
    id: 'rule-aurora-active',
    pluginId: 'aurora-oval',
    name: 'Aurora oval expanded',
    kind: 'threshold',
    metric: 'aurora.oval.activity',
    operator: 'gte',
    threshold: 0.75,
    severity: 'info',
    enabled: true,
    cooldownMs: 120_000,
    message: 'Aurora oval activity is high (>= {{threshold}})',
  },
  {
    id: 'rule-substorm-onset',
    pluginId: 'substorm-onset-forecast',
    name: 'Substorm onset likely',
    kind: 'inference',
    metric: 'inference.substorm.probability',
    operator: 'gte',
    threshold: 0.65,
    severity: 'warn',
    enabled: true,
    cooldownMs: 90_000,
    horizonMinutes: 30,
    message: 'Substorm onset probability is {{value}} within {{horizon}} minutes',
  },
]

export function seedWorkspace(): Workspace {
  const ts = nowIso()
  return {
    id: 'ws-solar-wind-analysis',
    name: 'Solar Wind Analysis',
    description: 'Default workspace matching the HELIOS frontend tabs and widgets.',
    schemaVersion: 1,
    version: 1,
    activeTabId: 'solar-wind-magnetosphere',
    customizable: true,
    createdAt: ts,
    updatedAt: ts,
    updatedBy: 'system',
    tabs: [
      tab('live-telemetry', 'Live Telemetry', 0, [
        widget('w-live-solar-wind', 'solar-wind', 0, 0, 6, 4),
        widget('w-live-kp', 'kp-index', 6, 0, 6, 4),
        widget('w-live-alerts', 'alert-log', 0, 4, 12, 3),
      ]),
      tab('solar-wind-magnetosphere', 'Solar Wind & Magnetosphere', 1, [
        widget('w-sw-solar-wind', 'solar-wind', 0, 0, 6, 4),
        widget('w-sw-imf', 'imf-bz', 0, 4, 4, 4),
        widget('w-sw-kp', 'kp-index', 4, 4, 4, 4),
        widget('w-sw-substorm', 'substorm-onset-forecast', 8, 4, 4, 4),
        widget('w-sw-aurora', 'aurora-oval', 6, 0, 6, 4),
        widget('w-sw-xray', 'xray-flux', 0, 8, 8, 4),
      ]),
      tab('aurora-ground-stations', 'Aurora & Ground Stations', 2, [
        widget('w-ag-aurora', 'aurora-oval', 0, 0, 8, 6),
        widget('w-ag-kp', 'kp-index', 8, 0, 4, 4),
        widget('w-ag-alerts', 'alert-log', 8, 4, 4, 4),
      ]),
      tab('spacecraft-instruments', 'Spacecraft Instruments', 3, [
        widget('w-si-sats', 'sat-health', 0, 0, 6, 4),
        widget('w-si-xray', 'xray-flux', 6, 0, 6, 4),
        widget('w-si-solar-wind', 'solar-wind', 0, 4, 6, 4),
        widget('w-si-substorm', 'substorm-onset-forecast', 6, 4, 6, 4),
      ]),
      tab('alert-triggers', 'Alert Triggers', 4, [
        widget('w-at-alerts', 'alert-log', 0, 0, 8, 6),
        widget('w-at-substorm', 'substorm-onset-forecast', 8, 0, 4, 4),
        widget('w-at-bz', 'imf-bz', 8, 4, 4, 4),
      ]),
      tab('plugin-manager', 'Plugin Manager', 5, []),
    ],
  }
}

function seedState(): StateShape {
  const pluginConfigs: Record<string, PluginConfigRecord> = {}
  for (const p of CORE_PLUGINS) {
    pluginConfigs[p.id] = {
      pluginId: p.id,
      version: 1,
      config: defaultsFromSchema(p.configSchema),
      updatedAt: nowIso(),
      updatedBy: 'system',
    }
  }
  return {
    schemaVersion: 1,
    activeWorkspaceId: 'ws-solar-wind-analysis',
    workspaces: [seedWorkspace()],
    presets: [],
    pluginConfigs,
    customPlugins: [],
    alerts: [],
    alertRules: SEED_ALERT_RULES.map((r) => ({ ...r })),
    webhooks: [],
    audit: [],
    inferenceHistory: [],
  }
}

export class Store {
  state: StateShape
  private saveTimer: NodeJS.Timeout | null = null

  constructor(private file = appConfig.stateFile) {
    this.state = this.load()
  }

  private load(): StateShape {
    try {
      if (fs.existsSync(this.file)) {
        const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8')) as StateShape
        if (parsed && parsed.schemaVersion === 1 && Array.isArray(parsed.workspaces)) {
          // Backfill newly introduced core plugins / rules on upgrade
          const seed = seedState()
          for (const [id, rec] of Object.entries(seed.pluginConfigs)) {
            if (!parsed.pluginConfigs) parsed.pluginConfigs = {}
            if (!parsed.pluginConfigs[id]) parsed.pluginConfigs[id] = rec
          }
          for (const rule of seed.alertRules) {
            if (!parsed.alertRules?.some((r) => r.id === rule.id)) {
              parsed.alertRules = [...(parsed.alertRules ?? []), rule]
            }
          }
          parsed.customPlugins ??= []
          parsed.alerts ??= []
          parsed.presets ??= []
          parsed.webhooks ??= []
          parsed.audit ??= []
          parsed.inferenceHistory ??= []
          return parsed
        }
      }
    } catch (err) {
      log('error', 'failed to load state, seeding fresh state', { file: this.file, error: String(err) })
    }
    return seedState()
  }

  save(): void {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true })
      const tmp = `${this.file}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2))
      fs.renameSync(tmp, this.file)
    } catch (err) {
      log('error', 'failed to persist state', { file: this.file, error: String(err) })
    }
  }

  scheduleSave(): void {
    if (this.saveTimer) return
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      this.save()
    }, 250)
    this.saveTimer.unref?.()
  }

  flush(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer)
      this.saveTimer = null
    }
    this.save()
  }

  plugins(): PluginManifest[] {
    return [...CORE_PLUGINS, ...this.state.customPlugins]
  }

  plugin(id: string): PluginManifest | undefined {
    return this.plugins().find((p) => p.id === id)
  }

  installPlugin(input: unknown, actor: string): PluginManifest {
    const issues = validateManifest(input)
    if (issues.length > 0) {
      const err = new Error(`invalid manifest: ${issues.join('; ')}`)
      ;(err as Error & { issues?: string[] }).issues = issues
      throw err
    }
    const raw = input as Record<string, unknown>
    if (this.plugin(String(raw.id))) {
      const err = new Error(`plugin ${String(raw.id)} is already installed`)
      ;(err as Error & { code?: string }).code = 'CONFLICT'
      throw err
    }
    const manifest: PluginManifest = {
      id: String(raw.id),
      name: String(raw.name),
      version: String(raw.version),
      description: String(raw.description),
      author: String(raw.author),
      category: typeof raw.category === 'string' ? raw.category : 'custom',
      permissions: raw.permissions as string[],
      slots: raw.slots as string[],
      streams: raw.streams as PluginManifest['streams'],
      configSchema: raw.configSchema as PluginManifest['configSchema'],
      sandbox: raw.sandbox as PluginManifest['sandbox'],
      isCore: false,
      installedAt: nowIso(),
    }
    this.state.customPlugins.push(manifest)
    this.state.pluginConfigs[manifest.id] = {
      pluginId: manifest.id,
      version: 1,
      config: defaultsFromSchema(manifest.configSchema),
      updatedAt: nowIso(),
      updatedBy: actor,
    }
    this.scheduleSave()
    return manifest
  }

  uninstallPlugin(id: string): boolean {
    const idx = this.state.customPlugins.findIndex((p) => p.id === id)
    if (idx < 0) return false
    this.state.customPlugins.splice(idx, 1)
    delete this.state.pluginConfigs[id]
    this.scheduleSave()
    return true
  }

  addAudit(entry: AuditInput): AuditEntry {
    const rec: AuditEntry = { id: newId('aud'), ts: nowIso(), ...entry }
    this.state.audit.push(rec)
    if (this.state.audit.length > 1000) this.state.audit.splice(0, this.state.audit.length - 1000)
    this.scheduleSave()
    return rec
  }

  addAlert(alert: Alert): void {
    this.state.alerts.push(alert)
    if (this.state.alerts.length > 1000) this.state.alerts.splice(0, this.state.alerts.length - 1000)
    this.scheduleSave()
  }

  savePresetRecord(preset: Preset): void {
    const idx = this.state.presets.findIndex((p) => p.id === preset.id)
    if (idx >= 0) this.state.presets[idx] = preset
    else this.state.presets.push(preset)
    this.scheduleSave()
  }

  removePreset(id: string): boolean {
    const idx = this.state.presets.findIndex((p) => p.id === id)
    if (idx < 0) return false
    this.state.presets.splice(idx, 1)
    this.scheduleSave()
    return true
  }
}

export type { Role }

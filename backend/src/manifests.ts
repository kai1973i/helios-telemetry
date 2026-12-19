import type { JsonSchema, PluginManifest } from './types'
import { validateSchema } from './validate'

export const ALLOWED_PERMISSIONS = [
  'telemetry:read:raw',
  'telemetry:read:history',
  'stream:subscribe:raw',
  'stream:subscribe:inference',
  'stream:subscribe:alerts',
  'stream:subscribe:health',
  'alerts:read',
  'alerts:write',
  'ui:panel',
] as const

export const ALLOWED_SLOTS = ['grid', 'sidebar', 'inspector'] as const

export const ALLOWED_STREAMS = ['raw', 'inference', 'alerts', 'health'] as const

const pollingRate: JsonSchema = {
  type: 'string',
  title: 'Polling Rate',
  enum: ['1s', '2s', '5s', '10s'],
  default: '2s',
  description: 'How often the plugin pulls fresh values',
}

const now = '2026-01-01T00:00:00.000Z'

export const CORE_PLUGINS: PluginManifest[] = [
  {
    id: 'solar-wind',
    name: 'Solar Wind Velocity',
    version: '1.2.0',
    description: 'DSCOVR/ACE solar wind speed, density and trend with storm threshold.',
    author: 'HELIOS Core',
    category: 'telemetry',
    permissions: ['telemetry:read:raw', 'telemetry:read:history', 'stream:subscribe:raw', 'ui:panel'],
    slots: ['grid', 'inspector'],
    streams: ['raw', 'health'],
    isCore: true,
    installedAt: now,
    configSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        showGauge: { type: 'boolean', title: 'Speed Gauge', default: true },
        showThreshold: { type: 'boolean', title: 'Threshold Line', default: true },
        unit: { type: 'string', title: 'Unit', enum: ['km/s', 'mph'], default: 'km/s' },
        signalThreshold: {
          type: 'number',
          title: 'Signal Threshold (km/s)',
          minimum: 100,
          maximum: 1200,
          default: 600,
        },
        pollingRate,
      },
    },
  },
  {
    id: 'imf-bz',
    name: 'Interplanetary Magnetic Field (Bz)',
    version: '1.2.0',
    description: 'Bz gauge, Bx/By/Bz components and southward threshold warning.',
    author: 'HELIOS Core',
    category: 'telemetry',
    permissions: ['telemetry:read:raw', 'telemetry:read:history', 'stream:subscribe:raw', 'ui:panel'],
    slots: ['grid', 'inspector'],
    streams: ['raw', 'health'],
    isCore: true,
    installedAt: now,
    configSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        showSparkline: { type: 'boolean', title: 'Bz Sparkline', default: true },
        showComponents: { type: 'boolean', title: 'Bx / By / Bz Values', default: true },
        bzThreshold: {
          type: 'number',
          title: 'Bz Threshold (nT)',
          minimum: -50,
          maximum: 0,
          default: -10,
        },
        pollingRate,
      },
    },
  },
  {
    id: 'kp-index',
    name: 'Kp-Index Tracker',
    version: '1.2.0',
    description: 'Planetary Kp index with 3-hour history bars and trend forecast.',
    author: 'HELIOS Core',
    category: 'indices',
    permissions: ['telemetry:read:raw', 'telemetry:read:history', 'stream:subscribe:raw', 'ui:panel'],
    slots: ['grid', 'inspector'],
    streams: ['raw', 'health'],
    isCore: true,
    installedAt: now,
    configSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        showBars: { type: 'boolean', title: 'History Bars', default: true },
        showForecast: { type: 'boolean', title: 'Trend Forecast', default: true },
        stormThreshold: {
          type: 'number',
          title: 'Storm Threshold (Kp)',
          minimum: 0,
          maximum: 9,
          default: 5,
        },
        pollingRate,
      },
    },
  },
  {
    id: 'aurora-oval',
    name: 'Aurora Oval Projection',
    version: '1.2.0',
    description: 'Polar projection of the aurora oval with ground stations and opacity controls.',
    author: 'HELIOS Core',
    category: 'map',
    permissions: ['telemetry:read:raw', 'telemetry:read:history', 'stream:subscribe:raw', 'ui:panel'],
    slots: ['grid', 'inspector'],
    streams: ['raw', 'health'],
    isCore: true,
    installedAt: now,
    configSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        showGrid: { type: 'boolean', title: 'Lat / Lon Grid', default: true },
        showCities: { type: 'boolean', title: 'Ground Stations', default: true },
        opacity: { type: 'number', title: 'Oval Opacity', minimum: 0.1, maximum: 1, default: 0.85 },
        auroraThreshold: {
          type: 'number',
          title: 'Aurora Threshold (Kp)',
          minimum: 0,
          maximum: 9,
          default: 5,
        },
        pollingRate,
      },
    },
  },
  {
    id: 'xray-flux',
    name: 'Solar Flare Flux (GOES-Xray)',
    version: '1.2.0',
    description: 'GOES-16 X-ray flux on a log scale with flare peak markers.',
    author: 'HELIOS Core',
    category: 'telemetry',
    permissions: ['telemetry:read:raw', 'telemetry:read:history', 'stream:subscribe:raw', 'ui:panel'],
    slots: ['grid', 'inspector'],
    streams: ['raw', 'health'],
    isCore: true,
    installedAt: now,
    configSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        showPeak: { type: 'boolean', title: 'Peak Marker', default: true },
        showThreshold: { type: 'boolean', title: 'Flare Threshold Line', default: true },
        flareThreshold: {
          type: 'number',
          title: 'Flare Threshold (log10 W/m²)',
          minimum: -8,
          maximum: -2,
          default: -4.5,
        },
        timeWindow: { type: 'string', title: 'Time Window', enum: ['6h', '12h', '24h'], default: '24h' },
        pollingRate,
      },
    },
  },
  {
    id: 'sat-health',
    name: 'Satellite Sensor Health',
    version: '1.2.0',
    description: 'Feed latency and thermal state of DSCOVR, SOHO, ACE and GOES-16.',
    author: 'HELIOS Core',
    category: 'health',
    permissions: ['telemetry:read:raw', 'stream:subscribe:raw', 'stream:subscribe:health', 'ui:panel'],
    slots: ['grid', 'inspector'],
    streams: ['raw', 'health'],
    isCore: true,
    installedAt: now,
    configSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        showLatency: { type: 'boolean', title: 'Latency', default: true },
        showThermal: { type: 'boolean', title: 'Thermal', default: true },
        latencyWarn: { type: 'number', title: 'Latency Warning (ms)', minimum: 100, maximum: 2000, default: 250 },
        pollingRate,
      },
    },
  },
  {
    id: 'alert-log',
    name: 'Live Telemetry Alert Log',
    version: '1.2.0',
    description: 'Server-side alert feed with severity filter, edit and resolve actions.',
    author: 'HELIOS Core',
    category: 'alerts',
    permissions: ['alerts:read', 'alerts:write', 'stream:subscribe:alerts', 'ui:panel'],
    slots: ['grid', 'inspector'],
    streams: ['alerts'],
    isCore: true,
    installedAt: now,
    configSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        severityFilter: { type: 'string', title: 'Severity Filter', enum: ['all', 'alert', 'warn', 'info'], default: 'all' },
        maxEntries: { type: 'number', title: 'Max Entries', minimum: 1, maximum: 100, default: 4 },
        pollingRate,
      },
    },
  },
  {
    id: 'substorm-onset-forecast',
    name: 'Substorm Onset Forecast',
    version: '0.3.0',
    description: 'Model output for substorm onset probability (15–60 minute horizons).',
    author: 'HELIOS ML',
    category: 'inference',
    permissions: ['telemetry:read:history', 'stream:subscribe:inference', 'ui:panel'],
    slots: ['grid', 'inspector'],
    streams: ['inference', 'alerts'],
    isCore: true,
    installedAt: now,
    configSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        horizonMinutes: { type: 'number', title: 'Horizon (minutes)', enum: [15, 30, 45, 60], default: 30 },
        probabilityThreshold: {
          type: 'number',
          title: 'Onset Probability Threshold',
          minimum: 0,
          maximum: 1,
          default: 0.65,
        },
        showUncertainty: { type: 'boolean', title: 'Show Uncertainty Band', default: true },
        pollingRate,
      },
    },
  },
  {
    id: 'custom-js-plugin',
    name: 'Custom JS Plugin',
    version: '0.1.0',
    description: 'User-supplied JavaScript panel. Runs sandboxed; only metadata is stored on the server.',
    author: 'Workspace User',
    category: 'custom',
    permissions: ['telemetry:read:raw', 'stream:subscribe:raw', 'ui:panel'],
    slots: ['grid'],
    streams: ['raw'],
    isCore: true,
    installedAt: now,
    sandbox: {
      runtime: 'isolated-js',
      memoryLimitMb: 64,
      timeoutMs: 250,
      network: false,
      allowedChannels: ['solar_wind.speed', 'imf.bz', 'kp.index', 'goes.xray_flux'],
    },
    configSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        entry: {
          type: 'string',
          title: 'Entry Module',
          minLength: 1,
          maxLength: 200,
          pattern: '^[a-zA-Z0-9_./-]+$',
          default: 'custom-plugin.js',
        },
        sandboxed: { type: 'boolean', title: 'Enforce Sandbox', default: true },
        pollingRate,
      },
    },
  },
]

export function findPlugin(id: string, custom: PluginManifest[] = []): PluginManifest | undefined {
  return CORE_PLUGINS.find((p) => p.id === id) ?? custom.find((p) => p.id === id)
}

const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/
const PLUGIN_ID = /^[a-z0-9][a-z0-9-]{1,47}$/

export function validateManifest(input: unknown): string[] {
  const issues: string[] = []
  if (!input || typeof input !== 'object') return ['manifest must be an object']
  const m = input as Record<string, unknown>

  if (typeof m.id !== 'string' || !PLUGIN_ID.test(m.id)) issues.push('id must match ^[a-z0-9][a-z0-9-]{1,47}$')
  if (typeof m.name !== 'string' || m.name.trim().length < 2) issues.push('name is required')
  if (typeof m.version !== 'string' || !SEMVER.test(m.version)) issues.push('version must be semver (x.y.z)')
  if (typeof m.description !== 'string') issues.push('description is required')
  if (typeof m.author !== 'string' || m.author.trim().length < 1) issues.push('author is required')
  if (m.id === 'custom-js-plugin') issues.push('id custom-js-plugin is reserved')

  if (!Array.isArray(m.permissions) || m.permissions.length === 0) {
    issues.push('permissions must be a non-empty array')
  } else {
    for (const p of m.permissions) {
      if (typeof p !== 'string' || !(ALLOWED_PERMISSIONS as readonly string[]).includes(p)) {
        issues.push(`permission "${String(p)}" is not allowed`)
      }
    }
  }

  if (!Array.isArray(m.slots) || m.slots.length === 0) {
    issues.push('slots must be a non-empty array')
  } else {
    for (const s of m.slots) {
      if (typeof s !== 'string' || !(ALLOWED_SLOTS as readonly string[]).includes(s)) {
        issues.push(`slot "${String(s)}" is not allowed`)
      }
    }
  }

  if (!Array.isArray(m.streams) || m.streams.length === 0) {
    issues.push('streams must be a non-empty array')
  } else {
    for (const s of m.streams) {
      if (typeof s !== 'string' || !(ALLOWED_STREAMS as readonly string[]).includes(s)) {
        issues.push(`stream "${String(s)}" is not allowed`)
      }
    }
  }

  if (!m.configSchema || typeof m.configSchema !== 'object') {
    issues.push('configSchema is required')
  } else {
    const cs = m.configSchema as JsonSchema
    if (cs.type !== 'object') issues.push('configSchema.type must be "object"')
    if (cs.additionalProperties !== false) issues.push('configSchema.additionalProperties must be false')
    if (!cs.properties || typeof cs.properties !== 'object') issues.push('configSchema.properties is required')
  }

  const hasTelemetryRead = Array.isArray(m.permissions) && m.permissions.some((p) => String(p).startsWith('stream:subscribe'))
  if (m.sandbox !== undefined) {
    const sb = m.sandbox as Record<string, unknown>
    if (!sb || typeof sb !== 'object') {
      issues.push('sandbox must be an object')
    } else {
      if (sb.runtime !== 'isolated-js') issues.push('sandbox.runtime must be "isolated-js"')
      if (typeof sb.memoryLimitMb !== 'number' || sb.memoryLimitMb < 8 || sb.memoryLimitMb > 512) {
        issues.push('sandbox.memoryLimitMb must be 8..512')
      }
      if (typeof sb.timeoutMs !== 'number' || sb.timeoutMs < 10 || sb.timeoutMs > 5000) {
        issues.push('sandbox.timeoutMs must be 10..5000')
      }
      if (typeof sb.network !== 'boolean') issues.push('sandbox.network must be boolean')
      if (sb.network === true) issues.push('sandbox.network=true is not permitted for custom plugins')
      if (!Array.isArray(sb.allowedChannels) || sb.allowedChannels.length === 0) {
        issues.push('sandbox.allowedChannels must be a non-empty array')
      }
    }
  } else if (hasTelemetryRead) {
    issues.push('sandbox metadata is required for plugins that subscribe to telemetry streams')
  }

  return issues
}

export function validateConfigFor(manifest: PluginManifest, config: unknown) {
  return validateSchema(manifest.configSchema, config)
}

import { toWidgetConfig } from '../api/client'
import type {
  BackendTab,
  BackendWidget,
  BackendWorkspace,
  JsonSchemaProperty,
  PluginConfigView,
  PluginManifest,
  PresetLayout,
} from '../api/client'
import type { IconName } from '../components/Icon'
import { fluxClass } from '../lib/format'
import type {
  PluginMeta,
  PluginType,
  PresetState,
  SchemaField,
  TabDef,
  WidgetConfig,
  WidgetInstance,
} from '../types'
import { PLUGINS } from './plugins'

const SEGMENTED_KEYS = new Set(['unit', 'timeWindow', 'severityFilter'])
const SLIDER_UNITS: Record<string, string> = {
  signalThreshold: 'km/s',
  bzThreshold: 'nT',
  latencyWarn: 'ms',
}

const TAB_ICONS: Record<string, IconName> = {
  'live-telemetry': 'activity',
  'solar-wind-magnetosphere': 'sun',
  'aurora-ground-stations': 'globe',
  'spacecraft-instruments': 'satellite',
  'alert-triggers': 'bell',
  'plugin-manager': 'grid',
}

/** Convert a backend JSON Schema (configSchema) into Inspector fields. */
export function schemaToFields(properties: Record<string, JsonSchemaProperty>): SchemaField[] {
  const fields: SchemaField[] = []
  const localFields = Object.values(PLUGINS).flatMap((plugin) => plugin.schema)

  for (const [key, prop] of Object.entries(properties)) {
    const label = prop.title ?? key
    const help = prop.description

    if (prop.type === 'boolean') {
      fields.push({ kind: 'toggle', key, label, help })
      continue
    }

    if (Array.isArray(prop.enum) && prop.enum.length > 0) {
      const options = prop.enum.map((value) => ({ label: String(value), value: String(value) }))
      if (SEGMENTED_KEYS.has(key) || options.length === 2) {
        fields.push({ kind: 'segmented', key, label, options, help })
      } else {
        fields.push({ kind: 'select', key, label, options, help })
      }
      continue
    }

    if (
      prop.type === 'number' &&
      typeof prop.minimum === 'number' &&
      typeof prop.maximum === 'number'
    ) {
      const span = prop.maximum - prop.minimum
      const step =
        span <= 2 ? 0.05 : span <= 20 ? 0.1 : span <= 50 ? 0.5 : key === 'signalThreshold' ? 5 : key === 'latencyWarn' ? 10 : 1
      fields.push({
        kind: 'slider',
        key,
        label,
        min: prop.minimum,
        max: prop.maximum,
        step,
        help,
        unit: SLIDER_UNITS[key],
        format: key === 'flareThreshold' ? fluxClass : undefined,
      })
      continue
    }

    const local = localFields.find((field) => field.key === key)
    if (local) fields.push(local)
  }

  return fields
}

/**
 * Merge API plugin manifests and persisted plugin configs into the local
 * presentation metadata (icons, grid spans, labels).
 */
export function buildCatalog(
  manifests: PluginManifest[],
  configs: Record<string, PluginConfigView>,
): Record<PluginType, PluginMeta> {
  const next = { ...PLUGINS } as Record<PluginType, PluginMeta>

  for (const manifest of manifests) {
    if (!(manifest.id in next)) continue
    const type = manifest.id as PluginType
    const local = PLUGINS[type]
    const properties = manifest.configSchema?.properties
    const fields = properties ? schemaToFields(properties) : []
    const persisted = toWidgetConfig(configs[manifest.id]?.config)

    next[type] = {
      ...local,
      name: manifest.name || local.name,
      version: manifest.version
        ? manifest.version.startsWith('v')
          ? manifest.version
          : `v${manifest.version}`
        : local.version,
      defaultConfig: { ...local.defaultConfig, ...persisted },
      schema: fields.length > 0 ? fields : local.schema,
    }
  }

  return next
}

/** Pack the frontend widgets into backend grid coordinates (shelf layout). */
export function tabsToBackend(
  tabs: TabDef[],
  catalog: Record<PluginType, PluginMeta>,
): BackendTab[] {
  return tabs.map((tab, tabIndex) => {
    const widgets: BackendWidget[] = []
    let x = 0
    let y = 0
    let rowHeight = 0

    for (const widget of tab.widgets) {
      const meta = catalog[widget.type]
      const span = meta?.span ?? ''
      const spanMatch = /col-span-(\d+)/.exec(span)
      const width = Math.min(12, Math.max(1, spanMatch ? Number(spanMatch[1]) : 12))
      const height = /row-span-2/.test(span) ? 6 : 4

      if (x + width > 12 && x > 0) {
        x = 0
        y += rowHeight
        rowHeight = 0
      }
      widgets.push({
        instanceId: widget.id,
        pluginId: widget.type,
        x,
        y,
        w: width,
        h: height,
        config: { ...widget.config },
      })
      x += width
      rowHeight = Math.max(rowHeight, height)
    }

    return {
      id: tab.id,
      label: tab.label,
      order: tabIndex,
      grid: { cols: 12, rowHeight: 72, widgets },
    }
  })
}

export function layoutToPreset(
  state: PresetState,
  catalog: Record<PluginType, PluginMeta>,
): PresetLayout {
  return {
    activeTabId: state.activeTabId,
    customizable: state.customizable,
    tabs: tabsToBackend(state.tabs, catalog),
  }
}

/** Convert a backend workspace/preset layout into frontend state. */
export function workspaceToState(
  ws: Pick<BackendWorkspace, 'activeTabId' | 'customizable' | 'tabs'>,
  catalog: Record<PluginType, PluginMeta>,
): PresetState | null {
  if (!Array.isArray(ws.tabs) || ws.tabs.length === 0) return null

  const sorted = [...ws.tabs].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  const tabs: TabDef[] = []

  for (const tab of sorted) {
    const widgets: WidgetInstance[] = []
    const ordered = [...(tab.grid?.widgets ?? [])].sort((a, b) => a.y - b.y || a.x - b.x)

    for (const item of ordered) {
      if (!(item.pluginId in catalog)) continue
      const type = item.pluginId as PluginType
      widgets.push({
        id: item.instanceId,
        type,
        config: { ...catalog[type].defaultConfig, ...toWidgetConfig(item.config) },
      })
    }

    tabs.push({
      id: tab.id,
      label: tab.label,
      icon: TAB_ICONS[tab.id] ?? 'grid',
      widgets,
    })
  }

  if (tabs.length === 0) return null
  const activeTabId = tabs.some((tab) => tab.id === ws.activeTabId) ? ws.activeTabId : tabs[0].id
  return { tabs, activeTabId, customizable: ws.customizable !== false }
}

export function pluginConfigsFromCatalog(
  catalog: Record<PluginType, PluginMeta>,
): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {}
  for (const [type, meta] of Object.entries(catalog)) {
    out[type] = { ...(meta.defaultConfig as Record<string, unknown>) }
  }
  return out
}

export function mergeWidgetConfig(base: WidgetConfig, patch: WidgetConfig): WidgetConfig {
  return { ...base, ...patch }
}

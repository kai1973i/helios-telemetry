import type { IconName } from '../components/Icon'
import { fluxClass } from '../lib/format'
import type { PluginMeta, PluginType, SchemaField, TabDef, WidgetConfig, WidgetInstance } from '../types'

const pollingField: SchemaField = {
  kind: 'select',
  key: 'pollingRate',
  label: 'Polling Rate',
  options: [
    { label: '1s', value: '1s' },
    { label: '2s', value: '2s' },
    { label: '5s', value: '5s' },
    { label: '10s', value: '10s' },
  ],
}

export const PLUGINS: Record<PluginType, PluginMeta> = {
  'solar-wind': {
    type: 'solar-wind',
    name: 'Solar Wind Velocity',
    subtitle: 'Real-time solar wind speed',
    version: 'v1.2.0',
    icon: 'wind',
    iconWrap: 'border-cyan-500/30 bg-cyan-500/10',
    iconColor: 'text-cyan-300',
    span: '@3xl:col-span-7',
    defaultConfig: {
      showGauge: true,
      showThreshold: true,
      unit: 'km/s',
      signalThreshold: 600,
      pollingRate: '2s',
    },
    schema: [
      { kind: 'toggle', key: 'showGauge', label: 'Speed Gauge', help: 'Show the semicircular speed meter' },
      { kind: 'toggle', key: 'showThreshold', label: 'Threshold Line', help: 'Mark the storm threshold on the chart' },
      {
        kind: 'segmented',
        key: 'unit',
        label: 'Unit',
        options: [
          { label: 'km/s', value: 'km/s' },
          { label: 'mph', value: 'mph' },
        ],
      },
      {
        kind: 'slider',
        key: 'signalThreshold',
        label: 'Signal Threshold',
        min: 400,
        max: 900,
        step: 5,
        unit: 'km/s',
        help: 'Alert when the wind speed reaches this value',
      },
      pollingField,
    ],
  },
  'imf-bz': {
    type: 'imf-bz',
    name: 'Interplanetary Magnetic Field (Bz)',
    subtitle: 'Magnetic field gauge and components',
    version: 'v1.2.0',
    icon: 'compass',
    iconWrap: 'border-amber-500/30 bg-amber-500/10',
    iconColor: 'text-amber-300',
    span: '@3xl:col-span-5',
    defaultConfig: {
      showSparkline: true,
      showComponents: true,
      bzThreshold: -10,
      pollingRate: '2s',
    },
    schema: [
      { kind: 'toggle', key: 'showSparkline', label: 'Bz Sparkline', help: 'Show the small history line' },
      { kind: 'toggle', key: 'showComponents', label: 'Bx / By / Bz Values', help: 'Show the field components' },
      {
        kind: 'slider',
        key: 'bzThreshold',
        label: 'Bz Threshold',
        min: -20,
        max: 0,
        step: 0.5,
        unit: 'nT',
        help: 'Warn when southward Bz reaches this value',
      },
      pollingField,
    ],
  },
  'kp-index': {
    type: 'kp-index',
    name: 'Kp-Index Tracker',
    subtitle: 'Geomagnetic activity history and forecast',
    version: 'v1.2.0',
    icon: 'bars',
    iconWrap: 'border-orange-500/30 bg-orange-500/10',
    iconColor: 'text-orange-300',
    span: '@3xl:col-span-4',
    defaultConfig: {
      showBars: true,
      showForecast: true,
      stormThreshold: 5,
      pollingRate: '2s',
    },
    schema: [
      { kind: 'toggle', key: 'showBars', label: 'History Bars', help: 'Show the 24-hour Kp bars' },
      { kind: 'toggle', key: 'showForecast', label: 'Trend Forecast', help: 'Show the 3-hour trend text' },
      {
        kind: 'slider',
        key: 'stormThreshold',
        label: 'Storm Threshold (Kp)',
        min: 4,
        max: 9,
        step: 0.1,
        help: 'Highlight bars at or above this level',
      },
      pollingField,
    ],
  },
  'aurora-oval': {
    type: 'aurora-oval',
    name: 'Aurora Oval Projection',
    subtitle: 'Live polar map of the auroral oval',
    version: 'v1.2.0',
    icon: 'globe',
    iconWrap: 'border-emerald-500/30 bg-emerald-500/10',
    iconColor: 'text-emerald-300',
    span: '@3xl:col-span-5 @3xl:row-span-2',
    defaultConfig: {
      showGrid: true,
      showCities: true,
      opacity: 0.85,
      auroraThreshold: 5,
      pollingRate: '2s',
    },
    schema: [
      { kind: 'toggle', key: 'showGrid', label: 'Lat / Lon Grid', help: 'Show latitude and longitude lines' },
      { kind: 'toggle', key: 'showCities', label: 'Ground Stations', help: 'Show station markers on the globe' },
      {
        kind: 'slider',
        key: 'opacity',
        label: 'Oval Opacity',
        min: 0.2,
        max: 1,
        step: 0.05,
        help: 'Glow strength of the aurora oval',
      },
      {
        kind: 'slider',
        key: 'auroraThreshold',
        label: 'Aurora Threshold (Kp)',
        min: 0,
        max: 9,
        step: 0.1,
        help: 'The oval dims when Kp is below this value',
      },
      pollingField,
    ],
  },
  'xray-flux': {
    type: 'xray-flux',
    name: 'Solar Flare Flux (GOES-Xray)',
    subtitle: 'X-ray flux with flare classes and peak',
    version: 'v1.2.0',
    icon: 'flare',
    iconWrap: 'border-yellow-500/30 bg-yellow-500/10',
    iconColor: 'text-yellow-300',
    span: '@3xl:col-span-6',
    defaultConfig: {
      showPeak: true,
      showThreshold: true,
      flareThreshold: -4.5,
      timeWindow: '24h',
      pollingRate: '2s',
    },
    schema: [
      { kind: 'toggle', key: 'showPeak', label: 'Peak Marker', help: 'Mark the strongest flare in the window' },
      { kind: 'toggle', key: 'showThreshold', label: 'Flare Threshold Line', help: 'Show a horizontal threshold line' },
      {
        kind: 'slider',
        key: 'flareThreshold',
        label: 'Flare Threshold',
        min: -6,
        max: -3.5,
        step: 0.1,
        format: (v) => fluxClass(v),
        help: 'Class level that triggers a flare alert',
      },
      {
        kind: 'segmented',
        key: 'timeWindow',
        label: 'Time Window',
        options: [
          { label: '6h', value: '6h' },
          { label: '12h', value: '12h' },
          { label: '24h', value: '24h' },
        ],
      },
      pollingField,
    ],
  },
  'sat-health': {
    type: 'sat-health',
    name: 'Satellite Sensor Health',
    subtitle: 'Latency and thermal status of observatories',
    version: 'v1.2.0',
    icon: 'satellite',
    iconWrap: 'border-sky-500/30 bg-sky-500/10',
    iconColor: 'text-sky-300',
    span: '@3xl:col-span-3',
    defaultConfig: {
      showLatency: true,
      showThermal: true,
      latencyWarn: 250,
      pollingRate: '2s',
    },
    schema: [
      { kind: 'toggle', key: 'showLatency', label: 'Latency', help: 'Show feed latency per satellite' },
      { kind: 'toggle', key: 'showThermal', label: 'Thermal', help: 'Show sensor temperature per satellite' },
      {
        kind: 'slider',
        key: 'latencyWarn',
        label: 'Latency Warning',
        min: 50,
        max: 500,
        step: 10,
        unit: 'ms',
        help: 'Mark a feed as degraded above this latency',
      },
      pollingField,
    ],
  },
  'alert-log': {
    type: 'alert-log',
    name: 'Live Telemetry Alert Log',
    subtitle: 'Recent alerts from all plugins',
    version: 'v1.2.0',
    icon: 'bell',
    iconWrap: 'border-rose-500/30 bg-rose-500/10',
    iconColor: 'text-rose-300',
    span: '@3xl:col-span-3',
    defaultConfig: {
      severityFilter: 'all',
      maxEntries: 4,
      pollingRate: '2s',
    },
    schema: [
      {
        kind: 'segmented',
        key: 'severityFilter',
        label: 'Severity Filter',
        options: [
          { label: 'All', value: 'all' },
          { label: 'Alert', value: 'alert' },
          { label: 'Warn', value: 'warn' },
        ],
      },
      {
        kind: 'slider',
        key: 'maxEntries',
        label: 'Max Entries',
        min: 1,
        max: 8,
        step: 1,
        help: 'How many alerts the widget shows',
      },
      pollingField,
    ],
  },
}

export const PLUGIN_ORDER: PluginType[] = [
  'solar-wind',
  'imf-bz',
  'kp-index',
  'aurora-oval',
  'xray-flux',
  'sat-health',
  'alert-log',
]

let widgetSeq = 0

export function makeWidget(type: PluginType, defaults?: WidgetConfig): WidgetInstance {
  widgetSeq += 1
  return {
    id: `${type}-${Date.now().toString(36)}-${widgetSeq}`,
    type,
    config: { ...(defaults ?? PLUGINS[type].defaultConfig) },
  }
}

interface InitialTab {
  id: string
  label: string
  icon: IconName
  types: PluginType[]
}

const INITIAL_TABS: InitialTab[] = [
  {
    id: 'live',
    label: 'Live Telemetry',
    icon: 'activity',
    types: ['solar-wind', 'imf-bz', 'kp-index', 'xray-flux'],
  },
  {
    id: 'solar-wind',
    label: 'Solar Wind & Magnetosphere',
    icon: 'sun',
    types: ['solar-wind', 'aurora-oval', 'imf-bz', 'kp-index', 'xray-flux', 'sat-health', 'alert-log'],
  },
  {
    id: 'aurora',
    label: 'Aurora & Ground Stations',
    icon: 'globe',
    types: ['aurora-oval', 'kp-index', 'xray-flux', 'alert-log'],
  },
  {
    id: 'spacecraft',
    label: 'Spacecraft Instruments',
    icon: 'satellite',
    types: ['sat-health', 'solar-wind', 'imf-bz', 'xray-flux'],
  },
  {
    id: 'alerts',
    label: 'Alert Triggers',
    icon: 'bell',
    types: ['alert-log', 'kp-index', 'xray-flux', 'imf-bz'],
  },
  {
    id: 'manager',
    label: 'Plugin Manager',
    icon: 'grid',
    types: ['sat-health', 'alert-log', 'imf-bz'],
  },
]

export function createDefaultTabs(): TabDef[] {
  return INITIAL_TABS.map((tab) => ({
    id: tab.id,
    label: tab.label,
    icon: tab.icon,
    widgets: tab.types.map((type) => makeWidget(type)),
  }))
}

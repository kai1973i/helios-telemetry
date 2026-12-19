import type { IconName } from './components/Icon'

export type PluginType =
  | 'solar-wind'
  | 'imf-bz'
  | 'kp-index'
  | 'aurora-oval'
  | 'xray-flux'
  | 'sat-health'
  | 'alert-log'

export type ConfigValue = string | number | boolean
export type WidgetConfig = Record<string, ConfigValue>

export interface WidgetInstance {
  id: string
  type: PluginType
  config: WidgetConfig
}

export interface TabDef {
  id: string
  label: string
  icon: IconName
  widgets: WidgetInstance[]
}

export type SchemaField =
  | { kind: 'toggle'; key: string; label: string; help?: string }
  | {
      kind: 'segmented'
      key: string
      label: string
      options: { label: string; value: string }[]
      help?: string
    }
  | {
      kind: 'select'
      key: string
      label: string
      options: { label: string; value: string }[]
      help?: string
    }
  | {
      kind: 'slider'
      key: string
      label: string
      min: number
      max: number
      step: number
      unit?: string
      help?: string
      format?: (value: number) => string
    }

export interface PluginMeta {
  type: PluginType
  name: string
  subtitle: string
  version: string
  icon: IconName
  iconWrap: string
  iconColor: string
  span: string
  defaultConfig: WidgetConfig
  schema: SchemaField[]
}

export interface SatelliteReading {
  id: string
  name: string
  latency: number
  thermal: number
}

export type AlertSeverity = 'alert' | 'warn' | 'info'

export interface AlertEntry {
  id: string
  time: string
  source: string
  severity: AlertSeverity
}

export interface Telemetry {
  windSpeed: number
  windHistory: number[]
  bz: number
  bx: number
  by: number
  bzHistory: number[]
  kp: number
  kpHistory: number[]
  xray: number[]
  sats: SatelliteReading[]
  alerts: AlertEntry[]
  updatedAt: number
  tick: number
}

export type ConnectionStatus = 'live' | 'connecting' | 'offline'

export interface WidgetProps {
  data: Telemetry
  config: WidgetConfig
  updateAlert?: (id: string, source: string) => void
  deleteAlert?: (id: string) => void
}

export interface PresetState {
  tabs: TabDef[]
  activeTabId: string
  customizable: boolean
}

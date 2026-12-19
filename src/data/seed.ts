import { clamp } from '../lib/format'
import type { AlertEntry, SatelliteReading, Telemetry } from '../types'

export function seedWindHistory(): number[] {
  const history: number[] = []
  for (let i = 0; i < 48; i += 1) {
    const value =
      600 + 52 * Math.sin(i / 4.2) + 32 * Math.sin(i / 1.7 + 0.8) + 26 * Math.cos(i / 2.9)
    history.push(Math.round(clamp(value, 480, 760)))
  }
  history[history.length - 1] = 612
  return history
}

export function seedBzHistory(): number[] {
  const history: number[] = []
  for (let i = 0; i < 36; i += 1) {
    const value = -7 + 4.5 * Math.sin(i / 3.4) + 2.2 * Math.sin(i / 1.3 + 1.1)
    history.push(Number(value.toFixed(1)))
  }
  history[history.length - 1] = -8.4
  return history
}

export function seedKpHistory(): number[] {
  return [2.3, 3.1, 2.8, 3.7, 4.1, 3.6, 2.9, 3.4, 4.3, 4.8, 4.6, 5.2]
}

export function seedXray(): number[] {
  const series: number[] = []
  for (let i = 0; i < 48; i += 1) {
    const x = i / 47
    const wave =
      -6.75 + 0.22 * Math.sin(x * Math.PI * 2.2 + 0.4) + 0.14 * Math.sin(x * Math.PI * 5.1)
    const bump =
      1.55 * Math.exp(-Math.pow((x - 0.72) / 0.05, 2)) +
      0.3 * Math.exp(-Math.pow((x - 0.74) / 0.1, 2))
    series.push(wave + bump)
  }
  return series
}

export function seedSatellites(): SatelliteReading[] {
  return [
    { id: 'DSCOVR', name: 'DSCOVR', latency: 82, thermal: 31 },
    { id: 'SOHO', name: 'SOHO', latency: 214, thermal: 38 },
    { id: 'ACE', name: 'ACE', latency: 138, thermal: 29 },
    { id: 'GOES-16', name: 'GOES-16', latency: 64, thermal: 27 },
  ]
}

export function seedAlerts(): AlertEntry[] {
  return [
    { id: 'a1', time: '12:23:44', source: 'Solar Wind Velocity', severity: 'alert' },
    { id: 'a2', time: '12:22:45', source: 'Solar Wind Prediction', severity: 'warn' },
    { id: 'a3', time: '11:25:44', source: 'Geomagnetic Indices', severity: 'warn' },
    { id: 'a4', time: '12:22:35', source: 'Live Telemetry Alert Log', severity: 'warn' },
  ]
}

export function createInitialTelemetry(): Telemetry {
  return {
    windSpeed: 612,
    windHistory: seedWindHistory(),
    bz: -8.4,
    bx: -2.1,
    by: -1.4,
    bzHistory: seedBzHistory(),
    kp: 5.2,
    kpHistory: seedKpHistory(),
    xray: seedXray(),
    sats: seedSatellites(),
    alerts: seedAlerts(),
    updatedAt: Date.now(),
    tick: 0,
  }
}

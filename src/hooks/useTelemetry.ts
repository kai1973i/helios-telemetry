import { useCallback, useEffect, useRef, useState } from 'react'
import { clamp, nowTime } from '../lib/format'
import type { AlertEntry, SatelliteReading, Telemetry } from '../types'

const ALERT_SOURCES: { source: string; severity: AlertEntry['severity'] }[] = [
  { source: 'Solar Wind Velocity', severity: 'alert' },
  { source: 'Solar Wind Prediction', severity: 'warn' },
  { source: 'Geomagnetic Indices', severity: 'warn' },
  { source: 'Aurora Oval Projection', severity: 'info' },
  { source: 'Solar Flare Flux', severity: 'alert' },
  { source: 'Satellite Sensor Health', severity: 'warn' },
]

function seedWindHistory(): number[] {
  const history: number[] = []
  for (let i = 0; i < 48; i += 1) {
    const value =
      600 + 52 * Math.sin(i / 4.2) + 32 * Math.sin(i / 1.7 + 0.8) + 26 * Math.cos(i / 2.9)
    history.push(Math.round(clamp(value, 480, 760)))
  }
  history[history.length - 1] = 612
  return history
}

function seedBzHistory(): number[] {
  const history: number[] = []
  for (let i = 0; i < 36; i += 1) {
    const value = -7 + 4.5 * Math.sin(i / 3.4) + 2.2 * Math.sin(i / 1.3 + 1.1)
    history.push(Number(value.toFixed(1)))
  }
  history[history.length - 1] = -8.4
  return history
}

function seedKpHistory(): number[] {
  return [2.3, 3.1, 2.8, 3.7, 4.1, 3.6, 2.9, 3.4, 4.3, 4.8, 4.6, 5.2]
}

function seedXray(): number[] {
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

function seedSatellites(): SatelliteReading[] {
  return [
    { id: 'dscovr', name: 'DSCOVR', latency: 82, thermal: 31 },
    { id: 'soho', name: 'SOHO', latency: 214, thermal: 38 },
    { id: 'ace', name: 'ACE', latency: 138, thermal: 29 },
    { id: 'goes16', name: 'GOES-16', latency: 64, thermal: 27 },
  ]
}

function seedAlerts(): AlertEntry[] {
  return [
    { id: 'a1', time: '12:23:44', source: 'Solar Wind Velocity', severity: 'alert' },
    { id: 'a2', time: '12:22:45', source: 'Solar Wind Prediction', severity: 'warn' },
    { id: 'a3', time: '11:25:44', source: 'Geomagnetic Indices', severity: 'warn' },
    { id: 'a4', time: '12:22:35', source: 'Live Telemetry Alert Log', severity: 'warn' },
  ]
}

function createInitialTelemetry(): Telemetry {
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

function jitterAround(value: number, target: number, pull: number, noise: number): number {
  return value + (target - value) * pull + (Math.random() - 0.5) * noise
}

export function useTelemetry(intervalMs = 2000) {
  const [data, setData] = useState<Telemetry>(createInitialTelemetry)
  const alertSeq = useRef(100)

  useEffect(() => {
    const timer = window.setInterval(() => {
      setData((prev) => {
        const tick = prev.tick + 1
        const windSpeed = Math.round(
          clamp(jitterAround(prev.windSpeed, 612, 0.07, 26), 480, 760),
        )
        const windHistory = [...prev.windHistory.slice(1), windSpeed]

        const bz = Number(clamp(jitterAround(prev.bz, -8.4, 0.07, 1.3), -18, 4).toFixed(1))
        const bx = Number(clamp(jitterAround(prev.bx, -2.0, 0.06, 0.6), -9, 6).toFixed(1))
        const by = Number(clamp(jitterAround(prev.by, -1.5, 0.06, 0.6), -9, 6).toFixed(1))
        const bzHistory = [...prev.bzHistory.slice(1), bz]

        const kp = Number(clamp(jitterAround(prev.kp, 5.2, 0.08, 0.12), 3.6, 7.4).toFixed(1))
        const kpHistory = [...prev.kpHistory]
        kpHistory[kpHistory.length - 1] = kp
        if (tick % 3 === 0) {
          kpHistory.shift()
          kpHistory.push(kp)
        }

        const xray = prev.xray.map((value, i) => {
          const isPeak = i > 30 && i < 40
          const noise = (Math.random() - 0.5) * (isPeak ? 0.035 : 0.06)
          return clamp(value + noise, -7.9, -3.4)
        })

        const sats = prev.sats.map((sat) => ({
          ...sat,
          latency: Math.round(clamp(sat.latency * (1 + (Math.random() - 0.5) * 0.05), 30, 600)),
          thermal: Number(clamp(sat.thermal + (Math.random() - 0.5) * 0.4, 18, 58).toFixed(1)),
        }))

        let alerts = prev.alerts
        if (tick % 7 === 0) {
          alertSeq.current += 1
          const pick = ALERT_SOURCES[Math.floor(Math.random() * ALERT_SOURCES.length)]
          const next: AlertEntry = {
            id: `a-${alertSeq.current}`,
            time: nowTime(),
            source: pick.source,
            severity: pick.severity,
          }
          alerts = [next, ...prev.alerts].slice(0, 8)
        }

        return {
          windSpeed,
          windHistory,
          bz,
          bx,
          by,
          bzHistory,
          kp,
          kpHistory,
          xray,
          sats,
          alerts,
          updatedAt: Date.now(),
          tick,
        }
      })
    }, intervalMs)

    return () => window.clearInterval(timer)
  }, [intervalMs])

  const updateAlert = useCallback((id: string, source: string) => {
    setData((prev) => ({
      ...prev,
      alerts: prev.alerts.map((alert) => (alert.id === id ? { ...alert, source } : alert)),
    }))
  }, [])

  const deleteAlert = useCallback((id: string) => {
    setData((prev) => ({ ...prev, alerts: prev.alerts.filter((alert) => alert.id !== id) }))
  }, [])

  return { data, updateAlert, deleteAlert }
}

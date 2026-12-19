import { useCallback, useEffect, useState } from 'react'
import {
  createTelemetryStream,
  deleteAlert as deleteAlertApi,
  getAlerts,
  getLatestTelemetry,
  type ApiAlert,
  type ChannelReading,
  type LatestTelemetry,
} from '../api/client'
import {
  createInitialTelemetry,
  seedBzHistory,
  seedKpHistory,
  seedWindHistory,
  seedXray,
} from '../data/seed'
import { clamp } from '../lib/format'
import type { AlertEntry, ConnectionStatus, SatelliteReading, Telemetry } from '../types'

const WIND_POINTS = 48
const BZ_POINTS = 36
const XRAY_POINTS = 48
const KP_BARS = 12
const MAX_ALERTS = 8

function round1(value: number): number {
  return Number(value.toFixed(1))
}

/** Keep the newest server samples and fill the front with seed history. */
function mergeSeries(seed: number[], incoming: number[], target: number): number[] {
  const values = incoming.filter((value) => Number.isFinite(value))
  if (values.length === 0) return seed.slice(-target)
  if (values.length >= target) return values.slice(-target)
  return [...seed.slice(-(target - values.length)), ...values]
}

function mapAlert(alert: ApiAlert): AlertEntry {
  const time =
    alert.time || new Date(alert.ts).toLocaleTimeString('en-GB', { hour12: false })
  return {
    id: alert.id,
    time,
    source: alert.title || alert.pluginId || 'HELIOS',
    severity: alert.severity,
  }
}

function mapSatellites(
  payload: unknown,
  fallback: SatelliteReading[],
): SatelliteReading[] {
  const satellites = (
    payload as { satellites?: Array<{ id: string; name: string; latency: number; thermal: number }> } | undefined
  )?.satellites
  if (!Array.isArray(satellites) || satellites.length === 0) return fallback
  return satellites.map((sat) => ({
    id: sat.id,
    name: sat.name,
    latency: Math.round(sat.latency),
    thermal: round1(sat.thermal),
  }))
}

function applyReadings(prev: Telemetry, readings: Record<string, ChannelReading>): Telemetry {
  const next: Telemetry = { ...prev, tick: prev.tick + 1, updatedAt: Date.now() }

  const speed = readings['solar_wind.speed']
  if (speed) {
    next.windSpeed = Math.round(speed.value)
    next.windHistory = [...prev.windHistory.slice(-(WIND_POINTS - 1)), next.windSpeed]
  }

  const bz = readings['imf.bz']
  if (bz) {
    next.bz = round1(bz.value)
    next.bzHistory = [...prev.bzHistory.slice(-(BZ_POINTS - 1)), next.bz]
  }
  const bx = readings['imf.bx']
  if (bx) next.bx = round1(bx.value)
  const by = readings['imf.by']
  if (by) next.by = round1(by.value)

  const kp = readings['kp.index']
  if (kp) {
    next.kp = round1(kp.value)
    const history = [...prev.kpHistory]
    if (history.length === 0) history.push(next.kp)
    history[history.length - 1] = next.kp
    if (next.tick % 3 === 0) {
      history.shift()
      history.push(next.kp)
    }
    next.kpHistory = history
  }

  const xray = readings['goes.xray_flux']
  if (xray) {
    const logFlux = clamp(Math.log10(Math.max(xray.value, 1e-9)), -7.9, -3.3)
    next.xray = [...prev.xray.slice(-(XRAY_POINTS - 1)), logFlux]
  }

  const sats = readings['sat.health']
  if (sats) next.sats = mapSatellites(sats.payload, prev.sats)

  return next
}

function applyLatest(prev: Telemetry, latest: LatestTelemetry, alerts: ApiAlert[]): Telemetry {
  const widgets = latest.widgets
  if (!widgets) return { ...prev, updatedAt: Date.now(), tick: latest.tick ?? prev.tick }

  const wind = widgets.solarWind
  const imf = widgets.imf
  const kp = widgets.kp
  const xray = widgets.xray

  const windHistory = wind
    ? mergeSeries(
        seedWindHistory(),
        (wind.history ?? []).map((point) => point.value),
        WIND_POINTS,
      )
    : prev.windHistory

  const bzHistory = imf
    ? mergeSeries(
        seedBzHistory(),
        (imf.history ?? []).map((point) => point.value),
        BZ_POINTS,
      )
    : prev.bzHistory

  const kpHistory = kp
    ? mergeSeries(
        seedKpHistory(),
        (kp.history ?? []).map((point) => point.value),
        KP_BARS,
      )
    : prev.kpHistory

  const xraySeries = xray
    ? mergeSeries(
        seedXray(),
        (xray.history ?? []).map((point) =>
          clamp(Math.log10(Math.max(point.value, 1e-9)), -7.9, -3.3),
        ),
        XRAY_POINTS,
      )
    : prev.xray

  const satellites =
    Array.isArray(widgets.sats) && widgets.sats.length > 0
      ? widgets.sats.map((sat) => ({
          id: sat.id,
          name: sat.name,
          latency: Math.round(sat.latency),
          thermal: round1(sat.thermal),
        }))
      : prev.sats

  const entries = alerts.map(mapAlert).slice(0, MAX_ALERTS)

  return {
    windSpeed: wind ? Math.round(wind.speed) : prev.windSpeed,
    windHistory,
    bz: imf ? round1(imf.bz) : prev.bz,
    bx: imf && typeof imf.bx === 'number' ? round1(imf.bx) : prev.bx,
    by: imf && typeof imf.by === 'number' ? round1(imf.by) : prev.by,
    bzHistory,
    kp: kp ? round1(kp.value) : prev.kp,
    kpHistory,
    xray: xraySeries,
    sats: satellites,
    alerts: entries.length > 0 ? entries : prev.alerts,
    updatedAt: Date.now(),
    tick: Math.max(prev.tick, latest.tick ?? 0),
  }
}

function parseEnvelope(raw: string): { type?: string; data?: Record<string, unknown> } | null {
  try {
    return JSON.parse(raw) as { type?: string; data?: Record<string, unknown> }
  } catch {
    return null
  }
}

/**
 * Live telemetry from the HELIOS backend: REST snapshot first, then the SSE
 * stream. If the backend is unreachable, seeded values stay on screen and the
 * connection status is reported to the UI.
 */
export function useTelemetry() {
  const [data, setData] = useState<Telemetry>(createInitialTelemetry)
  const [connection, setConnection] = useState<ConnectionStatus>('connecting')

  useEffect(() => {
    let cancelled = false
    let hasOpened = false

    void (async () => {
      try {
        const [latest, alertRes] = await Promise.all([
          getLatestTelemetry(),
          getAlerts({ limit: MAX_ALERTS }),
        ])
        if (cancelled) return
        setData((prev) => applyLatest(prev, latest, alertRes.alerts ?? []))
      } catch (err) {
        console.warn('[helios] initial telemetry fetch failed', err)
      }
    })()

    const source = createTelemetryStream()

    const onReadings = (readings: Record<string, ChannelReading> | undefined) => {
      if (cancelled || !readings) return
      setData((prev) => applyReadings(prev, readings))
    }

    const onSnapshot = (event: Event) => {
      const envelope = parseEnvelope((event as MessageEvent<string>).data)
      if (!envelope) return
      onReadings(envelope.data?.readings as Record<string, ChannelReading> | undefined)
    }

    const onTelemetry = (event: Event) => {
      const envelope = parseEnvelope((event as MessageEvent<string>).data)
      if (!envelope) return
      onReadings(envelope.data?.channels as Record<string, ChannelReading> | undefined)
      if (cancelled) return
      hasOpened = true
      setConnection('live')
    }

    const onAlert = (event: Event) => {
      const envelope = parseEnvelope((event as MessageEvent<string>).data)
      const alert = envelope?.data?.alert as ApiAlert | undefined
      if (!alert || cancelled) return
      const entry = mapAlert(alert)
      setData((prev) => ({
        ...prev,
        alerts: [entry, ...prev.alerts.filter((item) => item.id !== entry.id)].slice(0, MAX_ALERTS),
        updatedAt: Date.now(),
      }))
    }

    const onAlertUpdate = (event: Event) => {
      const envelope = parseEnvelope((event as MessageEvent<string>).data)
      const alert = envelope?.data?.alert as ApiAlert | undefined
      if (!alert || cancelled) return
      const entry = mapAlert(alert)
      setData((prev) => ({
        ...prev,
        alerts: prev.alerts.map((item) =>
          item.id === entry.id ? { ...item, source: entry.source, severity: entry.severity } : item,
        ),
      }))
    }

    source.onopen = () => {
      if (cancelled) return
      hasOpened = true
      setConnection('live')
    }
    source.onerror = () => {
      if (cancelled) return
      setConnection(hasOpened ? 'connecting' : 'offline')
    }
    source.addEventListener('snapshot', onSnapshot)
    source.addEventListener('telemetry', onTelemetry)
    source.addEventListener('alert', onAlert)
    source.addEventListener('alert_update', onAlertUpdate)

    return () => {
      cancelled = true
      source.removeEventListener('snapshot', onSnapshot)
      source.removeEventListener('telemetry', onTelemetry)
      source.removeEventListener('alert', onAlert)
      source.removeEventListener('alert_update', onAlertUpdate)
      source.close()
    }
  }, [])

  const updateAlert = useCallback((id: string, source: string) => {
    setData((prev) => ({
      ...prev,
      alerts: prev.alerts.map((alert) => (alert.id === id ? { ...alert, source } : alert)),
    }))
  }, [])

  const deleteAlert = useCallback((id: string) => {
    void (async () => {
      try {
        await deleteAlertApi(id)
        setData((prev) => ({ ...prev, alerts: prev.alerts.filter((alert) => alert.id !== id) }))
      } catch (err) {
        console.warn('[helios] alert delete failed', err)
      }
    })()
  }, [])

  return { data, connection, updateAlert, deleteAlert }
}

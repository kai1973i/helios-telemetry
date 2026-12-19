import type { TimeSeriesCache } from './buffers'
import type { Metrics } from './metrics'
import type { Store } from './store'
import type { StreamHub } from './stream'
import type { Alert, AlertRule, AlertSeverity, SubstormInference } from './types'
import { log, newId, nowIso, round, timeLabel } from './util'
import type { WebhookDispatcher } from './webhooks'
import type { BatchItem } from './ingestion'

export interface AlertQuery {
  pluginId?: string
  severity?: string
  status?: string
  from?: string
  to?: string
  q?: string
  limit?: number
}

function compare(value: number, operator: 'gte' | 'lte', threshold: number): boolean {
  return operator === 'gte' ? value >= threshold : value <= threshold
}

function renderMessage(rule: AlertRule, vars: Record<string, string | number>): string {
  return rule.message.replace(/\{\{(\w+)\}\}/g, (_m, key: string) => String(vars[key] ?? ''))
}

export class AlertEngine {
  private lastFired = new Map<string, { alertId: string; ts: number }>()

  constructor(
    private store: Store,
    private cache: TimeSeriesCache,
    private hub: StreamHub,
    private metrics: Metrics,
    private webhooks: WebhookDispatcher,
    private defaultCooldownMs: number,
  ) {}

  enabledRules(): AlertRule[] {
    return this.store.state.alertRules.filter((r) => r.enabled)
  }

  handleBatch(batch: BatchItem[], now: number): void {
    const rules = this.enabledRules()
    for (const item of batch) {
      // Fresh values only; stale (last-known-good) values must not re-trigger alerts.
      if (item.stale) continue

      const metrics: Array<{ metric: string; value: number; meta?: Record<string, string | number> }> = [
        { metric: item.channel, value: item.value },
      ]

      if (item.channel === 'sat.health' && item.payload && typeof item.payload === 'object') {
        const sats = (item.payload as { satellites?: Array<{ latency: number; thermal: number }> }).satellites ?? []
        if (sats.length > 0) {
          metrics.push({ metric: 'sat.health.maxLatency', value: Math.max(...sats.map((s) => s.latency)) })
          metrics.push({ metric: 'sat.health.maxThermal', value: Math.max(...sats.map((s) => s.thermal)) })
        }
      }

      for (const m of metrics) {
        for (const rule of rules) {
          if (rule.metric !== m.metric) continue
          if (rule.kind === 'threshold') {
            if (compare(m.value, rule.operator, rule.threshold)) {
              this.fire(rule, m.value, now, {
                threshold: rule.threshold,
                value: round(m.value, 4),
                source: item.channel,
              })
            }
          } else if (rule.kind === 'trend') {
            const lookback = rule.lookbackMs ?? 120_000
            const hist = this.cache.history(item.channel, now - lookback, now)
            if (hist.length < 2) continue
            const delta = hist[hist.length - 1].value - hist[0].value
            if (compare(delta, rule.operator, rule.threshold)) {
              this.fire(rule, round(delta, 1), now, {
                value: round(delta, 1),
                lookback: `${Math.round(lookback / 1000)}s`,
                source: item.channel,
              })
            }
          }
        }
      }
    }
  }

  handleOutage(adapterId: string, adapterName: string, now: number): void {
    for (const rule of this.enabledRules()) {
      if (rule.kind !== 'sensor_outage') continue
      this.fire(rule, 0, now, { source: adapterName, adapterId })
    }
  }

  handleInference(result: SubstormInference, now: number): void {
    for (const rule of this.enabledRules()) {
      if (rule.kind !== 'inference') continue
      const horizonMinutes = rule.horizonMinutes ?? 30
      const h = result.horizons.find((x) => x.horizonMinutes === horizonMinutes)
      if (!h) continue
      if (compare(h.probability, rule.operator, rule.threshold)) {
        this.fire(rule, h.probability, now, {
          value: round(h.probability, 3),
          threshold: rule.threshold,
          horizon: horizonMinutes,
          modelVersion: result.modelVersion,
          source: result.stream,
        })
      }
    }
  }

  private fire(rule: AlertRule, value: number, now: number, vars: Record<string, string | number>): void {
    const dedupeKey = `${rule.id}:${rule.pluginId}`
    const cooldown = rule.cooldownMs || this.defaultCooldownMs
    const prev = this.lastFired.get(dedupeKey)
    if (prev && now - prev.ts < cooldown) {
      const existing = this.store.state.alerts.find((a) => a.id === prev.alertId)
      if (existing) {
        existing.count++
        existing.lastSeenAt = nowIso()
        existing.value = value
        this.store.scheduleSave()
      }
      this.metrics.inc('alerts.deduped')
      return
    }

    const ts = nowIso()
    const alert: Alert = {
      id: newId('alt'),
      ts,
      time: timeLabel(new Date(now)),
      pluginId: rule.pluginId,
      source: String(vars.source ?? rule.metric),
      ruleId: rule.id,
      severity: rule.severity,
      title: rule.name,
      message: renderMessage(rule, vars),
      value,
      threshold: rule.threshold,
      status: 'open',
      dedupeKey,
      count: 1,
      firstSeenAt: ts,
      lastSeenAt: ts,
    }
    this.lastFired.set(dedupeKey, { alertId: alert.id, ts: now })
    this.store.addAlert(alert)
    this.metrics.inc('alerts.generated')
    this.metrics.inc(`alerts.generated.${alert.severity}`)
    log('info', 'alert generated', { alertId: alert.id, rule: rule.id, severity: alert.severity, value })
    this.hub.broadcast('alert', 'alerts', { alert }, { channels: [rule.pluginId, 'alerts'] })
    this.webhooks.enqueueForAlert(alert.id, rule.pluginId, { alert: publicAlertView(alert) })
  }

  list(query: AlertQuery): Alert[] {
    const fromMs = query.from ? Date.parse(query.from) : null
    const toMs = query.to ? Date.parse(query.to) : null
    const q = query.q?.trim().toLowerCase()
    let items = [...this.store.state.alerts].reverse()
    if (query.pluginId) items = items.filter((a) => a.pluginId === query.pluginId)
    if (query.severity) items = items.filter((a) => a.severity === query.severity)
    if (query.status) items = items.filter((a) => a.status === query.status)
    if (fromMs !== null && Number.isFinite(fromMs)) items = items.filter((a) => Date.parse(a.ts) >= fromMs!)
    if (toMs !== null && Number.isFinite(toMs)) items = items.filter((a) => Date.parse(a.ts) <= toMs!)
    if (q) {
      items = items.filter((a) =>
        [a.title, a.message, a.source, a.pluginId, a.ruleId, a.severity].some((field) => field.toLowerCase().includes(q)),
      )
    }
    const limit = Math.min(500, Math.max(1, query.limit ?? 50))
    return items.slice(0, limit)
  }

  updateStatus(id: string, action: 'ack' | 'resolve' | 'reopen', actor: string): Alert | null {
    const alert = this.store.state.alerts.find((a) => a.id === id)
    if (!alert) return null
    if (action === 'ack') {
      alert.status = 'ack'
      alert.acknowledgedBy = actor
    } else if (action === 'resolve') {
      alert.status = 'resolved'
      alert.resolvedBy = actor
    } else if (action === 'reopen') {
      alert.status = 'open'
    }
    this.store.scheduleSave()
    this.metrics.set('alerts.open', this.store.state.alerts.filter((a) => a.status === 'open').length)
    this.hub.broadcast('alert_update', 'alerts', { alert }, { channels: [alert.pluginId, 'alerts'] })
    return alert
  }

  delete(id: string): boolean {
    const idx = this.store.state.alerts.findIndex((a) => a.id === id)
    if (idx < 0) return false
    this.store.state.alerts.splice(idx, 1)
    this.store.scheduleSave()
    return true
  }

  summary() {
    const bySeverity: Record<AlertSeverity, number> = { alert: 0, warn: 0, info: 0 }
    const byStatus: Record<string, number> = { open: 0, ack: 0, resolved: 0 }
    for (const a of this.store.state.alerts) {
      bySeverity[a.severity] = (bySeverity[a.severity] ?? 0) + 1
      byStatus[a.status] = (byStatus[a.status] ?? 0) + 1
    }
    return { total: this.store.state.alerts.length, bySeverity, byStatus }
  }
}

export function publicAlertView(alert: Alert): Alert & { sourceLabel: string } {
  return { ...alert, sourceLabel: alert.source }
}

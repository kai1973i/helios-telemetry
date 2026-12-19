import type { Metrics } from './metrics'
import type { Store } from './store'
import type { Webhook } from './types'
import { log, nowIso, sleep } from './util'

export interface WebhookEvent {
  event: 'alert' | 'inference'
  data: unknown
  dedupeKey: string
}

interface QueueItem {
  webhook: Webhook
  payload: WebhookEvent
  attempts: number
}

export class WebhookDispatcher {
  private queue: QueueItem[] = []
  private processing = false
  private dedupe = new Map<string, number>()

  constructor(
    private store: Store,
    private metrics: Metrics,
    private timeoutMs: number,
    private dedupeTtlMs = 60_000,
  ) {}

  enqueueForAlert(alertId: string, pluginId: string, data: unknown): void {
    const hooks = this.store.state.webhooks.filter(
      (w) => w.enabled && w.events.includes('alert') && (w.pluginIds === null || w.pluginIds.includes(pluginId)),
    )
    for (const webhook of hooks) {
      this.enqueue(webhook, { event: 'alert', data, dedupeKey: `alert:${alertId}:${webhook.id}` })
    }
  }

  enqueueForInference(inferenceId: string, data: unknown): void {
    const hooks = this.store.state.webhooks.filter((w) => w.enabled && w.events.includes('inference'))
    for (const webhook of hooks) {
      this.enqueue(webhook, { event: 'inference', data, dedupeKey: `inference:${inferenceId}:${webhook.id}` })
    }
  }

  enqueue(webhook: Webhook, payload: WebhookEvent): void {
    const now = Date.now()
    for (const [key, exp] of this.dedupe) if (exp < now) this.dedupe.delete(key)
    if (this.dedupe.has(payload.dedupeKey)) {
      this.metrics.inc('webhook.deduped')
      return
    }
    this.dedupe.set(payload.dedupeKey, now + this.dedupeTtlMs)
    this.queue.push({ webhook, payload, attempts: 0 })
    this.metrics.set('webhook.queueDepth', this.queue.length)
    void this.process()
  }

  private async process(): Promise<void> {
    if (this.processing) return
    this.processing = true
    try {
      while (this.queue.length > 0) {
        const item = this.queue.shift()!
        this.metrics.set('webhook.queueDepth', this.queue.length)
        await this.deliver(item)
      }
    } finally {
      this.processing = false
    }
  }

  private async deliver(item: QueueItem): Promise<void> {
    const body = JSON.stringify({
      type: 'event',
      event: item.payload.event,
      ts: nowIso(),
      deliveryId: item.payload.dedupeKey,
      data: item.payload.data,
    })
    const maxAttempts = 2
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      item.attempts++
      try {
        const res = await fetch(item.webhook.url, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'user-agent': 'HELIOS-Telemetry-Webhook/1.0',
            'x-helios-event': item.payload.event,
            'x-helios-delivery': item.payload.dedupeKey,
          },
          body,
          signal: AbortSignal.timeout(this.timeoutMs),
        })
        if (res.ok) {
          this.metrics.inc('webhook.deliveries')
          log('info', 'webhook delivered', { webhookId: item.webhook.id, event: item.payload.event, status: res.status, attempt })
          return
        }
        throw new Error(`webhook responded with HTTP ${res.status}`)
      } catch (err) {
        log('warn', 'webhook delivery failed', {
          webhookId: item.webhook.id,
          attempt,
          error: err instanceof Error ? err.message : String(err),
        })
        if (attempt < maxAttempts) await sleep(300)
      }
    }
    this.metrics.inc('webhook.failures')
  }
}

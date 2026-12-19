import { CHANNEL_UNITS, createMockAdapters, ReplayAdapter, type SharedMockState } from './adapters'
import type { TimeSeriesCache } from './buffers'
import type { Metrics } from './metrics'
import type { StreamHub } from './stream'
import type { AdapterHealth, AdapterStatus, TelemetryAdapter } from './types'
import { log, round } from './util'

export interface BatchItem {
  channel: string
  value: number
  ts: number
  unit: string
  stale: boolean
  payload?: unknown
}

export interface IngestionOptions {
  tickMs: number
  replayFile: string
  replaySpeed: number
  maxBackoffMs?: number
}

interface InternalAdapter {
  adapter: TelemetryAdapter
  status: AdapterStatus
  consecutiveFailures: number
  errorCount: number
  lastSuccessAt: number | null
  lastError: string | null
  lastErrorAt: number | null
  latencyMs: number | null
  backoffUntil: number | null
  lastPollAt: number | null
  injectedFailure: boolean
}

export type IngestionMode = 'mock' | 'replay'

export class Ingestion {
  private states = new Map<string, InternalAdapter>()
  private mockAdapters: TelemetryAdapter[]
  private shared: SharedMockState
  private replayAdapter: ReplayAdapter
  private hub: StreamHub | null = null
  private timer: NodeJS.Timeout | null = null
  private tickCount = 0
  private running = false
  private mode: IngestionMode
  private replaySpeed: number
  private lastHealthSignature = ''
  private onBatchCb: ((batch: BatchItem[], now: number) => void) | null = null
  private onOutageCb: ((adapterId: string, adapterName: string, status: AdapterStatus, now: number) => void) | null = null
  private onRecoveredCb: ((adapterId: string, adapterName: string, now: number) => void) | null = null

  constructor(
    private cache: TimeSeriesCache,
    private metrics: Metrics,
    private options: IngestionOptions,
  ) {
    for (const [ch, unit] of Object.entries(CHANNEL_UNITS)) this.cache.registerChannel(ch, unit)
    const mock = createMockAdapters()
    this.mockAdapters = mock.adapters
    this.shared = mock.shared
    this.replayAdapter = new ReplayAdapter(options.replayFile)
    this.mode = 'mock'
    this.replaySpeed = options.replaySpeed
    this.installAdapters('mock')
  }

  setHub(hub: StreamHub): void {
    this.hub = hub
  }

  onBatch(cb: (batch: BatchItem[], now: number) => void): void {
    this.onBatchCb = cb
  }

  onOutage(cb: (adapterId: string, adapterName: string, status: AdapterStatus, now: number) => void): void {
    this.onOutageCb = cb
  }

  onRecovered(cb: (adapterId: string, adapterName: string, now: number) => void): void {
    this.onRecoveredCb = cb
  }

  getMode(): IngestionMode {
    return this.mode
  }

  getTick(): number {
    return this.tickCount
  }

  private installAdapters(mode: IngestionMode): void {
    const list: TelemetryAdapter[] = mode === 'mock' ? this.mockAdapters : [this.replayAdapter]
    this.states.clear()
    for (const adapter of list) {
      this.states.set(adapter.id, {
        adapter,
        status: 'ok',
        consecutiveFailures: 0,
        errorCount: 0,
        lastSuccessAt: null,
        lastError: null,
        lastErrorAt: null,
        latencyMs: null,
        backoffUntil: null,
        lastPollAt: null,
        injectedFailure: false,
      })
    }
  }

  setMode(mode: IngestionMode): void {
    if (mode !== 'mock' && mode !== 'replay') throw new Error('mode must be mock or replay')
    this.mode = mode
    if (mode === 'replay') this.replayAdapter.reset()
    this.installAdapters(mode)
    this.lastHealthSignature = ''
    this.restartTimer()
    this.broadcastHealth(true)
    log('info', 'ingestion mode changed', { mode, replayFrames: this.replayAdapter.frameCount })
  }

  setReplaySpeed(speed: number): void {
    this.replaySpeed = Math.min(20, Math.max(0.25, speed))
    if (this.mode === 'replay') this.restartTimer()
  }

  getReplaySpeed(): number {
    return this.replaySpeed
  }

  injectFailure(adapterId: string, fail: boolean): boolean {
    const st = this.states.get(adapterId)
    if (!st) return false
    st.injectedFailure = fail
    if (!fail) {
      st.consecutiveFailures = 0
      st.backoffUntil = null
      st.lastError = null
    }
    log('warn', 'adapter failure injection changed', { adapterId, injectedFailure: fail })
    return true
  }

  health(): AdapterHealth[] {
    return [...this.states.values()].map((st) => ({
      id: st.adapter.id,
      name: st.adapter.name,
      status: st.status,
      mode: this.mode,
      channels: st.adapter.channels,
      consecutiveFailures: st.consecutiveFailures,
      errorCount: st.errorCount,
      lastSuccessAt: st.lastSuccessAt,
      lastError: st.lastError,
      lastErrorAt: st.lastErrorAt,
      latencyMs: st.latencyMs,
      backoffUntil: st.backoffUntil,
      rateLimitMs: st.adapter.rateLimitMs,
      injectedFailure: st.injectedFailure,
    }))
  }

  private adapterStatusMap(): Map<string, AdapterStatus> {
    const map = new Map<string, AdapterStatus>()
    for (const st of this.states.values()) map.set(st.adapter.id, st.status)
    return map
  }

  private healthSignature(): string {
    return this.health()
      .map((h) => `${h.id}:${h.status}`)
      .join('|')
  }

  private broadcastHealth(force = false): void {
    const signature = this.healthSignature()
    if (!force && signature === this.lastHealthSignature) return
    this.lastHealthSignature = signature
    const adapters = this.health()
    const overall = adapters.some((a) => a.status === 'down')
      ? 'down'
      : adapters.some((a) => a.status === 'degraded')
        ? 'degraded'
        : 'ok'
    const staleChannels = this.cache.allStale(Date.now(), 8000)
    this.hub?.broadcast('adapter_health', 'health', { overall, adapters, staleChannels })
    this.metrics.set('health.overall', overall === 'ok' ? 1 : overall === 'degraded' ? 0.5 : 0)
  }

  start(): void {
    this.restartTimer()
    void this.tick()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  private restartTimer(): void {
    if (this.timer) clearInterval(this.timer)
    const interval =
      this.mode === 'replay' ? Math.max(50, Math.round(this.options.tickMs / this.replaySpeed)) : this.options.tickMs
    this.timer = setInterval(() => void this.tick(), interval)
    this.timer.unref?.()
  }

  async tick(): Promise<void> {
    if (this.running) return
    this.running = true
    const now = Date.now()
    this.tickCount++
    const maxBackoff = this.options.maxBackoffMs ?? 30_000
    const batch: BatchItem[] = []
    const steps = this.mode === 'replay' ? 1 : 1

    try {
      for (const st of this.states.values()) {
        if (st.backoffUntil && now < st.backoffUntil) continue
        if (st.lastPollAt && now - st.lastPollAt < st.adapter.rateLimitMs) continue
        st.lastPollAt = now

        try {
          if (st.injectedFailure) throw new Error('injected adapter failure (simulated source outage)')
          const t0 = performance.now()
          let result: { samples: Array<{ channel: string; value: number; payload?: unknown }> } | null = null
          for (let i = 0; i < steps; i++) {
            result = await st.adapter.poll(now, { tick: this.tickCount, mode: this.mode })
          }
          const latency = performance.now() - t0
          for (const sample of result?.samples ?? []) {
            if (!Number.isFinite(sample.value)) {
              throw new Error(`non-finite value for channel ${sample.channel}`)
            }
            if (!CHANNEL_UNITS[sample.channel] && !this.cache.channels().includes(sample.channel)) {
              this.cache.registerChannel(sample.channel, '')
            }
            this.cache.ingest(sample.channel, sample.value, now, sample.payload)
            batch.push({
              channel: sample.channel,
              value: sample.value,
              ts: now,
              unit: this.cache.unit(sample.channel),
              stale: false,
              payload: sample.payload,
            })
          }
          st.consecutiveFailures = 0
          st.latencyMs = round(latency, 2)
          st.lastSuccessAt = now
          st.backoffUntil = null
          const prevStatus = st.status
          st.status = 'ok'
          if (prevStatus !== 'ok') {
            log('info', 'adapter recovered', { adapterId: st.adapter.id, previousStatus: prevStatus })
            this.onRecoveredCb?.(st.adapter.id, st.adapter.name, now)
          }
          st.lastError = st.lastError && prevStatus === 'ok' ? null : st.lastError
        } catch (err) {
          st.consecutiveFailures++
          st.errorCount++
          st.lastError = err instanceof Error ? err.message : String(err)
          st.lastErrorAt = now
          const prevStatus = st.status
          st.status = st.consecutiveFailures >= 3 ? 'down' : 'degraded'
          st.backoffUntil = now + Math.min(maxBackoff, 500 * 2 ** Math.min(st.consecutiveFailures - 1, 6))
          for (const ch of st.adapter.channels) this.cache.markStale(ch, now)
          this.metrics.inc('ingestion.errors')
          this.metrics.inc(`adapter.${st.adapter.id}.errors`)
          log('warn', 'adapter poll failed', {
            adapterId: st.adapter.id,
            status: st.status,
            consecutiveFailures: st.consecutiveFailures,
            backoffMs: st.backoffUntil - now,
            error: st.lastError,
          })
          if (prevStatus === 'ok' || prevStatus !== st.status) {
            this.onOutageCb?.(st.adapter.id, st.adapter.name, st.status, now)
          }
        }
      }

      // Aggregate satellite sensor health into a single channel (mock mode only; replay carries it as a normal channel).
      if (this.mode === 'mock') {
        const statusMap = this.adapterStatusMap()
        const satellites = this.shared.sats.map((sat) => {
          const st = statusMap.get(sat.adapterId)
          const status = st === 'ok' ? 'ok' : st === 'degraded' ? 'degraded' : 'offline'
          return {
            id: sat.id,
            name: sat.name,
            latency: sat.latency,
            thermal: sat.thermal,
            status,
            lastUpdateAt: sat.lastUpdateAt,
          }
        })
        const maxLatency = Math.max(...satellites.map((s) => s.latency))
        this.cache.ingest('sat.health', maxLatency, now, { satellites })
        batch.push({
          channel: 'sat.health',
          value: maxLatency,
          ts: now,
          unit: this.cache.unit('sat.health'),
          stale: false,
          payload: { satellites },
        })
      }

      // Metrics
      this.metrics.inc('ingestion.ticks')
      this.metrics.inc('ingestion.samples', batch.length)
      const freshTs = this.cache.maxTs()
      this.metrics.set('ingestion.lagMs', freshTs ? Math.max(0, now - freshTs) : 0)
      this.metrics.set('ingestion.lastTickAt', now)
      const errorSum = [...this.states.values()].reduce((acc, st) => acc + st.errorCount, 0)
      const attempts = Math.max(1, this.tickCount * Math.max(1, this.states.size))
      this.metrics.set('ingestion.adapterErrorRate', round(errorSum / attempts, 4))
      this.metrics.set('ingestion.queueDepth', 0)

      // Broadcast telemetry batch
      if (batch.length > 0) {
        const channels: Record<string, unknown> = {}
        for (const item of batch) {
          channels[item.channel] = {
            value: item.value,
            ts: item.ts,
            unit: item.unit,
            stale: item.stale,
            ...(item.payload !== undefined ? { payload: item.payload } : {}),
          }
        }
        this.hub?.broadcast('telemetry', 'raw', { tick: this.tickCount, channels }, { channels: batch.map((b) => b.channel) })
        this.onBatchCb?.(batch, now)
      }
      this.broadcastHealth(false)
    } finally {
      this.running = false
    }
  }
}

import type { TimeSeriesCache } from './buffers'
import type { Metrics } from './metrics'
import type { Store } from './store'
import type { StreamHub } from './stream'
import type { SubstormHorizon, SubstormInference } from './types'
import { clamp, log, newId, nowIso, round, sigmoid } from './util'
import type { WebhookDispatcher } from './webhooks'

export type InferenceJobStatus = 'queued' | 'running' | 'done' | 'failed'

export interface InferenceJob {
  id: string
  reason: string
  status: InferenceJobStatus
  createdAt: string
  startedAt?: string
  finishedAt?: string
  latencyMs?: number
  result?: SubstormInference
  error?: string
}

const MODEL_VERSION = 'substorm-logreg-mock-0.3.0'
const HORIZON_FACTORS: Record<number, number> = { 15: -0.2, 30: 0, 45: 0.15, 60: 0.3 }

export class InferenceService {
  private queue: InferenceJob[] = []
  private jobs = new Map<string, InferenceJob>()
  private timer: NodeJS.Timeout | null = null
  private draining = false
  private onResultCb: ((result: SubstormInference) => void) | null = null

  constructor(
    private cache: TimeSeriesCache,
    private hub: StreamHub,
    private metrics: Metrics,
    private store: Store,
    private webhooks: WebhookDispatcher,
    private intervalMs: number,
  ) {}

  start(): void {
    if (this.timer) return
    this.timer = setInterval(() => this.enqueue('scheduled'), this.intervalMs)
    this.timer.unref?.()
    const warm = setTimeout(() => this.enqueue('startup'), Math.min(1500, this.intervalMs))
    warm.unref?.()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  onResult(cb: (result: SubstormInference) => void): void {
    this.onResultCb = cb
  }

  enqueue(reason: string): InferenceJob {
    const job: InferenceJob = { id: newId('inf'), reason, status: 'queued', createdAt: nowIso() }
    this.queue.push(job)
    this.jobs.set(job.id, job)
    if (this.jobs.size > 200) {
      const oldest = [...this.jobs.values()].find((j) => j.status === 'done' || j.status === 'failed')
      if (oldest) this.jobs.delete(oldest.id)
    }
    this.metrics.inc('inference.jobsQueued')
    this.metrics.set('inference.queueDepth', this.queue.length)
    void this.drain()
    return job
  }

  getJob(id: string): InferenceJob | undefined {
    return this.jobs.get(id)
  }

  jobsList(limit = 20): InferenceJob[] {
    return [...this.jobs.values()].slice(-limit).reverse()
  }

  private async drain(): Promise<void> {
    if (this.draining) return
    this.draining = true
    try {
      while (this.queue.length > 0) {
        const job = this.queue.shift()!
        this.metrics.set('inference.queueDepth', this.queue.length)
        job.status = 'running'
        job.startedAt = nowIso()
        const t0 = performance.now()
        try {
          const result = this.compute()
          job.status = 'done'
          job.finishedAt = nowIso()
          job.latencyMs = round(performance.now() - t0, 2)
          job.result = result
          this.metrics.inc('inference.jobsDone')
          this.metrics.set('inference.lastLatencyMs', job.latencyMs)
          this.metrics.set('inference.lastProbability30m', result.horizons.find((h) => h.horizonMinutes === 30)?.probability ?? 0)
          this.store.state.inferenceHistory.push(result)
          if (this.store.state.inferenceHistory.length > 200) {
            this.store.state.inferenceHistory.splice(0, this.store.state.inferenceHistory.length - 200)
          }
          this.store.scheduleSave()
          this.hub.broadcast('inference', 'inference', { inference: result, jobId: job.id })
          this.webhooks.enqueueForInference(result.id, { inference: result })
          this.onResultCb?.(result)
        } catch (err) {
          job.status = 'failed'
          job.finishedAt = nowIso()
          job.error = err instanceof Error ? err.message : String(err)
          this.metrics.inc('inference.jobsFailed')
          log('error', 'inference job failed', { jobId: job.id, error: job.error })
        }
      }
    } finally {
      this.draining = false
    }
  }

  latest(): SubstormInference | undefined {
    return this.store.state.inferenceHistory.at(-1)
  }

  history(limit = 50): SubstormInference[] {
    const n = Math.min(200, Math.max(1, limit))
    return this.store.state.inferenceHistory.slice(-n)
  }

  /** Heuristic mock model. Kept separate from raw telemetry channels. */
  private compute(): SubstormInference {
    const t0 = performance.now()
    const now = Date.now()
    const windowMinutes = 60
    const binMinutes = 5
    const binCount = windowMinutes / binMinutes
    const windowMs = windowMinutes * 60_000

    const channels = ['solar_wind.speed', 'imf.bz', 'kp.index', 'goes.xray_flux', 'aurora.oval.activity'] as const
    const samplesByChannel: Record<string, Array<{ ts: number; value: number }>> = {}
    for (const ch of channels) samplesByChannel[ch] = this.cache.history(ch, now - windowMs, now)

    const mean = (arr: number[]): number | undefined => (arr.length === 0 ? undefined : arr.reduce((a, b) => a + b, 0) / arr.length)

    const fallback: Record<string, number> = {
      'solar_wind.speed': 612,
      'imf.bz': -8.4,
      'kp.index': 5.2,
      'goes.xray_flux': 4.0e-6,
      'aurora.oval.activity': 0.62,
    }

    const binStats: Record<string, number[]> = {}
    for (const ch of channels) {
      binStats[ch] = []
      for (let b = 0; b < binCount; b++) {
        const from = now - windowMs + b * binMinutes * 60_000
        const to = from + binMinutes * 60_000
        const vals = samplesByChannel[ch].filter((s) => s.ts >= from && s.ts < to).map((s) => s.value)
        const m = mean(vals)
        if (m !== undefined) binStats[ch].push(m)
      }
    }

    const meanSpeed = mean(binStats['solar_wind.speed']) ?? this.cache.latestValue('solar_wind.speed') ?? fallback['solar_wind.speed']
    const meanBz = mean(binStats['imf.bz']) ?? this.cache.latestValue('imf.bz') ?? fallback['imf.bz']
    const minBz = binStats['imf.bz'].length ? Math.min(...binStats['imf.bz']) : this.cache.lastKnownGood('imf.bz')?.value ?? fallback['imf.bz']
    const meanKp = mean(binStats['kp.index']) ?? this.cache.latestValue('kp.index') ?? fallback['kp.index']
    const meanFlux = mean(binStats['goes.xray_flux']) ?? this.cache.latestValue('goes.xray_flux') ?? fallback['goes.xray_flux']
    const meanAurora = mean(binStats['aurora.oval.activity']) ?? this.cache.latestValue('aurora.oval.activity') ?? fallback['aurora.oval.activity']
    const log10MeanXray = Math.log10(Math.max(1e-9, meanFlux))
    const sampleCount = channels.reduce((acc, ch) => acc + samplesByChannel[ch].length, 0)

    const z30 =
      -2.2 +
      0.22 * Math.max(0, -meanBz - 2) +
      0.35 * (meanKp - 3) +
      0.004 * (meanSpeed - 400) +
      0.6 * Math.max(0, log10MeanXray + 5.3)

    const horizons: SubstormHorizon[] = ([15, 30, 45, 60] as const).map((h) => {
      const p = sigmoid(z30 + HORIZON_FACTORS[h])
      const uncertainty = 0.06 + 1.28 * Math.sqrt(Math.max(0.0001, p * (1 - p)) / Math.max(4, sampleCount))
      return {
        horizonMinutes: h,
        probability: round(p, 3),
        lower: round(clamp(p - uncertainty, 0, 1), 3),
        upper: round(clamp(p + uncertainty, 0, 1), 3),
      }
    })

    const result: SubstormInference = {
      id: newId('sub'),
      ts: nowIso(),
      stream: 'inference.substorm',
      modelVersion: MODEL_VERSION,
      modelType: 'heuristic-logistic-mock',
      horizons,
      features: {
        bins: binCount,
        binMinutes,
        windowMinutes,
        sampleCount,
        meanBzNt: round(meanBz, 2),
        minBzNt: round(minBz, 2),
        meanSpeedKms: round(meanSpeed, 1),
        meanKp: round(meanKp, 2),
        log10MeanXray: round(log10MeanXray, 3),
        meanAuroraActivity: round(meanAurora, 3),
      },
      calibration: {
        method: 'Platt scaling (mock)',
        ece: 0.082,
        status: 'uncalibrated-mock',
        classImbalance: {
          positiveRate: 0.11,
          note: 'Substorm onsets are rare events. Production training data needs class weighting or resampling.',
        },
      },
      inputWatermark: this.cache.maxTs() ?? now,
      latencyMs: round(performance.now() - t0, 2),
      disclaimer: 'Heuristic mock model for UI and pipeline testing only. Do not use for operational space weather decisions.',
    }
    return result
  }
}

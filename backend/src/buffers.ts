import type { Sample } from './types'

/** Fixed-capacity ring buffer for a single channel's time series. */
export class RingBuffer {
  private items: Array<Sample | undefined>
  private start = 0
  private count = 0

  constructor(readonly capacity: number) {
    this.items = new Array(capacity)
  }

  push(sample: Sample): void {
    const idx = (this.start + this.count) % this.capacity
    if (this.count < this.capacity) {
      this.items[idx] = sample
      this.count++
    } else {
      this.items[this.start] = sample
      this.start = (this.start + 1) % this.capacity
    }
  }

  /** Returns samples in chronological order. */
  toArray(): Sample[] {
    const out: Sample[] = []
    for (let i = 0; i < this.count; i++) {
      const s = this.items[(this.start + i) % this.capacity]
      if (s) out.push(s)
    }
    return out
  }

  since(minTs: number): Sample[] {
    return this.toArray().filter((s) => s.ts >= minTs)
  }

  latest(): Sample | undefined {
    if (this.count === 0) return undefined
    return this.items[(this.start + this.count - 1) % this.capacity]
  }

  get size(): number {
    return this.count
  }
}

export interface ChannelState {
  reading?: {
    value: number
    ts: number
    stale: boolean
    payload?: unknown
  }
  lastKnownGood?: {
    value: number
    ts: number
    payload?: unknown
  }
}

/** Time-series cache: one ring buffer per channel plus last-known-good state. */
export class TimeSeriesCache {
  private buffers = new Map<string, RingBuffer>()
  private states = new Map<string, ChannelState>()
  private units = new Map<string, string>()

  constructor(private capacity: number) {}

  registerChannel(channel: string, unit: string): void {
    this.units.set(channel, unit)
    if (!this.buffers.has(channel)) this.buffers.set(channel, new RingBuffer(this.capacity))
  }

  unit(channel: string): string {
    return this.units.get(channel) ?? ''
  }

  channels(): string[] {
    return [...this.buffers.keys()]
  }

  ingest(channel: string, value: number, ts: number, payload?: unknown): void {
    if (!this.buffers.has(channel)) this.registerChannel(channel, '')
    const sample: Sample = payload === undefined ? { ts, value } : { ts, value, payload }
    this.buffers.get(channel)!.push(sample)
    this.states.set(channel, {
      reading: { value, ts, stale: false, payload },
      lastKnownGood: { value, ts, payload },
    })
  }

  markStale(channel: string, now = Date.now()): void {
    const st = this.states.get(channel)
    if (!st) return
    if (st.reading) {
      this.states.set(channel, {
        ...st,
        reading: { value: st.lastKnownGood?.value ?? st.reading.value, ts: st.lastKnownGood?.ts ?? st.reading.ts, stale: true, payload: st.lastKnownGood?.payload ?? st.reading.payload },
      })
    } else if (st.lastKnownGood) {
      this.states.set(channel, {
        ...st,
        reading: { ...st.lastKnownGood, stale: true },
      })
    }
    void now
  }

  reading(channel: string): { value: number; ts: number; unit: string; stale: boolean; payload?: unknown } | undefined {
    const st = this.states.get(channel)
    if (!st?.reading) return undefined
    return { ...st.reading, unit: this.unit(channel) }
  }

  lastKnownGood(channel: string) {
    return this.states.get(channel)?.lastKnownGood
  }

  history(channel: string, fromTs: number, toTs: number, limit?: number): Sample[] {
    const buf = this.buffers.get(channel)
    if (!buf) return []
    let arr = buf.toArray().filter((s) => s.ts >= fromTs && s.ts <= toTs)
    if (limit && arr.length > limit) arr = arr.slice(arr.length - limit)
    return arr
  }

  latestSamples(channel: string, n: number): Sample[] {
    const buf = this.buffers.get(channel)
    if (!buf) return []
    const arr = buf.toArray()
    return n >= arr.length ? arr : arr.slice(arr.length - n)
  }

  latestValue(channel: string): number | undefined {
    return this.buffers.get(channel)?.latest()?.value
  }

  maxTs(): number | null {
    let max: number | null = null
    for (const st of this.states.values()) {
      if (st.reading && (max === null || st.reading.ts > max)) max = st.reading.ts
    }
    return max
  }

  snapshotReadings(): Record<string, { value: number; ts: number; unit: string; stale: boolean; payload?: unknown }> {
    const out: Record<string, { value: number; ts: number; unit: string; stale: boolean; payload?: unknown }> = {}
    for (const ch of this.channels()) {
      const r = this.reading(ch)
      if (r) out[ch] = r
    }
    return out
  }

  allStale(now = Date.now(), maxAgeMs = 10_000): string[] {
    const stale: string[] = []
    for (const [ch, st] of this.states.entries()) {
      if (!st.reading || st.reading.stale || now - st.reading.ts > maxAgeMs) stale.push(ch)
    }
    return stale
  }
}

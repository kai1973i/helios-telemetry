import fs from 'node:fs'
import type { AdapterPollResult, TelemetryAdapter } from './types'
import { clamp, round } from './util'

export const CHANNEL_UNITS: Record<string, string> = {
  'solar_wind.speed': 'km/s',
  'solar_wind.density': 'p/cm³',
  'imf.bz': 'nT',
  'imf.by': 'nT',
  'imf.bx': 'nT',
  'imf.bt': 'nT',
  'kp.index': '',
  'goes.xray_flux': 'W/m²',
  'aurora.oval.activity': 'index',
  'sat.health': 'ms',
}

export interface SatShared {
  id: string
  name: string
  adapterId: string
  latency: number
  thermal: number
  lastUpdateAt: number | null
}

export interface SharedMockState {
  sats: SatShared[]
  rng: () => number
}

function gaussian(rng: () => number): number {
  return (rng() + rng() + rng() + rng() - 2) / 1.1547
}

/** Solar wind speed bump cycle: rises by up to +117 km/s, then decays. Period 90 ticks. */
function speedBump(tick: number): number {
  const phase = tick % 90
  if (phase >= 40 && phase <= 52) return (phase - 39) * 9
  if (phase > 52 && phase <= 64) return Math.max(0, 117 - (phase - 52) * 9)
  return 0
}

/** GOES X-ray flare: periodic M2.4 peak (2.4e-5 W/m²). Period 70 ticks. */
function xrayFlux(tick: number): number {
  const base = 4.0e-6
  const phase = tick % 70
  if (phase >= 16 && phase <= 42) {
    const amp = 2.0e-5 * Math.exp(-((phase - 27) ** 2) / (2 * 4 * 4))
    return base + amp
  }
  return base
}

export function xrayClass(flux: number): string {
  if (flux >= 1e-4) return `X${round(flux / 1e-4, 1)}`
  if (flux >= 1e-5) return `M${round(flux / 1e-5, 1)}`
  if (flux >= 1e-6) return `C${round(flux / 1e-6, 1)}`
  if (flux >= 1e-7) return `B${round(flux / 1e-7, 1)}`
  return `A${round(flux / 1e-8, 1)}`
}

function makeRandom(seed = 20261219): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

class DscovrMockAdapter implements TelemetryAdapter {
  readonly id = 'dscovr'
  readonly name = 'DSCOVR solar wind + IMF feed'
  readonly channels = ['solar_wind.speed', 'solar_wind.density', 'imf.bz', 'imf.by', 'imf.bx', 'imf.bt']
  readonly rateLimitMs = 500

  constructor(private shared: SharedMockState) {}

  async poll(now: number, ctx: { tick: number; mode: 'mock' | 'replay' }): Promise<AdapterPollResult> {
    const rng = this.shared.rng
    const speed = clamp(612 + speedBump(ctx.tick) + gaussian(rng) * 9, 380, 950)
    const density = clamp(4.2 + gaussian(rng) * 0.35, 1, 30)
    const bz = clamp(-8.4 + gaussian(rng) * 0.9 - (speedBump(ctx.tick) > 0 ? 1.5 : 0), -24, 8)
    const by = clamp(2.1 + gaussian(rng) * 0.4, -20, 20)
    const bx = clamp(-1.05 + gaussian(rng) * 0.4, -20, 20)
    const bt = Math.sqrt(bx * bx + by * by + bz * bz)
    this.updateSat('DSCOVR', 180 + Math.abs(gaussian(rng)) * 35, 42 + gaussian(rng) * 0.8, now)
    return {
      samples: [
        { channel: 'solar_wind.speed', value: round(speed, 1) },
        { channel: 'solar_wind.density', value: round(density, 2) },
        { channel: 'imf.bz', value: round(bz, 2) },
        { channel: 'imf.by', value: round(by, 2) },
        { channel: 'imf.bx', value: round(bx, 2) },
        { channel: 'imf.bt', value: round(bt, 2) },
      ],
    }
  }

  private updateSat(id: string, latency: number, thermal: number, now: number): void {
    const sat = this.shared.sats.find((s) => s.id === id)
    if (!sat) return
    sat.latency = round(latency, 0)
    sat.thermal = round(thermal, 1)
    sat.lastUpdateAt = now
  }
}

class HealthOnlyAdapter implements TelemetryAdapter {
  readonly channels: string[] = []
  readonly rateLimitMs = 1000

  constructor(
    readonly id: string,
    readonly name: string,
    private satId: string,
    private baseLatency: number,
    private baseThermal: number,
    private shared: SharedMockState,
  ) {}

  async poll(now: number): Promise<AdapterPollResult> {
    const rng = this.shared.rng
    const sat = this.shared.sats.find((s) => s.id === this.satId)
    if (sat) {
      sat.latency = round(clamp(this.baseLatency + gaussian(rng) * 30, 40, 2000), 0)
      sat.thermal = round(clamp(this.baseThermal + gaussian(rng) * 0.9, 10, 120), 1)
      sat.lastUpdateAt = now
    }
    return { samples: [] }
  }
}

class GoesMockAdapter implements TelemetryAdapter {
  readonly id = 'goes-16'
  readonly name = 'GOES-16 X-ray flux feed'
  readonly channels = ['goes.xray_flux']
  readonly rateLimitMs = 500

  constructor(private shared: SharedMockState) {}

  async poll(now: number, ctx: { tick: number; mode: 'mock' | 'replay' }): Promise<AdapterPollResult> {
    const rng = this.shared.rng
    const flux = Math.max(1e-9, xrayFlux(ctx.tick) * (1 + gaussian(rng) * 0.02))
    const sat = this.shared.sats.find((s) => s.id === 'GOES-16')
    if (sat) {
      sat.latency = round(clamp(150 + Math.abs(gaussian(rng)) * 25, 40, 2000), 0)
      sat.thermal = round(clamp(39 + gaussian(rng) * 0.7, 10, 120), 1)
      sat.lastUpdateAt = now
    }
    return { samples: [{ channel: 'goes.xray_flux', value: Number(flux.toPrecision(4)), payload: { class: xrayClass(flux) } }] }
  }
}

class GroundMagnetometerAdapter implements TelemetryAdapter {
  readonly id = 'ground-magnetometers'
  readonly name = 'Ground magnetometer network (Kp / SML)'
  readonly channels = ['kp.index']
  readonly rateLimitMs = 1000

  constructor(private shared: SharedMockState) {}

  async poll(_now: number, ctx: { tick: number; mode: 'mock' | 'replay' }): Promise<AdapterPollResult> {
    const rng = this.shared.rng
    const kp = clamp(5.2 + speedBump(ctx.tick) / 500 + gaussian(rng) * 0.12, 0, 9)
    return {
      samples: [
        {
          channel: 'kp.index',
          value: round(kp, 2),
          payload: { sml: round(-420 - (kp - 5) * 120 + gaussian(rng) * 20, 0), rating: kp >= 5 ? 'storm-level' : 'active' },
        },
      ],
    }
  }
}

class AuroraNetworkAdapter implements TelemetryAdapter {
  readonly id = 'aurora-network'
  readonly name = 'Aurora camera network (ovals / keograms)'
  readonly channels = ['aurora.oval.activity']
  readonly rateLimitMs = 1000

  constructor(private shared: SharedMockState) {}

  async poll(_now: number, ctx: { tick: number; mode: 'mock' | 'replay' }): Promise<AdapterPollResult> {
    const rng = this.shared.rng
    const activity = clamp(0.62 + speedBump(ctx.tick) / 900 + gaussian(rng) * 0.03, 0, 1)
    return {
      samples: [
        {
          channel: 'aurora.oval.activity',
          value: round(activity, 3),
          payload: { ovalLatitude: round(64 - (activity - 0.5) * 14, 1), keogramUpdatedAt: Date.now() },
        },
      ],
    }
  }
}

export function createMockAdapters(): { adapters: TelemetryAdapter[]; shared: SharedMockState } {
  const rng = makeRandom()
  const shared: SharedMockState = {
    rng,
    sats: [
      { id: 'DSCOVR', name: 'DSCOVR', adapterId: 'dscovr', latency: 180, thermal: 42, lastUpdateAt: null },
      { id: 'SOHO', name: 'SOHO', adapterId: 'soho', latency: 240, thermal: 48, lastUpdateAt: null },
      { id: 'ACE', name: 'ACE', adapterId: 'ace', latency: 310, thermal: 55, lastUpdateAt: null },
      { id: 'GOES-16', name: 'GOES-16', adapterId: 'goes-16', latency: 150, thermal: 39, lastUpdateAt: null },
    ],
  }
  const adapters: TelemetryAdapter[] = [
    new DscovrMockAdapter(shared),
    new HealthOnlyAdapter('soho', 'SOHO telemetry feed', 'SOHO', 240, 48, shared),
    new HealthOnlyAdapter('ace', 'ACE telemetry feed', 'ACE', 310, 55, shared),
    new GoesMockAdapter(shared),
    new GroundMagnetometerAdapter(shared),
    new AuroraNetworkAdapter(shared),
  ]
  return { adapters, shared }
}

interface ReplayLine {
  frame: number
  channel: string
  value: number
  payload?: unknown
}

interface ReplayFrame {
  frame: number
  samples: Array<{ channel: string; value: number; payload?: unknown }>
}

export class ReplayAdapter implements TelemetryAdapter {
  readonly id = 'replay'
  readonly name = 'Offline replay source'
  readonly channels: string[]
  readonly rateLimitMs = 0
  private frames: ReplayFrame[]
  private cursor = 0

  constructor(file: string) {
    this.frames = loadReplayFrames(file)
    this.channels = [...new Set(this.frames.flatMap((f) => f.samples.map((s) => s.channel)))]
  }

  get frameCount(): number {
    return this.frames.length
  }

  reset(): void {
    this.cursor = 0
  }

  async poll(_now: number, _ctx: { tick: number; mode: 'mock' | 'replay' }): Promise<AdapterPollResult> {
    if (this.frames.length === 0) return { samples: [] }
    const frame = this.frames[this.cursor % this.frames.length]
    this.cursor = (this.cursor + 1) % this.frames.length
    return { samples: frame.samples }
  }
}

function loadReplayFrames(file: string): ReplayFrame[] {
  if (!fs.existsSync(file)) return []
  const frames = new Map<number, ReplayFrame>()
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.trim().length > 0)
  for (const line of lines) {
    try {
      const rec = JSON.parse(line) as ReplayLine
      if (typeof rec.frame !== 'number' || typeof rec.channel !== 'string' || typeof rec.value !== 'number') continue
      const f = frames.get(rec.frame) ?? { frame: rec.frame, samples: [] }
      f.samples.push({ channel: rec.channel, value: rec.value, ...(rec.payload !== undefined ? { payload: rec.payload } : {}) })
      frames.set(rec.frame, f)
    } catch {
      /* skip malformed line */
    }
  }
  return [...frames.values()].sort((a, b) => a.frame - b.frame)
}

import { randomUUID } from 'node:crypto'

export class HttpError extends Error {
  status: number
  code: string
  details?: unknown
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

export function newId(prefix: string): string {
  return `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 12)}`
}

export function nowIso(): string {
  return new Date().toISOString()
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function round(value: number, digits = 2): number {
  const f = 10 ** digits
  return Math.round(value * f) / f
}

export function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-clamp(z, -30, 30)))
}

export function timeLabel(date: Date = new Date()): string {
  return date.toISOString().slice(11, 19)
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function log(level: 'debug' | 'info' | 'warn' | 'error', msg: string, fields: Record<string, unknown> = {}) {
  const line = JSON.stringify({ ts: nowIso(), level, msg, ...fields })
  if (level === 'error') console.error(line)
  else if (level === 'warn') console.warn(line)
  else console.log(line)
}

export function parseDurationMs(raw: string | null | undefined, fallbackMs: number): number {
  if (!raw) return fallbackMs
  const m = /^(\d+)\s*(ms|s|m|h|d)$/i.exec(raw.trim())
  if (!m) return fallbackMs
  const n = Number(m[1])
  const unit = m[2].toLowerCase()
  const mult: Record<string, number> = { ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }
  return n * (mult[unit] ?? 1)
}

import type { ConfigValue } from '../types'

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function num(value: ConfigValue | undefined, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : fallback
}

/** GOES X-ray class from log10 flux, e.g. -4.62 -> "M2.4". */
export function fluxClass(logFlux: number): string {
  const safe = clamp(logFlux, -8, -2.999)
  const letters = ['A', 'B', 'C', 'M', 'X']
  const index = clamp(Math.floor(safe + 8), 0, 4)
  const mantissa = Math.pow(10, safe - Math.floor(safe))
  return `${letters[index]}${mantissa.toFixed(1)}`
}

export function nowTime(): string {
  return new Date().toLocaleTimeString('en-GB', { hour12: false })
}

export function formatSigned(value: number, digits = 1): string {
  return `${value >= 0 ? '+' : ''}${value.toFixed(digits)}`
}

export function timeFromFraction(fraction: number, totalHours = 24): string {
  const minutes = Math.round(fraction * totalHours * 60)
  const hh = Math.floor(minutes / 60) % 24
  const mm = minutes % 60
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
}

import { useId } from 'react'
import { clamp, num } from '../../lib/format'
import type { WidgetProps } from '../../types'
import { areaPath, describeArc, linePath } from './chart'

export function SolarWindWidget({ data, config }: WidgetProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const unit = config.unit === 'mph' ? 'mph' : 'km/s'
  const factor = unit === 'mph' ? 2.23694 : 1
  const showGauge = config.showGauge !== false
  const showThreshold = config.showThreshold !== false
  const thresholdKm = num(config.signalThreshold, 600)

  const speed = data.windSpeed * factor
  const history = data.windHistory.map((value) => value * factor)
  const reference = data.windHistory[Math.max(0, data.windHistory.length - 8)] || data.windSpeed
  const trend = ((data.windSpeed - reference) / reference) * 100
  const above = data.windSpeed >= thresholdKm

  const minSpeed = Math.min(...history)
  const maxSpeed = Math.max(...history)

  const W = 560
  const H = 172
  const left = 42
  const right = 10
  const top = 10
  const bottom = 22
  const plotW = W - left - right
  const plotH = H - top - bottom
  const minKm = 400
  const maxKm = clamp(Math.ceil((thresholdKm + 20) / 100) * 100, 800, 900)
  const domainMin = minKm * factor
  const domainMax = maxKm * factor
  const ticks = [400, 500, 600, 700, 800, 900].filter((tick) => tick <= maxKm)
  const yFor = (value: number) =>
    top + plotH - ((value - domainMin) / (domainMax - domainMin)) * plotH
  const thresholdVisible = showThreshold && thresholdKm >= minKm && thresholdKm <= maxKm
  const lastY = yFor(data.windSpeed * factor)
  const gaugeFrac = clamp((data.windSpeed - 300) / 600, 0, 1)

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[10px] uppercase tracking-wider text-slate-500">Real-time</div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-[34px] leading-none font-semibold tabular-nums text-slate-50">
              {Math.round(speed)}
            </span>
            <span className="text-sm text-slate-400">{unit}</span>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span
              className={`pill ${
                trend >= 0
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
              }`}
            >
              {trend >= 0 ? '↗' : '↘'} {trend >= 0 ? '+' : ''}
              {trend.toFixed(1)}%
            </span>
            <span className="text-[11px] text-slate-500">G2-class storm trend</span>
            {above && (
              <span className="pill border-amber-500/40 bg-amber-500/10 text-amber-300">
                Above threshold
              </span>
            )}
          </div>
        </div>

        {showGauge && (
          <div className="shrink-0 text-center">
            <svg
              viewBox="0 0 112 64"
              className="h-auto w-[104px]"
              role="img"
              aria-label="Speed meter"
            >
              <path
                d={describeArc(56, 56, 40, 180, 0)}
                fill="none"
                stroke="#1e293b"
                strokeWidth="8"
                strokeLinecap="round"
              />
              {gaugeFrac > 0.01 && (
                <path
                  d={describeArc(56, 56, 40, 180, 180 - gaugeFrac * 180)}
                  fill="none"
                  stroke="#22d3ee"
                  strokeWidth="8"
                  strokeLinecap="round"
                />
              )}
              <text x="56" y="50" textAnchor="middle" fontSize="11" fill="#94a3b8">
                {Math.round(gaugeFrac * 100)}%
              </text>
            </svg>
            <div className="text-[10px] text-slate-500">Speed meter</div>
          </div>
        )}
      </div>

      <div className="mt-2 flex flex-1 items-center">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-auto w-full"
          role="img"
          aria-label={`Solar wind speed history in ${unit}`}
        >
          <defs>
            <linearGradient id={`wind-fill-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.32" />
              <stop offset="100%" stopColor="#22d3ee" stopOpacity="0" />
            </linearGradient>
          </defs>

          {ticks.map((tick) => {
            const value = tick * factor
            const y = yFor(value)
            return (
              <g key={tick}>
                <line
                  x1={left}
                  x2={W - right}
                  y1={y}
                  y2={y}
                  stroke="#1e293b"
                  strokeWidth="1"
                  strokeDasharray="3 4"
                />
                <text x={left - 6} y={y + 3} textAnchor="end" fontSize="9" fill="#64748b">
                  {Math.round(value)}
                </text>
              </g>
            )
          })}

          {thresholdVisible && (
            <g>
              <line
                x1={left}
                x2={W - right}
                y1={yFor(thresholdKm * factor)}
                y2={yFor(thresholdKm * factor)}
                stroke="#fbbf24"
                strokeWidth="1.2"
                strokeDasharray="5 4"
                opacity="0.85"
              />
              <text
                x={W - right}
                y={yFor(thresholdKm * factor) - 4}
                textAnchor="end"
                fontSize="9"
                fill="#fbbf24"
              >
                Threshold {Math.round(thresholdKm * factor)} {unit}
              </text>
            </g>
          )}

          <path
            d={areaPath(history, left, top, plotW, plotH, domainMin, domainMax)}
            fill={`url(#wind-fill-${uid})`}
          />
          <path
            d={linePath(history, left, top, plotW, plotH, domainMin, domainMax)}
            fill="none"
            stroke="#22d3ee"
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          <circle cx={left + plotW} cy={lastY} r="4.5" fill="#22d3ee" opacity="0.25" />
          <circle cx={left + plotW} cy={lastY} r="2.4" fill="#a5f3fc" />
        </svg>
      </div>

      <div className="mt-1 flex items-center justify-between text-[11px] tabular-nums text-slate-500">
        <span>
          Min: {Math.round(minSpeed)} {unit}
        </span>
        <span>
          Max: {Math.round(maxSpeed)} {unit}
        </span>
      </div>
    </div>
  )
}

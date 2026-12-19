import { useId, useState } from 'react'
import { clamp, fluxClass, num, timeFromFraction } from '../../lib/format'
import type { WidgetProps } from '../../types'
import { areaPath, linePath } from './chart'

const Y_MIN = -7.9
const Y_MAX = -3.3

export function XrayFluxWidget({ data, config }: WidgetProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const showPeak = config.showPeak !== false
  const showThreshold = config.showThreshold !== false
  const windowKey = typeof config.timeWindow === 'string' ? config.timeWindow : '24h'
  const fraction = windowKey === '6h' ? 0.25 : windowKey === '12h' ? 0.5 : 1
  const hours = windowKey === '6h' ? 6 : windowKey === '12h' ? 12 : 24
  const threshold = num(config.flareThreshold, -4.5)

  const count = Math.max(8, Math.round(data.xray.length * fraction))
  const series = data.xray.slice(-count)
  const [scrub, setScrub] = useState(0.72)

  const W = 560
  const H = 190
  const left = 30
  const right = 14
  const top = 14
  const bottom = 24
  const plotW = W - left - right
  const plotH = H - top - bottom

  const yFor = (value: number) =>
    top + ((Y_MAX - clamp(value, Y_MIN, Y_MAX)) / (Y_MAX - Y_MIN)) * plotH
  const xFor = (index: number) =>
    left + (count <= 1 ? plotW / 2 : (index / (count - 1)) * plotW)

  const tickLabels = [
    { label: 'X', value: -3.6 },
    { label: 'M', value: -4.5 },
    { label: 'C', value: -5.5 },
    { label: 'B', value: -6.5 },
    { label: 'A', value: -7.5 },
  ]
  const boundaries = [-7, -6, -5, -4]

  let peakIndex = 0
  series.forEach((value, index) => {
    if (value > series[peakIndex]) peakIndex = index
  })
  const peakValue = series[peakIndex] ?? -6
  const peakX = xFor(peakIndex)
  const peakY = yFor(peakValue)
  const peakPillX = clamp(peakX - 23, left, W - right - 46)

  const scrubIndex = Math.round(scrub * (count - 1))
  const scrubValue = series[scrubIndex] ?? peakValue
  const scrubX = xFor(scrubIndex)
  const scrubY = yFor(scrubValue)

  const thresholdVisible = showThreshold && threshold > Y_MIN && threshold < Y_MAX

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-1 flex items-center justify-between text-[10px] text-slate-500">
        <span>Flare flux</span>
        {showPeak && (
          <span>
            Peak <span className="font-medium text-amber-300">{fluxClass(peakValue)}</span>
          </span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full"
        role="img"
        aria-label="GOES X-ray flux over time"
      >
        <defs>
          <linearGradient id={`xray-fill-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#fbbf24" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#fbbf24" stopOpacity="0" />
          </linearGradient>
        </defs>

        {boundaries.map((boundary) => (
          <line
            key={boundary}
            x1={left}
            x2={W - right}
            y1={yFor(boundary)}
            y2={yFor(boundary)}
            stroke="#1e293b"
            strokeWidth="1"
            strokeDasharray="3 5"
          />
        ))}

        {tickLabels.map((tick) => (
          <text
            key={tick.label}
            x={left - 6}
            y={yFor(tick.value) + 3}
            textAnchor="end"
            fontSize="9"
            fill="#64748b"
          >
            {tick.label}
          </text>
        ))}

        {thresholdVisible && (
          <g>
            <line
              x1={left}
              x2={W - right}
              y1={yFor(threshold)}
              y2={yFor(threshold)}
              stroke="#fb7185"
              strokeWidth="1.2"
              strokeDasharray="5 4"
              opacity="0.75"
            />
            <text
              x={W - right}
              y={yFor(threshold) - 4}
              textAnchor="end"
              fontSize="9"
              fill="#fda4af"
            >
              Threshold {fluxClass(threshold)}
            </text>
          </g>
        )}

        <path
          d={areaPath(series, left, top, plotW, plotH, Y_MIN, Y_MAX)}
          fill={`url(#xray-fill-${uid})`}
        />
        <path
          d={linePath(series, left, top, plotW, plotH, Y_MIN, Y_MAX)}
          fill="none"
          stroke="#fbbf24"
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {showPeak && (
          <g>
            <line
              x1={peakX}
              x2={peakX}
              y1={peakY}
              y2={top + plotH}
              stroke="#fbbf24"
              strokeWidth="1"
              strokeDasharray="3 3"
              opacity="0.4"
            />
            <circle cx={peakX} cy={peakY} r="3.4" fill="#fde68a" />
            <rect
              x={peakPillX}
              y={Math.max(top, peakY - 28)}
              width="46"
              height="18"
              rx="4"
              fill="#f59e0b"
            />
            <text
              x={peakPillX + 23}
              y={Math.max(top, peakY - 28) + 12.5}
              textAnchor="middle"
              fontSize="11"
              fontWeight="700"
              fill="#0b1320"
            >
              {fluxClass(peakValue)}
            </text>
          </g>
        )}

        <line
          x1={scrubX}
          x2={scrubX}
          y1={top}
          y2={top + plotH}
          stroke="#97a7bd"
          strokeWidth="1"
          opacity="0.4"
        />
        <circle cx={scrubX} cy={scrubY} r="3.2" fill="#fde68a" stroke="#0b1320" strokeWidth="1.5" />

        {Array.from({ length: 7 }, (_, index) => {
          const frac = index / 6
          const x = left + frac * plotW
          return (
            <text
              key={index}
              x={x}
              y={H - 7}
              textAnchor={index === 0 ? 'start' : index === 6 ? 'end' : 'middle'}
              fontSize="8.5"
              fill="#64748b"
            >
              {timeFromFraction(frac, hours)}
            </text>
          )
        })}
      </svg>

      <div className="mt-2">
        <input
          type="range"
          className="range"
          min={0}
          max={1}
          step={0.01}
          value={scrub}
          aria-label="X-ray timeline"
          onChange={(event) => setScrub(Number(event.target.value))}
        />
        <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500">
          <span>Timeline · last {windowKey}</span>
          <span className="tabular-nums text-slate-300">
            {timeFromFraction(scrub, hours)} · {fluxClass(scrubValue)}
          </span>
        </div>
      </div>
    </div>
  )
}

import { useId } from 'react'
import { clamp, formatSigned, num } from '../../lib/format'
import type { WidgetProps } from '../../types'
import { describeArc, linePath, polarPoint } from './chart'

const GAUGE_MIN = -20
const GAUGE_MAX = 20

const zones = [
  { from: -20, to: -10, color: '#fb7185' },
  { from: -10, to: 0, color: '#fbbf24' },
  { from: 0, to: 10, color: '#38bdf8' },
  { from: 10, to: 20, color: '#34d399' },
]

export function ImfBzWidget({ data, config }: WidgetProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const showSparkline = config.showSparkline !== false
  const showComponents = config.showComponents !== false
  const threshold = num(config.bzThreshold, -10)
  const warning = data.bz <= threshold

  const cx = 128
  const cy = 122
  const r = 92
  const angleFor = (value: number) =>
    180 - ((clamp(value, GAUGE_MIN, GAUGE_MAX) - GAUGE_MIN) / (GAUGE_MAX - GAUGE_MIN)) * 180
  const needleDeg = angleFor(data.bz)
  const [nx, ny] = polarPoint(cx, cy, r - 26, needleDeg)
  const thresholdDeg = angleFor(threshold)
  const [t1x, t1y] = polarPoint(cx, cy, r - 12, thresholdDeg)
  const [t2x, t2y] = polarPoint(cx, cy, r + 8, thresholdDeg)

  const sparkMin = Math.min(...data.bzHistory) - 1
  const sparkMax = Math.max(...data.bzHistory) + 1
  const clockAngle = ((Math.atan2(data.by, data.bx) * 180) / Math.PI + 360) % 360

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-start gap-2">
        <svg
          viewBox="0 0 256 178"
          className="h-auto min-w-0 flex-1"
          role="img"
          aria-label={`Bz gauge, current value ${data.bz.toFixed(1)} nanotesla`}
        >
          <g fill="none" strokeWidth="9" strokeLinecap="butt">
            {zones.map((zone) => (
              <path
                key={zone.from}
                d={describeArc(cx, cy, r, angleFor(zone.from), angleFor(zone.to))}
                stroke={zone.color}
                opacity="0.82"
              />
            ))}
          </g>

          <line
            x1={t1x}
            y1={t1y}
            x2={t2x}
            y2={t2y}
            stroke="#f8fafc"
            strokeWidth="2"
            opacity="0.8"
          />

          <line
            x1={cx}
            y1={cy}
            x2={nx}
            y2={ny}
            stroke="#f1f5f9"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
          <circle cx={cx} cy={cy} r="5.5" fill="#f1f5f9" />
          <circle cx={cx} cy={cy} r="2.2" fill="#0b1320" />

          <text x={cx - r} y={cy + 18} textAnchor="middle" fontSize="9" fill="#64748b">
            -20
          </text>
          <text x={cx} y={cy - r - 10} textAnchor="middle" fontSize="9" fill="#64748b">
            0
          </text>
          <text x={cx + r} y={cy + 18} textAnchor="middle" fontSize="9" fill="#64748b">
            +20
          </text>

          <text
            x={cx}
            y="168"
            textAnchor="middle"
            fontSize="27"
            fontWeight="600"
            fill={warning ? '#fcd34d' : '#f8fafc'}
          >
            {data.bz.toFixed(1)}
            <tspan fontSize="10" fontWeight="400" fill="#64748b" dx="3">
              nT
            </tspan>
          </text>
        </svg>

        {showSparkline && (
          <div className="w-24 shrink-0 pt-1">
            <div className="rounded-md border border-slate-800/80 bg-slate-900/40 p-1.5">
              <svg
                viewBox="0 0 96 38"
                className="h-auto w-full"
                role="img"
                aria-label="Bz history sparkline"
              >
                <path
                  d={linePath(data.bzHistory, 2, 2, 92, 34, sparkMin, sparkMax)}
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth="1.6"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                <circle
                  cx="94"
                  cy={2 + 34 - ((data.bz - sparkMin) / (sparkMax - sparkMin)) * 34}
                  r="2.2"
                  fill="#fbbf24"
                />
              </svg>
            </div>
            <div className="mt-1 flex items-center justify-between text-[9px] text-slate-500">
              <span>Bz trend</span>
              <span className="tabular-nums">{formatSigned(data.bz)}</span>
            </div>
          </div>
        )}
      </div>

      <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
        {warning ? (
          <span className="pill border-rose-500/40 bg-rose-500/10 text-[10px] text-rose-200">
            <span aria-hidden="true">▲</span>
            Threshold Warning: {formatSigned(threshold)} nT
          </span>
        ) : (
          <span className="pill border-emerald-500/30 bg-emerald-500/10 text-[10px] text-emerald-300">
            Bz above threshold ({formatSigned(threshold)} nT)
          </span>
        )}
      </div>

      {showComponents && (
        <div className="mt-2.5 grid grid-cols-4 gap-1.5">
          {[
            { label: 'Clock', value: `${clockAngle.toFixed(0)}°`, tone: 'text-slate-200' },
            { label: 'Bx', value: formatSigned(data.bx), tone: data.bx < 0 ? 'text-amber-300' : 'text-cyan-300' },
            { label: 'By', value: formatSigned(data.by), tone: data.by < 0 ? 'text-amber-300' : 'text-cyan-300' },
            { label: 'Bz', value: formatSigned(data.bz), tone: data.bz < 0 ? 'text-amber-300' : 'text-cyan-300' },
          ].map((item) => (
            <div
              key={item.label}
              className="rounded-md border border-slate-800/70 bg-slate-900/40 px-1.5 py-1.5"
            >
              <div className="text-[9px] uppercase tracking-wide text-slate-500">{item.label}</div>
              <div className={`text-[11px] font-medium tabular-nums ${item.tone}`}>
                {item.value}
                {item.label !== 'Clock' && <span className="ml-0.5 text-[8px] font-normal text-slate-500">nT</span>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

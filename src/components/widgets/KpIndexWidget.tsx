import { num } from '../../lib/format'
import type { WidgetProps } from '../../types'

const MAX_KP = 9

export function KpIndexWidget({ data, config }: WidgetProps) {
  const showBars = config.showBars !== false
  const showForecast = config.showForecast !== false
  const threshold = num(config.stormThreshold, 5)
  const kp = data.kp
  const bars = data.kpHistory
  const previous = bars.length > 1 ? bars[bars.length - 2] : kp
  const delta = kp - previous

  const rating =
    kp >= 7
      ? { text: 'strong storm', cls: 'border-rose-500/40 bg-rose-500/15 text-rose-300' }
      : kp >= 6
        ? { text: 'G2 storm', cls: 'border-rose-500/30 bg-rose-500/10 text-rose-300' }
        : kp >= 5
          ? { text: 'G1 storm', cls: 'border-orange-500/30 bg-orange-500/10 text-orange-300' }
          : kp >= 4
            ? { text: 'active', cls: 'border-amber-500/30 bg-amber-500/10 text-amber-300' }
            : { text: 'quiet', cls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' }

  const forecast =
    delta > 0.05 ? 'increasing' : delta < -0.05 ? 'decreasing' : 'steady'

  const W = 300
  const H = 140
  const left = 22
  const right = 6
  const top = 8
  const bottom = 22
  const plotW = W - left - right
  const plotH = H - top - bottom
  const yFor = (value: number) => top + plotH - (Math.min(value, MAX_KP) / MAX_KP) * plotH
  const step = plotW / Math.max(bars.length, 1)
  const barW = Math.min(16, step * 0.56)

  const barColor = (value: number) => {
    if (value >= Math.max(threshold, 6)) return '#fb7185'
    if (value >= threshold) return '#fb923c'
    if (value >= 4) return '#fbbf24'
    if (value >= 3) return '#34d399'
    return '#22d3ee'
  }

  return (
    <div className="flex min-h-0 flex-1 flex-wrap items-start gap-x-4 gap-y-3">
      {showBars && (
        <div className="min-w-[150px] flex-1">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="h-auto w-full"
            role="img"
            aria-label="Kp index history bars"
          >
            {[0, 3, 6, 9].map((tick) => (
              <g key={tick}>
                <line
                  x1={left}
                  x2={W - right}
                  y1={yFor(tick)}
                  y2={yFor(tick)}
                  stroke="#1e293b"
                  strokeWidth="1"
                  strokeDasharray="3 4"
                />
                <text x={left - 5} y={yFor(tick) + 3} textAnchor="end" fontSize="8" fill="#64748b">
                  {tick}
                </text>
              </g>
            ))}

            <line
              x1={left}
              x2={W - right}
              y1={yFor(threshold)}
              y2={yFor(threshold)}
              stroke="#fbbf24"
              strokeWidth="1"
              strokeDasharray="4 3"
              opacity="0.6"
            />
            <text
              x={W - right}
              y={yFor(threshold) - 3}
              textAnchor="end"
              fontSize="8"
              fill="#fbbf24"
              opacity="0.85"
            >
              Kp {threshold.toFixed(1)}
            </text>

            {bars.map((value, index) => {
              const isLast = index === bars.length - 1
              const height = Math.max(2, (Math.min(value, MAX_KP) / MAX_KP) * plotH)
              const x = left + index * step + (step - barW) / 2
              return (
                <g key={index}>
                  <rect
                    x={x}
                    y={top + plotH - height}
                    width={barW}
                    height={height}
                    rx="2"
                    fill={barColor(value)}
                    opacity={isLast ? 1 : 0.72}
                  />
                  {isLast && (
                    <rect
                      x={x - 1}
                      y={top + plotH - height - 1}
                      width={barW + 2}
                      height={height + 1}
                      rx="2.5"
                      fill="none"
                      stroke="#f8fafc"
                      strokeWidth="1"
                      opacity="0.45"
                    />
                  )}
                </g>
              )
            })}

            {bars.map((_, index) => {
              const isLast = index === bars.length - 1
              if (!isLast && index % 3 !== 0) return null
              const hoursAgo = (bars.length - 1 - index) * 2
              const label = isLast ? 'Now' : `-${hoursAgo}h`
              const x = left + index * step + step / 2
              return (
                <text
                  key={`label-${index}`}
                  x={x}
                  y={H - 6}
                  textAnchor="middle"
                  fontSize="8"
                  fill={isLast ? '#a5f3fc' : '#64748b'}
                >
                  {label}
                </text>
              )
            })}
          </svg>
        </div>
      )}

      <div className="min-w-[104px] flex-1">
        <div className="text-[9px] uppercase tracking-wider text-slate-500">Current Rating</div>
        <div className="mt-0.5 text-2xl font-semibold tabular-nums text-slate-50">
          Kp {kp.toFixed(1)}
        </div>
        <span className={`pill mt-1.5 ${rating.cls}`}>{rating.text}</span>

        {showForecast && (
          <div className="mt-3">
            <div className="text-[9px] uppercase tracking-wider text-slate-500">Trend Forecast</div>
            <span
              className={`pill mt-1 ${
                forecast === 'increasing'
                  ? 'border-orange-500/30 bg-orange-500/10 text-orange-300'
                  : forecast === 'decreasing'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                    : 'border-slate-700 bg-slate-800/60 text-slate-300'
              }`}
            >
              {forecast === 'increasing' ? '↗' : forecast === 'decreasing' ? '↘' : '→'} {forecast}
            </span>
            <p className="mt-1.5 text-[10px] leading-snug text-slate-500">
              Activity is {forecast} over the next 3-hour interval.
            </p>
          </div>
        )}
      </div>
    </div>
  )
}

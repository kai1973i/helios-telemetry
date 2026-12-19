import { num } from '../../lib/format'
import type { WidgetProps } from '../../types'
import { Icon } from '../Icon'

export function SatHealthWidget({ data, config }: WidgetProps) {
  const showLatency = config.showLatency !== false
  const showThermal = config.showThermal !== false
  const latencyWarn = num(config.latencyWarn, 250)

  return (
    <div className="grid flex-1 grid-cols-2 content-start gap-2">
      {data.sats.map((sat) => {
        const latencyOk = sat.latency <= latencyWarn
        const thermalOk = sat.thermal >= 15 && sat.thermal <= 45
        const ok = latencyOk && thermalOk
        return (
          <div
            key={sat.id}
            className={`rounded-lg border bg-slate-900/50 p-2.5 ${
              ok ? 'border-slate-800' : 'border-amber-500/40'
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="truncate text-[11px] font-semibold tracking-wide text-slate-100">
                {sat.name}
              </span>
              <span
                title={ok ? 'Nominal' : 'Degraded'}
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                  ok ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.8)]' : 'bg-amber-400'
                }`}
              />
            </div>

            {showLatency && (
              <div className="mt-2 flex items-end justify-between gap-2">
                <div>
                  <div className="text-[9px] uppercase tracking-wide text-slate-500">Latency</div>
                  <div
                    className={`text-[13px] font-semibold tabular-nums ${
                      latencyOk ? 'text-emerald-300' : 'text-amber-300'
                    }`}
                  >
                    {sat.latency}{' '}
                    <span className="text-[9px] font-normal text-slate-500">ms</span>
                  </div>
                </div>
                <SignalBars ok={latencyOk} />
              </div>
            )}

            {showThermal && (
              <div className="mt-1.5 flex items-end justify-between gap-2">
                <div>
                  <div className="text-[9px] uppercase tracking-wide text-slate-500">Thermal</div>
                  <div
                    className={`text-[13px] font-semibold tabular-nums ${
                      thermalOk ? 'text-slate-200' : 'text-amber-300'
                    }`}
                  >
                    {sat.thermal.toFixed(1)}{' '}
                    <span className="text-[9px] font-normal text-slate-500">°C</span>
                  </div>
                </div>
                <Icon
                  name="thermometer"
                  className={`h-3.5 w-3.5 ${thermalOk ? 'text-emerald-400/80' : 'text-amber-300'}`}
                />
              </div>
            )}

            {!showLatency && !showThermal && (
              <div className="mt-2 text-[10px] text-slate-500">All metrics hidden in config.</div>
            )}
          </div>
        )
      })}
    </div>
  )
}

function SignalBars({ ok }: { ok: boolean }) {
  const heights = [4, 7, 10, 13]
  return (
    <svg viewBox="0 0 22 14" className="h-3.5 w-5 shrink-0" aria-hidden="true">
      {heights.map((height, index) => (
        <rect
          key={index}
          x={index * 5.5}
          y={14 - height}
          width="3.5"
          height={height}
          rx="1"
          fill={ok ? '#34d399' : index < 2 ? '#fbbf24' : '#334155'}
          opacity={ok ? 1 - index * 0.14 : 1}
        />
      ))}
    </svg>
  )
}

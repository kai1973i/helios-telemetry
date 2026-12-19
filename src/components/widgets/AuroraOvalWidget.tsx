import { useEffect, useId, useRef, useState, type PointerEvent } from 'react'
import { clamp, num } from '../../lib/format'
import type { WidgetProps } from '../../types'
import { Icon } from '../Icon'

const LAND_PATHS = [
  'M150 120 C165 100 200 95 215 110 C230 125 220 150 200 160 C175 172 150 155 145 138 Z',
  'M270 160 C300 150 325 170 322 195 C318 225 290 245 268 235 C250 225 250 180 270 160 Z',
  'M120 230 C140 215 170 225 175 250 C180 280 160 300 135 295 C115 288 105 255 120 230 Z',
  'M235 95 C250 85 270 92 270 105 C268 118 245 122 235 112 Z',
  'M225 300 C250 290 280 300 285 320 C280 340 250 345 230 335 C218 325 218 308 225 300 Z',
  'M255 225 C272 218 292 228 295 245 C292 262 270 268 256 256 C246 246 246 232 255 225 Z',
]

const CITIES = [
  { x: 132, y: 196, color: '#fbbf24' },
  { x: 174, y: 136, color: '#fbbf24' },
  { x: 240, y: 118, color: '#34d399' },
  { x: 300, y: 148, color: '#34d399' },
  { x: 324, y: 216, color: '#fbbf24' },
  { x: 284, y: 274, color: '#34d399' },
  { x: 190, y: 112, color: '#38bdf8' },
]

export function AuroraOvalWidget({ data, config }: WidgetProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const showGrid = config.showGrid !== false
  const showCities = config.showCities !== false
  const threshold = num(config.auroraThreshold, 5)
  const configOpacity = clamp(num(config.opacity, 0.85), 0.2, 1)

  const [opacity, setOpacity] = useState(configOpacity)
  const [zoom, setZoom] = useState(1)
  const [rotation, setRotation] = useState(-18)
  const [view, setView] = useState<'display' | 'overview'>('display')
  const dragRef = useRef<{ x: number; startRotation: number } | null>(null)

  useEffect(() => {
    setOpacity(configOpacity)
  }, [configOpacity])

  const ovalActive = data.kp >= threshold
  const ringOpacity = opacity * (ovalActive ? 1 : 0.5)

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = { x: event.clientX, startRotation: rotation }
  }
  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    if (!dragRef.current) return
    const dx = event.clientX - dragRef.current.x
    setRotation(dragRef.current.startRotation + dx * 0.45)
  }
  const endDrag = (event: PointerEvent<SVGSVGElement>) => {
    dragRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  return (
    <div className="relative flex min-h-[320px] flex-1 items-center justify-center">
      <svg
        viewBox="0 0 440 440"
        className="h-auto w-full max-w-[440px] cursor-grab touch-none select-none active:cursor-grabbing"
        role="img"
        aria-label="Aurora oval projection over the polar region. Drag to rotate."
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <defs>
          <radialGradient id={`ocean-${uid}`} cx="50%" cy="42%" r="65%">
            <stop offset="0%" stopColor="#0f2c42" />
            <stop offset="58%" stopColor="#081a2a" />
            <stop offset="100%" stopColor="#040b13" />
          </radialGradient>
          <clipPath id={`clip-${uid}`}>
            <circle cx="220" cy="220" r="190" />
          </clipPath>
          <filter id={`glow-${uid}`} x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="9" />
          </filter>
          <linearGradient id={`ring-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#6ee7b7" />
            <stop offset="50%" stopColor="#34d399" />
            <stop offset="100%" stopColor="#a3e635" />
          </linearGradient>
          <path id={`label-${uid}`} d="M 62,238 A 162,162 0 0 0 378,238" />
        </defs>

        <circle cx="220" cy="220" r="191" fill="none" stroke="#1e3a4f" strokeWidth="1.5" />

        <g clipPath={`url(#clip-${uid})`}>
          <circle cx="220" cy="220" r="190" fill={`url(#ocean-${uid})`} />

          <g transform={`translate(220 220) scale(${zoom}) rotate(${rotation}) translate(-220 -220)`}>
            <g fill="#143047" stroke="#1d4562" strokeWidth="1.2" opacity="0.95">
              {LAND_PATHS.map((d, index) => (
                <path key={index} d={d} />
              ))}
            </g>

            {showGrid && (
              <g fill="none" stroke="#38bdf8" strokeWidth="1" opacity="0.16">
                <circle cx="220" cy="220" r="45" />
                <circle cx="220" cy="220" r="90" />
                <circle cx="220" cy="220" r="135" />
                <circle cx="220" cy="220" r="180" />
                {Array.from({ length: 12 }, (_, index) => {
                  const a = (index * 30 * Math.PI) / 180
                  const dx = Math.cos(a) * 190
                  const dy = Math.sin(a) * 190
                  return (
                    <line
                      key={index}
                      x1={220 - dx}
                      y1={220 - dy}
                      x2={220 + dx}
                      y2={220 + dy}
                    />
                  )
                })}
              </g>
            )}

            {showCities &&
              CITIES.map((city, index) => (
                <g key={index}>
                  <circle cx={city.x} cy={city.y} r="4.5" fill={city.color} opacity="0.22" />
                  <circle cx={city.x} cy={city.y} r="1.8" fill={city.color} />
                </g>
              ))}
          </g>

          <g transform={`translate(220 220) scale(${zoom}) translate(-220 -220)`}>
            <g transform="rotate(-24 220 220)" opacity={ringOpacity}>
              <ellipse
                cx="226"
                cy="206"
                rx="140"
                ry="112"
                fill="none"
                stroke="#34d399"
                strokeWidth="18"
                filter={`url(#glow-${uid})`}
                className="aurora-pulse"
              />
              <ellipse
                cx="226"
                cy="206"
                rx="140"
                ry="112"
                fill="none"
                stroke={`url(#ring-${uid})`}
                strokeWidth="7"
                opacity="0.9"
              />
              <ellipse
                cx="226"
                cy="206"
                rx="131"
                ry="103"
                fill="none"
                stroke="#d1fae5"
                strokeWidth="1.3"
                opacity="0.75"
              />
            </g>
          </g>

          {showGrid && (
            <text fontSize="8.5" fill="#7dd3fc" opacity="0.55" letterSpacing="2.5">
              <textPath href={`#label-${uid}`} startOffset="50%" textAnchor="middle">
                GEOMAGNETIC LATITUDE
              </textPath>
            </text>
          )}
        </g>
      </svg>

      <div className="pointer-events-none absolute left-3 top-3 rounded-lg border border-slate-700/70 bg-slate-950/70 px-2.5 py-1.5 backdrop-blur">
        <div className="text-[11px] font-medium text-slate-100">Live Telemetry</div>
        <div className="text-[10px] text-slate-400">
          {view === 'display'
            ? 'Lovell: 28.7° 263.8°E'
            : `Overview · Kp ${data.kp.toFixed(1)} · ${ovalActive ? 'oval active' : 'below threshold'}`}
        </div>
      </div>

      <div className="absolute right-3 top-3 flex items-center gap-0.5 rounded-md border border-slate-700/70 bg-slate-950/70 p-0.5 text-[10px] backdrop-blur">
        {(['display', 'overview'] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            onClick={(event) => {
              event.stopPropagation()
              setView(mode)
            }}
            className={`rounded px-2 py-1 capitalize transition ${
              view === mode
                ? 'bg-cyan-500/20 text-cyan-200'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {mode}
          </button>
        ))}
      </div>

      <div className="absolute bottom-3 left-3 w-36 rounded-lg border border-slate-700/70 bg-slate-950/70 px-2.5 py-1.5 backdrop-blur">
        <div className="mb-1 flex items-center justify-between text-[10px] text-slate-400">
          <span>Opacity</span>
          <span className="tabular-nums">{Math.round(opacity * 100)}%</span>
        </div>
        <input
          type="range"
          className="range"
          min={0.2}
          max={1}
          step={0.05}
          value={opacity}
          aria-label="Aurora oval opacity"
          onClick={(event) => event.stopPropagation()}
          onChange={(event) => setOpacity(Number(event.target.value))}
        />
      </div>

      <div className="absolute bottom-3 right-3 flex flex-col overflow-hidden rounded-md border border-slate-700/70 bg-slate-950/70 text-slate-300 backdrop-blur">
        <button
          type="button"
          title="Zoom in"
          onClick={(event) => {
            event.stopPropagation()
            setZoom((z) => clamp(Number((z + 0.25).toFixed(2)), 1, 2.5))
          }}
          className="grid h-7 w-7 place-items-center border-b border-slate-800 transition hover:bg-slate-800 hover:text-cyan-200"
        >
          <Icon name="plus" className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Zoom out"
          onClick={(event) => {
            event.stopPropagation()
            setZoom((z) => clamp(Number((z - 0.25).toFixed(2)), 1, 2.5))
          }}
          className="grid h-7 w-7 place-items-center border-b border-slate-800 transition hover:bg-slate-800 hover:text-cyan-200"
        >
          <Icon name="minus" className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Reset zoom"
          onClick={(event) => {
            event.stopPropagation()
            setZoom(1)
          }}
          className="grid h-7 w-7 place-items-center text-[8px] tabular-nums transition hover:bg-slate-800 hover:text-cyan-200"
        >
          {Math.round(zoom * 100)}%
        </button>
      </div>
    </div>
  )
}

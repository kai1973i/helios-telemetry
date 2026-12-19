import { useEffect, useRef, useState } from 'react'
import type { ConfigValue, PluginMeta, SchemaField, WidgetConfig, WidgetInstance } from '../types'
import { Icon } from './Icon'

interface InspectorProps {
  open: boolean
  onToggle: () => void
  widget: WidgetInstance | null
  meta: PluginMeta | null
  canPersist?: boolean
  onApply: (config: WidgetConfig) => void
}

function sliderText(field: Extract<SchemaField, { kind: 'slider' }>, value: number): string {
  if (field.format) return field.format(value)
  const decimals = field.step < 1 ? (String(field.step).split('.')[1]?.length ?? 1) : 0
  return `${value.toFixed(decimals)}${field.unit ? ` ${field.unit}` : ''}`
}

export function Inspector({ open, onToggle, widget, meta, canPersist = true, onApply }: InspectorProps) {
  const [draft, setDraft] = useState<WidgetConfig>(() => (widget ? { ...widget.config } : {}))
  const [applied, setApplied] = useState(false)
  const timer = useRef<number | null>(null)
  const widgetId = widget?.id ?? null

  useEffect(() => {
    setDraft(widget ? { ...widget.config } : {})
    setApplied(false)
    // Only reset the draft when the selected widget changes, not on every tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [widgetId])

  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current)
    },
    [],
  )

  if (!open) {
    return (
      <aside className="flex w-full shrink-0 items-center gap-2 border-t border-slate-800/80 bg-[#0a111b] px-3 py-2 md:h-full md:w-10 md:flex-col md:border-l md:border-t-0 md:px-0 md:py-3">
        <button type="button" onClick={onToggle} title="Expand inspector" className="icon-btn">
          <Icon name="chevron-left" className="h-3.5 w-3.5" />
        </button>
        <Icon name="gear" className="h-4 w-4 text-slate-600" />
        <span className="text-[10px] uppercase tracking-[0.22em] text-slate-500 md:[writing-mode:vertical-rl]">
          Inspector
        </span>
      </aside>
    )
  }

  const setField = (key: string, value: ConfigValue) => {
    setDraft((prev) => ({ ...prev, [key]: value }))
    setApplied(false)
  }

  const apply = () => {
    if (!widget) return
    onApply({ ...draft })
    setApplied(true)
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setApplied(false), 1800)
  }

  return (
    <aside className="flex w-full shrink-0 flex-col border-t border-slate-800/80 bg-[#0a111b] md:h-full md:w-[290px] md:border-l md:border-t-0">
      <div className="flex items-start justify-between gap-2 border-b border-slate-800/80 px-3 py-3">
        <div className="min-w-0">
          <div className="text-[10px] uppercase tracking-wider text-slate-500">Plugin Config:</div>
          <div className="truncate text-xs font-semibold text-slate-100">
            {meta ? meta.name : 'No plugin selected'}
          </div>
        </div>
        <button type="button" onClick={onToggle} title="Collapse inspector" className="icon-btn">
          <Icon name="close" className="h-3.5 w-3.5" />
        </button>
      </div>

      {!widget || !meta ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-5 py-10 text-center">
          <span className="grid h-10 w-10 place-items-center rounded-full border border-slate-800 bg-slate-900/60">
            <Icon name="gear" className="h-4.5 w-4.5 text-slate-500" />
          </span>
          <p className="text-xs text-slate-400">Select a widget in the grid to configure it.</p>
          <p className="text-[11px] text-slate-500">
            Each plugin exposes its own settings: toggles, units, sliders and polling rate.
          </p>
        </div>
      ) : (
        <>
          <div className="panel-scroll min-h-0 flex-1 space-y-4 overflow-y-auto px-3 py-3">
            {meta.schema.map((field) => {
              if (field.kind === 'toggle') {
                const checked = Boolean(draft[field.key])
                return (
                  <div key={field.key} className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-200">{field.label}</div>
                      {field.help && <div className="mt-0.5 text-[10px] leading-snug text-slate-500">{field.help}</div>}
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={checked}
                      aria-label={field.label}
                      onClick={() => setField(field.key, !checked)}
                      className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition ${
                        checked ? 'bg-cyan-500' : 'bg-slate-700'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${
                          checked ? 'left-[18px]' : 'left-0.5'
                        }`}
                      />
                    </button>
                  </div>
                )
              }

              if (field.kind === 'segmented') {
                const current = String(draft[field.key] ?? field.options[0]?.value ?? '')
                return (
                  <div key={field.key}>
                    <span className="field-label">{field.label}</span>
                    <div className="grid auto-cols-fr grid-flow-col gap-1 rounded-md border border-slate-800 bg-slate-900/60 p-1">
                      {field.options.map((option) => {
                        const active = option.value === current
                        return (
                          <button
                            key={option.value}
                            type="button"
                            onClick={() => setField(field.key, option.value)}
                            className={`rounded px-2 py-1 text-[11px] font-medium transition ${
                              active
                                ? 'bg-cyan-500/20 text-cyan-200 shadow-[inset_0_0_0_1px_rgba(34,211,238,0.35)]'
                                : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
                            }`}
                          >
                            {option.label}
                          </button>
                        )
                      })}
                    </div>
                    {field.help && <div className="mt-1 text-[10px] text-slate-500">{field.help}</div>}
                  </div>
                )
              }

              if (field.kind === 'select') {
                const current = String(draft[field.key] ?? field.options[0]?.value ?? '')
                return (
                  <div key={field.key}>
                    <label className="field-label" htmlFor={`field-${field.key}`}>
                      {field.label}
                    </label>
                    <select
                      id={`field-${field.key}`}
                      value={current}
                      onChange={(event) => setField(field.key, event.target.value)}
                      className="dark-select"
                    >
                      {field.options.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                    {field.help && <div className="mt-1 text-[10px] text-slate-500">{field.help}</div>}
                  </div>
                )
              }

              const value = Number(draft[field.key] ?? field.min)
              return (
                <div key={field.key}>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label className="text-xs font-medium text-slate-200" htmlFor={`field-${field.key}`}>
                      {field.label}
                    </label>
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] tabular-nums text-slate-300">
                      {sliderText(field, value)}
                    </span>
                  </div>
                  <input
                    id={`field-${field.key}`}
                    type="range"
                    className="range"
                    min={field.min}
                    max={field.max}
                    step={field.step}
                    value={value}
                    onChange={(event) => setField(field.key, Number(event.target.value))}
                  />
                  {field.help && <div className="mt-1.5 text-[10px] leading-snug text-slate-500">{field.help}</div>}
                </div>
              )
            })}
          </div>

          <div className="space-y-2 border-t border-slate-800/80 px-3 py-3">
            {!canPersist && (
              <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1.5 text-[10px] leading-snug text-amber-200">
                No API token set. Changes cannot be saved until{' '}
                <code className="font-mono text-[10px] text-amber-100">VITE_API_TOKEN</code> is
                provided.
              </p>
            )}
            <button
              type="button"
              onClick={apply}
              disabled={!canPersist}
              title={canPersist ? 'Save configuration' : 'Set VITE_API_TOKEN to save settings'}
              className={`flex w-full items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition ${
                !canPersist
                  ? 'cursor-not-allowed bg-slate-700 text-slate-400'
                  : applied
                    ? 'bg-emerald-500 text-slate-950'
                    : 'bg-cyan-500 text-slate-950 hover:bg-cyan-400'
              }`}
            >
              {applied && canPersist ? (
                <>
                  <Icon name="check" className="h-3.5 w-3.5" strokeWidth={2.4} />
                  Widget Updated
                </>
              ) : (
                'Update Widget'
              )}
            </button>
            <p className="text-center text-[10px] text-slate-500">
              {canPersist
                ? 'Changes apply after pressing Update Widget.'
                : 'Read-only: set VITE_API_TOKEN to save settings.'}
            </p>
          </div>
        </>
      )}
    </aside>
  )
}

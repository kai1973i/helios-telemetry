import { useEffect, useState } from 'react'
import { num } from '../../lib/format'
import type { AlertEntry, AlertSeverity, WidgetProps } from '../../types'
import { Icon } from '../Icon'

const SEVERITY_STYLE: Record<AlertSeverity, string> = {
  alert: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
  warn: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  info: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300',
}

const SEVERITY_LABEL: Record<AlertSeverity, string> = {
  alert: 'Alert',
  warn: 'Warn',
  info: 'Info',
}

export function AlertLogWidget({ data, config, updateAlert, deleteAlert }: WidgetProps) {
  const severityFilter = String(config.severityFilter ?? 'all')
  const maxEntries = Math.max(1, Math.round(num(config.maxEntries, 4)))
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editText, setEditText] = useState('')

  const alerts = data.alerts
    .filter((entry) => severityFilter === 'all' || entry.severity === severityFilter)
    .slice(0, maxEntries)

  useEffect(() => {
    if (editingId && !data.alerts.some((entry) => entry.id === editingId)) {
      setEditingId(null)
    }
  }, [data.alerts, editingId])

  const startEdit = (entry: AlertEntry) => {
    setEditingId(entry.id)
    setEditText(entry.source)
  }

  const commit = () => {
    if (!editingId) return
    const text = editText.trim()
    if (text && updateAlert) updateAlert(editingId, text)
    setEditingId(null)
  }

  return (
    <ul className="panel-scroll -mx-1 min-h-0 flex-1 divide-y divide-slate-800/70 overflow-y-auto px-1">
      {alerts.map((entry) => {
        const editing = editingId === entry.id
        return (
          <li key={entry.id} className="flex items-start justify-between gap-2 py-2">
            <div className="min-w-0 flex-1">
              <div className="text-[10px] tabular-nums text-slate-500">{entry.time}</div>
              {editing ? (
                <input
                  autoFocus
                  value={editText}
                  aria-label="Edit alert text"
                  onChange={(event) => setEditText(event.target.value)}
                  onClick={(event) => event.stopPropagation()}
                  onBlur={commit}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') commit()
                    if (event.key === 'Escape') setEditingId(null)
                  }}
                  className="mt-1 w-full rounded border border-cyan-500/50 bg-slate-950 px-1.5 py-1 text-[11px] text-slate-100 outline-none"
                />
              ) : (
                <div className="truncate text-[11px] text-slate-200" title={entry.source}>
                  {entry.source}
                </div>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1 pt-0.5">
              <span className={`pill border ${SEVERITY_STYLE[entry.severity]}`}>
                {SEVERITY_LABEL[entry.severity]}
              </span>
              <button
                type="button"
                title={editing ? 'Save alert' : 'Edit alert'}
                onMouseDown={(event) => event.preventDefault()}
                onClick={(event) => {
                  event.stopPropagation()
                  if (editing) commit()
                  else startEdit(entry)
                }}
                className="icon-btn h-5 w-5"
              >
                <Icon name={editing ? 'check' : 'pencil'} className="h-3 w-3" />
              </button>
              <button
                type="button"
                title="Delete alert"
                onClick={(event) => {
                  event.stopPropagation()
                  deleteAlert?.(entry.id)
                }}
                className="icon-btn h-5 w-5 hover:text-rose-300"
              >
                <Icon name="trash" className="h-3 w-3" />
              </button>
            </div>
          </li>
        )
      })}
      {alerts.length === 0 && (
        <li className="py-6 text-center text-[11px] text-slate-500">
          No alerts match this filter.
        </li>
      )}
    </ul>
  )
}

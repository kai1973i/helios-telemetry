import { useState, type DragEvent, type ReactNode } from 'react'
import type { PluginMeta, WidgetInstance } from '../types'
import { Icon } from './Icon'

interface WidgetFrameProps {
  widget: WidgetInstance
  meta: PluginMeta
  selected: boolean
  customizable: boolean
  onSelect: () => void
  onOpenSettings: () => void
  onClose: () => void
  onDragStart: (event: DragEvent) => void
  onDragEnd: () => void
  onDragOver: (event: DragEvent) => void
  onDrop: (event: DragEvent) => void
  children: ReactNode
}

export function WidgetFrame({
  widget,
  meta,
  selected,
  customizable,
  onSelect,
  onOpenSettings,
  onClose,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
  children,
}: WidgetFrameProps) {
  const [over, setOver] = useState(false)

  return (
    <section
      onClick={onSelect}
      onDragOver={(event) => {
        if (customizable) setOver(true)
        onDragOver(event)
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={(event) => {
        setOver(false)
        onDrop(event)
      }}
      className={`relative flex min-w-0 flex-col overflow-hidden rounded-xl border bg-[#0b1320]/95 transition-[border-color,box-shadow] ${
        selected
          ? 'border-cyan-400/60 shadow-[0_0_0_1px_rgba(34,211,238,0.18),0_0_30px_-10px_rgba(34,211,238,0.45)]'
          : 'border-slate-800/90 hover:border-slate-700'
      } ${over ? 'ring-2 ring-cyan-400/60' : ''}`}
    >
      <header
        draggable={customizable}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        title={customizable ? 'Drag to reorder' : undefined}
        className={`flex items-center gap-2 border-b border-slate-800/80 bg-slate-900/40 px-3 py-2.5 ${
          customizable ? 'cursor-grab active:cursor-grabbing' : ''
        }`}
      >
        <Icon
          name="grip"
          className={`h-3.5 w-3.5 shrink-0 ${customizable ? 'text-slate-500' : 'text-slate-800'}`}
        />
        <span
          className={`grid h-6 w-6 shrink-0 place-items-center rounded-md border ${meta.iconWrap} ${meta.iconColor}`}
        >
          <Icon name={meta.icon} className="h-3.5 w-3.5" />
        </span>
        <h3 className="min-w-0 flex-1 truncate text-xs text-slate-400">
          <span className="text-slate-500">Plugin: </span>
          <span className="font-medium text-slate-100">{meta.name}</span>
        </h3>
        <span className="pill hidden border-slate-700/70 bg-slate-800/60 text-[9px] text-slate-400 sm:inline-flex">
          {meta.version}
        </span>
        <button
          type="button"
          title="Configure widget"
          onClick={(event) => {
            event.stopPropagation()
            onOpenSettings()
          }}
          className="icon-btn"
        >
          <Icon name="gear" className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Close widget"
          onClick={(event) => {
            event.stopPropagation()
            onClose()
          }}
          className="icon-btn hover:text-rose-300"
        >
          <Icon name="close" className="h-3.5 w-3.5" />
        </button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col p-3.5">{children}</div>
    </section>
  )
}

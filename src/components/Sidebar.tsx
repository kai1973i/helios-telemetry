import type { DragEvent } from 'react'
import type { PluginType } from '../types'
import type { PluginMeta } from '../types'
import { Icon } from './Icon'

interface SidebarProps {
  open: boolean
  onToggle: () => void
  plugins: PluginMeta[]
  query: string
  counts: Partial<Record<PluginType, number>>
  customizable: boolean
  onAdd: (type: PluginType) => void
  onDragStartPlugin: (event: DragEvent, type: PluginType) => void
  onDragEndPlugin: () => void
}

export function Sidebar({
  open,
  onToggle,
  plugins,
  query,
  counts,
  customizable,
  onAdd,
  onDragStartPlugin,
  onDragEndPlugin,
}: SidebarProps) {
  if (!open) {
    return (
      <aside className="flex w-full shrink-0 items-center gap-2 border-b border-slate-800/80 bg-[#0a111b] px-3 py-2 md:h-full md:w-10 md:flex-col md:border-b-0 md:border-r md:px-0 md:py-3">
        <button type="button" onClick={onToggle} title="Expand sidebar" className="icon-btn">
          <Icon name="chevron-right" className="h-3.5 w-3.5" />
        </button>
        <Icon name="grid" className="h-4 w-4 text-slate-600" />
        <span className="text-[10px] uppercase tracking-[0.22em] text-slate-500 md:[writing-mode:vertical-rl]">
          Plugins
        </span>
      </aside>
    )
  }

  return (
    <aside className="flex w-full shrink-0 flex-col border-b border-slate-800/80 bg-[#0a111b] md:h-full md:w-[236px] md:border-b-0 md:border-r">
      <div className="flex items-center justify-between px-3 pb-1 pt-3">
        <h2 className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-300">
          <Icon name="grid" className="h-3.5 w-3.5 text-cyan-400" />
          Installed Plugins
        </h2>
        <button type="button" onClick={onToggle} title="Collapse sidebar" className="icon-btn">
          <Icon name="chevron-left" className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="px-3 pb-1 pt-1 text-[10px] uppercase tracking-wider text-slate-500">
        Available Plugins
      </div>

      <ul className="panel-scroll max-h-60 min-h-0 flex-1 space-y-1.5 overflow-y-auto px-2.5 py-2 md:max-h-none">
        {plugins.map((meta) => {
          const count = counts[meta.type] ?? 0
          return (
            <li
              key={meta.type}
              draggable={customizable}
              onDragStart={(event) => onDragStartPlugin(event, meta.type)}
              onDragEnd={onDragEndPlugin}
              onDoubleClick={() => onAdd(meta.type)}
              title={customizable ? 'Drag onto the grid to add, or click +' : 'Turn on Customizable Grid to drag plugins'}
              className={`group flex items-center gap-2 rounded-lg border border-slate-800/80 bg-slate-900/50 px-2 py-2 transition hover:border-slate-700 hover:bg-slate-800/60 ${
                customizable ? 'cursor-grab active:cursor-grabbing' : ''
              }`}
            >
              <span
                className={`grid h-8 w-8 shrink-0 place-items-center rounded-md border ${meta.iconWrap} ${meta.iconColor}`}
              >
                <Icon name={meta.icon} className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="truncate text-xs font-medium text-slate-200">{meta.name}</span>
                  {count > 0 && (
                    <span
                      title={`${count} on this tab`}
                      className="rounded bg-cyan-500/15 px-1 text-[9px] font-semibold text-cyan-300"
                    >
                      {count}
                    </span>
                  )}
                </span>
                <span className="block truncate text-[10px] text-slate-500">{meta.subtitle}</span>
              </span>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  onAdd(meta.type)
                }}
                title={`Add ${meta.name}`}
                className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-slate-500 transition hover:bg-cyan-500/15 hover:text-cyan-300"
              >
                <Icon name="plus" className="h-3.5 w-3.5" />
              </button>
              <Icon
                name="grip"
                className={`h-3.5 w-3.5 shrink-0 ${customizable ? 'text-slate-600 group-hover:text-slate-400' : 'text-slate-800'}`}
              />
            </li>
          )
        })}
        {plugins.length === 0 && (
          <li className="px-2 py-5 text-center text-[11px] text-slate-500">
            No plugins match “{query}”.
          </li>
        )}
      </ul>

      <div className="m-2.5 flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-700/80 bg-slate-900/40 px-3 py-2.5 text-center text-[11px] text-slate-500">
        <Icon name="grip" className="h-3.5 w-3.5" />
        {customizable ? 'Drag onto grid to add' : 'Fixed layout — enable Customizable Grid to drag'}
      </div>
    </aside>
  )
}

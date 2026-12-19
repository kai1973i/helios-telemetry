import type { TabDef } from '../types'
import { Icon } from './Icon'

interface TabBarProps {
  tabs: TabDef[]
  activeTabId: string
  onSelect: (id: string) => void
  onNewTab: () => void
}

export function TabBar({ tabs, activeTabId, onSelect, onNewTab }: TabBarProps) {
  return (
    <nav className="panel-scroll flex items-center gap-0.5 overflow-x-auto border-b border-slate-800/80 bg-[#070d16] px-2">
      {tabs.map((tab) => {
        const active = tab.id === activeTabId
        const count = tab.widgets.length
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onSelect(tab.id)}
            className={`relative flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3 py-2.5 text-xs transition ${
              active
                ? 'bg-[#0c1624] text-cyan-200 shadow-[inset_0_2px_0_0_#22d3ee]'
                : 'text-slate-400 hover:bg-slate-800/40 hover:text-slate-200'
            }`}
          >
            <Icon name={tab.icon} className={`h-3.5 w-3.5 ${active ? 'text-cyan-300' : 'text-slate-500'}`} />
            <span className="font-medium">{tab.label}</span>
            {active && (
              <span className="hidden text-[10px] font-normal text-cyan-400/70 sm:inline">
                ({count} active {count === 1 ? 'plugin' : 'plugins'})
              </span>
            )}
          </button>
        )
      })}
      <button
        type="button"
        onClick={onNewTab}
        title="Create an empty tab"
        className="ml-1 flex shrink-0 items-center gap-1 px-2.5 py-2.5 text-xs text-slate-400 transition hover:text-cyan-200"
      >
        <Icon name="plus" className="h-3.5 w-3.5" />
        New Tab
      </button>
    </nav>
  )
}

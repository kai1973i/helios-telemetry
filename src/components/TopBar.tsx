import { useEffect, useState } from 'react'
import type { ConnectionStatus } from '../types'
import { Icon } from './Icon'

interface TopBarProps {
  workspaces: Array<{ id: string; name: string }>
  workspaceId: string
  onWorkspaceChange: (workspaceId: string) => void
  customizable: boolean
  onToggleCustomizable: () => void
  onAddPlugin: () => void
  onSavePreset: () => void
  presetSaved: boolean
  updatedAt: number
  connection: ConnectionStatus
  query: string
  onQueryChange: (query: string) => void
}

export function TopBar({
  workspaces,
  workspaceId,
  onWorkspaceChange,
  customizable,
  onToggleCustomizable,
  onAddPlugin,
  onSavePreset,
  presetSaved,
  updatedAt,
  connection,
  query,
  onQueryChange,
}: TopBarProps) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(timer)
  }, [])

  const ago = Math.max(0, (now - updatedAt) / 1000)
  const live = connection === 'live'
  const connecting = connection === 'connecting'
  const badgeClass = live
    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
    : connecting
      ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
      : 'border-rose-500/40 bg-rose-500/10 text-rose-300'
  const dotClass = live
    ? 'live-dot bg-emerald-400'
    : connecting
      ? 'bg-amber-400'
      : 'bg-rose-400'

  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-800/80 bg-[#0a111b]/95 px-3 py-2">
      <div className="flex items-center gap-2.5">
        <span className="grid h-8 w-8 place-items-center rounded-full border border-amber-400/40 bg-amber-400/15 text-amber-300">
          <Icon name="sun" className="h-4.5 w-4.5" />
        </span>
        <div className="leading-tight">
          <div className="text-sm font-semibold tracking-[0.12em] text-slate-50">
            HELIOS <span className="text-cyan-400">//</span>
          </div>
          <div className="text-[9px] font-medium tracking-[0.22em] text-slate-500">
            MODULAR TELEMETRY
          </div>
        </div>
      </div>

      <span className="mx-1 hidden h-8 w-px bg-slate-800 lg:block" />

      <label className="hidden items-center gap-2 rounded-md border border-slate-800 bg-slate-900/60 px-2 py-1.5 text-[11px] text-slate-400 md:flex">
        <span className="hidden xl:inline">Workspace:</span>
        <select
          value={workspaceId || workspaces[0]?.id || ''}
          onChange={(event) => onWorkspaceChange(event.target.value)}
          className="dark-select w-auto border-0 bg-transparent p-0 pr-4 text-[11px] font-medium text-slate-200"
          aria-label="Workspace"
          disabled={workspaces.length === 0}
        >
          {workspaces.length === 0 && <option value="">Solar Wind Analysis</option>}
          {workspaces.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>

      <span
        className={`pill tracking-wide ${badgeClass}`}
        title={
          live
            ? 'Connected to the HELIOS telemetry stream'
            : connecting
              ? 'Stream connection is reconnecting'
              : 'Backend stream is not reachable'
        }
      >
        <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
        {live ? 'LIVE STREAMING' : connecting ? 'STREAM RECONNECTING' : 'STREAM OFFLINE'}
      </span>

      <div className="ml-auto flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          role="switch"
          aria-checked={customizable}
          onClick={onToggleCustomizable}
          title="Toggle drag-and-drop layout editing"
          className="btn-outline"
        >
          <Icon name="grid" className="h-3.5 w-3.5 text-slate-400" />
          <span className="hidden sm:inline text-slate-400">Layout:</span>
          <span>{customizable ? 'Customizable Grid' : 'Fixed Grid'}</span>
          <span
            className={`relative ml-0.5 h-4 w-7 rounded-full transition ${
              customizable ? 'bg-cyan-500' : 'bg-slate-700'
            }`}
          >
            <span
              className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all ${
                customizable ? 'left-3.5' : 'left-0.5'
              }`}
            />
          </span>
        </button>

        <button type="button" onClick={onAddPlugin} className="btn-primary" title="Add a plugin to this tab">
          <Icon name="plus" className="h-3.5 w-3.5" strokeWidth={2.2} />
          Add Plugin
        </button>

        <button type="button" onClick={onSavePreset} className="btn-outline" title="Save layout as preset on the server">
          <Icon name={presetSaved ? 'check' : 'save'} className={`h-3.5 w-3.5 ${presetSaved ? 'text-emerald-400' : 'text-slate-400'}`} />
          {presetSaved ? 'Saved' : 'Save Preset'}
        </button>

        <span className="hidden items-center gap-1 whitespace-nowrap px-1 text-[10px] tabular-nums text-slate-500 xl:flex">
          <Icon name="clock" className="h-3 w-3" />
          Last update: {ago.toFixed(1)}s ago
        </span>

        <div className="relative">
          <Icon name="search" className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Search"
            aria-label="Search plugins"
            className="w-32 rounded-md border border-slate-700/80 bg-slate-900/60 py-1.5 pl-7 pr-6 text-[11px] text-slate-200 placeholder:text-slate-500 outline-none transition focus:border-cyan-500/60 sm:w-40"
          />
          {query && (
            <button
              type="button"
              onClick={() => onQueryChange('')}
              title="Clear search"
              className="absolute right-1.5 top-1/2 grid h-4 w-4 -translate-y-1/2 place-items-center rounded text-slate-500 hover:text-slate-200"
            >
              <Icon name="close" className="h-3 w-3" />
            </button>
          )}
        </div>

        <span
          title="Operator"
          className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-gradient-to-br from-cyan-400 to-indigo-500 text-[10px] font-bold text-slate-950"
        >
          KO
        </span>
      </div>
    </header>
  )
}

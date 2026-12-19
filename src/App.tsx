import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { Icon } from './components/Icon'
import { Inspector } from './components/Inspector'
import { Sidebar } from './components/Sidebar'
import { TabBar } from './components/TabBar'
import { TopBar } from './components/TopBar'
import { WidgetFrame } from './components/WidgetFrame'
import { WidgetRenderer } from './components/widgets/WidgetRenderer'
import { createDefaultTabs, makeWidget, PLUGIN_ORDER, PLUGINS } from './data/plugins'
import { useTelemetry } from './hooks/useTelemetry'
import type { PluginType, PresetState, TabDef, WidgetConfig } from './types'

const PRESET_KEY = 'helios-preset-v1'
const PLUGIN_PREFIX = 'plugin:'
const WIDGET_PREFIX = 'widget:'

function createDefaultState(): PresetState {
  const tabs = createDefaultTabs()
  const preferred = tabs.find((tab) => tab.id === 'solar-wind') ?? tabs[0]
  return { tabs, activeTabId: preferred.id, customizable: true }
}

function normalizePreset(raw: unknown): PresetState | null {
  if (!raw || typeof raw !== 'object') return null
  const candidate = raw as Partial<PresetState>
  if (!Array.isArray(candidate.tabs) || candidate.tabs.length === 0) return null

  const tabs: TabDef[] = []
  for (const tab of candidate.tabs) {
    if (
      !tab ||
      typeof tab.id !== 'string' ||
      typeof tab.label !== 'string' ||
      !Array.isArray(tab.widgets)
    ) {
      return null
    }
    const widgets = []
    for (const widget of tab.widgets) {
      if (
        !widget ||
        typeof widget.id !== 'string' ||
        typeof widget.type !== 'string' ||
        !(widget.type in PLUGINS)
      ) {
        return null
      }
      const type = widget.type as PluginType
      widgets.push({
        id: widget.id,
        type,
        config: { ...PLUGINS[type].defaultConfig, ...(widget.config ?? {}) },
      })
    }
    const rawIcon = (tab as { icon?: unknown }).icon
    const icon = typeof rawIcon === 'string' ? (rawIcon as TabDef['icon']) : 'grid'
    tabs.push({ id: tab.id, label: tab.label, icon, widgets })
  }

  const activeTabId =
    typeof candidate.activeTabId === 'string' && tabs.some((tab) => tab.id === candidate.activeTabId)
      ? candidate.activeTabId
      : tabs[0].id

  return { tabs, activeTabId, customizable: candidate.customizable !== false }
}

function loadPreset(): PresetState | null {
  try {
    const raw = window.localStorage.getItem(PRESET_KEY)
    if (!raw) return null
    return normalizePreset(JSON.parse(raw))
  } catch {
    return null
  }
}

export default function App() {
  const [state, setState] = useState<PresetState>(() => loadPreset() ?? createDefaultState())
  const { tabs, activeTabId, customizable } = state
  const { data, updateAlert, deleteAlert } = useTelemetry(2000)

  const [selectedWidgetId, setSelectedWidgetId] = useState<string | null>(null)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [inspectorOpen, setInspectorOpen] = useState(true)
  const [query, setQuery] = useState('')
  const [workspace, setWorkspace] = useState('Solar Wind Analysis')
  const [presetSaved, setPresetSaved] = useState(false)
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null)

  const toastTimer = useRef<number | null>(null)
  const savedTimer = useRef<number | null>(null)
  const toastSeq = useRef(0)

  useEffect(
    () => () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current)
      if (savedTimer.current) window.clearTimeout(savedTimer.current)
    },
    [],
  )

  const showToast = useCallback((text: string) => {
    toastSeq.current += 1
    setToast({ id: toastSeq.current, text })
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 2200)
  }, [])

  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? tabs[0]
  const widgets = activeTab.widgets
  const selectedWidget = widgets.find((widget) => widget.id === selectedWidgetId) ?? null
  const selectedMeta = selectedWidget ? PLUGINS[selectedWidget.type] : null

  const allPlugins = useMemo(() => PLUGIN_ORDER.map((type) => PLUGINS[type]), [])
  const filteredPlugins = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return allPlugins
    return allPlugins.filter(
      (plugin) =>
        plugin.name.toLowerCase().includes(q) || plugin.subtitle.toLowerCase().includes(q),
    )
  }, [allPlugins, query])

  const counts = useMemo(() => {
    const map: Partial<Record<PluginType, number>> = {}
    for (const widget of widgets) map[widget.type] = (map[widget.type] ?? 0) + 1
    return map
  }, [widgets])

  const updateActiveTab = useCallback((updater: (tab: TabDef) => TabDef) => {
    setState((prev) => ({
      ...prev,
      tabs: prev.tabs.map((tab) => (tab.id === prev.activeTabId ? updater(tab) : tab)),
    }))
  }, [])

  const addWidget = useCallback(
    (type: PluginType, index?: number) => {
      const widget = makeWidget(type)
      updateActiveTab((tab) => {
        const next = [...tab.widgets]
        const at = index !== undefined && index >= 0 && index <= next.length ? index : next.length
        next.splice(at, 0, widget)
        return { ...tab, widgets: next }
      })
      setSelectedWidgetId(widget.id)
      setInspectorOpen(true)
      showToast(`Added ${PLUGINS[type].name}`)
    },
    [updateActiveTab, showToast],
  )

  const removeWidget = useCallback(
    (id: string) => {
      updateActiveTab((tab) => ({ ...tab, widgets: tab.widgets.filter((widget) => widget.id !== id) }))
      setSelectedWidgetId((prev) => (prev === id ? null : prev))
    },
    [updateActiveTab],
  )

  const updateWidgetConfig = useCallback(
    (id: string, config: WidgetConfig) => {
      updateActiveTab((tab) => ({
        ...tab,
        widgets: tab.widgets.map((widget) =>
          widget.id === id ? { ...widget, config: { ...config } } : widget,
        ),
      }))
    },
    [updateActiveTab],
  )

  const moveWidget = useCallback(
    (dragId: string, targetId?: string) => {
      updateActiveTab((tab) => {
        const from = tab.widgets.findIndex((widget) => widget.id === dragId)
        if (from < 0) return tab
        const next = [...tab.widgets]
        const [moved] = next.splice(from, 1)
        const to = targetId ? next.findIndex((widget) => widget.id === targetId) : -1
        if (to >= 0) next.splice(to, 0, moved)
        else next.push(moved)
        return { ...tab, widgets: next }
      })
    },
    [updateActiveTab],
  )

  const handleDragStart = (event: DragEvent, payload: string) => {
    if (!customizable) {
      event.preventDefault()
      return
    }
    event.dataTransfer.setData('text/plain', payload)
    event.dataTransfer.effectAllowed = payload.startsWith(PLUGIN_PREFIX) ? 'copy' : 'move'
  }

  const handleDropOnWidget = (event: DragEvent, targetId: string) => {
    if (!customizable) return
    event.preventDefault()
    event.stopPropagation()
    const payload = event.dataTransfer.getData('text/plain')
    if (payload.startsWith(PLUGIN_PREFIX)) {
      const type = payload.slice(PLUGIN_PREFIX.length) as PluginType
      if (!(type in PLUGINS)) return
      const targetIndex = widgets.findIndex((widget) => widget.id === targetId)
      addWidget(type, targetIndex >= 0 ? targetIndex : undefined)
    } else if (payload.startsWith(WIDGET_PREFIX)) {
      const dragId = payload.slice(WIDGET_PREFIX.length)
      if (dragId && dragId !== targetId) moveWidget(dragId, targetId)
    }
  }

  const handleDropOnGrid = (event: DragEvent) => {
    if (!customizable) return
    event.preventDefault()
    const payload = event.dataTransfer.getData('text/plain')
    if (payload.startsWith(PLUGIN_PREFIX)) {
      const type = payload.slice(PLUGIN_PREFIX.length) as PluginType
      if (type in PLUGINS) addWidget(type)
    } else if (payload.startsWith(WIDGET_PREFIX)) {
      const dragId = payload.slice(WIDGET_PREFIX.length)
      if (dragId) moveWidget(dragId)
    }
  }

  const selectTab = (id: string) => {
    setState((prev) => ({ ...prev, activeTabId: id }))
    setSelectedWidgetId(null)
  }

  const newTab = () => {
    setState((prev) => {
      const id = `tab-${Date.now().toString(36)}`
      const next: TabDef = {
        id,
        label: `New Tab ${prev.tabs.length + 1}`,
        icon: 'grid',
        widgets: [],
      }
      return { ...prev, tabs: [...prev.tabs, next], activeTabId: id }
    })
    setSelectedWidgetId(null)
    showToast('New tab created — drag a plugin onto the grid')
  }

  const addNextPlugin = () => {
    const present = new Set(widgets.map((widget) => widget.type))
    const nextType = PLUGIN_ORDER.find((type) => !present.has(type))
    if (!nextType) {
      showToast('All plugins are already on this tab')
      return
    }
    addWidget(nextType)
  }

  const savePreset = () => {
    try {
      window.localStorage.setItem(PRESET_KEY, JSON.stringify(state))
      setPresetSaved(true)
      if (savedTimer.current) window.clearTimeout(savedTimer.current)
      savedTimer.current = window.setTimeout(() => setPresetSaved(false), 1800)
      showToast('Preset saved — the layout restores on reload')
    } catch {
      showToast('Could not save the preset in this browser')
    }
  }

  const toggleCustomizable = () => {
    setState((prev) => ({ ...prev, customizable: !prev.customizable }))
  }

  return (
    <div className="flex min-h-screen flex-col md:h-screen md:overflow-hidden">
      <TopBar
        workspace={workspace}
        onWorkspaceChange={setWorkspace}
        customizable={customizable}
        onToggleCustomizable={toggleCustomizable}
        onAddPlugin={addNextPlugin}
        onSavePreset={savePreset}
        presetSaved={presetSaved}
        updatedAt={data.updatedAt}
        query={query}
        onQueryChange={setQuery}
      />

      <TabBar tabs={tabs} activeTabId={activeTabId} onSelect={selectTab} onNewTab={newTab} />

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <Sidebar
          open={sidebarOpen}
          onToggle={() => setSidebarOpen((open) => !open)}
          plugins={filteredPlugins}
          query={query}
          counts={counts}
          customizable={customizable}
          onAdd={(type) => addWidget(type)}
          onDragStartPlugin={(event, type) => handleDragStart(event, `${PLUGIN_PREFIX}${type}`)}
          onDragEndPlugin={() => {}}
        />

        <main className="@container panel-scroll min-h-0 flex-1 overflow-y-auto">
          <div
            className="grid grid-cols-1 gap-3 p-3 @3xl:grid-cols-12"
            onDragOver={(event) => {
              if (customizable) event.preventDefault()
            }}
            onDrop={handleDropOnGrid}
          >
            {widgets.map((widget) => {
              const meta = PLUGINS[widget.type]
              return (
                <div key={widget.id} className={`min-w-0 ${meta.span}`}>
                  <WidgetFrame
                    widget={widget}
                    meta={meta}
                    selected={selectedWidgetId === widget.id}
                    customizable={customizable}
                    onSelect={() => setSelectedWidgetId(widget.id)}
                    onOpenSettings={() => {
                      setSelectedWidgetId(widget.id)
                      setInspectorOpen(true)
                    }}
                    onClose={() => removeWidget(widget.id)}
                    onDragStart={(event) =>
                      handleDragStart(event, `${WIDGET_PREFIX}${widget.id}`)
                    }
                    onDragEnd={() => {}}
                    onDragOver={(event) => {
                      if (customizable) event.preventDefault()
                    }}
                    onDrop={(event) => handleDropOnWidget(event, widget.id)}
                  >
                    <WidgetRenderer
                      type={widget.type}
                      data={data}
                      config={widget.config}
                      updateAlert={updateAlert}
                      deleteAlert={deleteAlert}
                    />
                  </WidgetFrame>
                </div>
              )
            })}

            {widgets.length === 0 && (
              <div className="@3xl:col-span-12 rounded-xl border border-dashed border-slate-700/80 bg-[#0b1320]/50 p-10 text-center">
                <span className="mx-auto grid h-11 w-11 place-items-center rounded-full border border-slate-800 bg-slate-900/60">
                  <Icon name="grid" className="h-5 w-5 text-slate-500" />
                </span>
                <h2 className="mt-3 text-sm font-semibold text-slate-200">This tab is empty</h2>
                <p className="mx-auto mt-1 max-w-sm text-xs text-slate-500">
                  {customizable
                    ? 'Drag a plugin from the left sidebar onto this area, or use + Add Plugin.'
                    : 'Turn on Customizable Grid to drag plugins here, or use + Add Plugin.'}
                </p>
              </div>
            )}
          </div>
        </main>

        <Inspector
          open={inspectorOpen}
          onToggle={() => setInspectorOpen((open) => !open)}
          widget={selectedWidget}
          meta={selectedMeta}
          onApply={(config) => {
            if (!selectedWidget) return
            updateWidgetConfig(selectedWidget.id, config)
            showToast(`${PLUGINS[selectedWidget.type].name} updated`)
          }}
        />
      </div>

      {toast && (
        <div
          key={toast.id}
          role="status"
          className="toast-in fixed bottom-5 left-1/2 z-50 rounded-full border border-slate-700 bg-slate-900/95 px-4 py-2 text-xs text-slate-200 shadow-2xl"
        >
          {toast.text}
        </div>
      )}
    </div>
  )
}

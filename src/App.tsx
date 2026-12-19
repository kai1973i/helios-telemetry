import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import {
  ApiRequestError,
  createPreset,
  getPluginConfig,
  getPlugins,
  getPreset,
  getPresets,
  getWorkspaces,
  hasApiToken,
  putPluginConfig,
  putWorkspace,
  toWidgetConfig,
  updatePreset,
  type BackendWorkspace,
  type PluginConfigView,
} from './api/client'
import { Icon } from './components/Icon'
import { Inspector } from './components/Inspector'
import { Sidebar } from './components/Sidebar'
import { TabBar } from './components/TabBar'
import { TopBar } from './components/TopBar'
import { WidgetFrame } from './components/WidgetFrame'
import { WidgetRenderer } from './components/widgets/WidgetRenderer'
import {
  buildCatalog,
  layoutToPreset,
  pluginConfigsFromCatalog,
  tabsToBackend,
  workspaceToState,
} from './data/catalog'
import { createDefaultTabs, makeWidget, PLUGIN_ORDER, PLUGINS } from './data/plugins'
import { useTelemetry } from './hooks/useTelemetry'
import type {
  PluginMeta,
  PluginType,
  PresetState,
  TabDef,
  WidgetConfig,
  WidgetInstance,
} from './types'

const PRESET_KEY = 'helios-preset-v1'
const PLUGIN_PREFIX = 'plugin:'
const WIDGET_PREFIX = 'widget:'
const PRESET_NAME = 'Saved Layout'

function createDefaultState(): PresetState {
  const tabs = createDefaultTabs()
  const preferred = tabs.find((tab) => tab.id === 'solar-wind') ?? tabs[0]
  return { tabs, activeTabId: preferred.id, customizable: true }
}

function conflictVersion(err: unknown): number | null {
  if (err instanceof ApiRequestError && err.status === 412) {
    const details = err.details as { currentVersion?: unknown } | undefined
    if (typeof details?.currentVersion === 'number') return details.currentVersion
  }
  return null
}

export default function App() {
  const [state, setState] = useState<PresetState>(() => createDefaultState())
  const { tabs, activeTabId, customizable } = state
  const { data, connection, updateAlert, deleteAlert } = useTelemetry()

  const [catalog, setCatalog] = useState<Record<PluginType, PluginMeta>>(PLUGINS)
  const catalogRef = useRef(catalog)
  useEffect(() => {
    catalogRef.current = catalog
  }, [catalog])

  const [backendWorkspaces, setBackendWorkspaces] = useState<BackendWorkspace[]>([])
  const [workspaceId, setWorkspaceId] = useState('')
  const [backendReady, setBackendReady] = useState(false)
  const workspaceVersionRef = useRef<number | null>(null)
  const configVersionsRef = useRef<Partial<Record<PluginType, number>>>({})
  const presetRef = useRef<{ id: string; version: number } | null>(null)
  const skipPersistRef = useRef(false)

  const [selectedWidgetId, setSelectedWidgetId] = useState<string | null>(null)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [inspectorOpen, setInspectorOpen] = useState(true)
  const [query, setQuery] = useState('')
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
    toastTimer.current = window.setTimeout(() => setToast(null), 2600)
  }, [])

  // ---------- bootstrap from backend: plugins, configs, workspace, preset ----------
  useEffect(() => {
    let cancelled = false

    void (async () => {
      try {
        const [pluginRes, wsRes, presetRes] = await Promise.all([
          getPlugins(),
          getWorkspaces(),
          getPresets(),
        ])
        if (cancelled) return

        const manifests = pluginRes.plugins.filter((plugin) => plugin.id in PLUGINS)
        const configPairs = await Promise.all(
          manifests.map(async (manifest) => {
            try {
              return [manifest.id, await getPluginConfig(manifest.id)] as const
            } catch {
              return null
            }
          }),
        )
        if (cancelled) return

        const configs: Record<string, PluginConfigView> = {}
        const versions: Partial<Record<PluginType, number>> = {}
        for (const pair of configPairs) {
          if (!pair) continue
          configs[pair[0]] = pair[1]
          versions[pair[0] as PluginType] = pair[1].version
        }
        configVersionsRef.current = versions

        const nextCatalog = buildCatalog(manifests, configs)
        setCatalog(nextCatalog)
        catalogRef.current = nextCatalog

        const workspaces = wsRes.workspaces ?? []
        setBackendWorkspaces(workspaces)
        const workspace =
          workspaces.find((item) => item.id === wsRes.activeWorkspaceId) ?? workspaces[0]

        if (workspace) {
          const converted = workspaceToState(workspace, nextCatalog)
          if (converted) {
            skipPersistRef.current = true
            setState(converted)
          }
          setWorkspaceId(workspace.id)
          workspaceVersionRef.current = workspace.version

          const preset =
            (presetRes.presets ?? []).find((item) => item.workspaceId === workspace.id) ?? null
          presetRef.current = preset ? { id: preset.id, version: preset.version } : null
        }

        setBackendReady(true)
      } catch (err) {
        console.warn('[helios] backend unavailable, using local fallback', err)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [])

  // ---------- persist workspace layout on changes (debounced, ETag guarded) ----------
  useEffect(() => {
    if (!backendReady || !workspaceId || !hasApiToken) return
    if (skipPersistRef.current) {
      skipPersistRef.current = false
      return
    }

    const handle = window.setTimeout(() => {
      const version = workspaceVersionRef.current
      if (version === null) return
      void (async () => {
        try {
          const res = await putWorkspace(
            workspaceId,
            {
              activeTabId: state.activeTabId,
              customizable: state.customizable,
              tabs: tabsToBackend(state.tabs, catalogRef.current),
              version,
            },
            version,
          )
          workspaceVersionRef.current = res.workspace.version
        } catch (err) {
          const latest = conflictVersion(err)
          if (latest !== null) {
            workspaceVersionRef.current = latest
            showToast('Workspace changed elsewhere. Newest version will be used next.')
          } else {
            console.warn('[helios] workspace save failed', err)
          }
        }
      })()
    }, 700)

    return () => window.clearTimeout(handle)
  }, [state, backendReady, workspaceId, showToast])

  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? tabs[0]
  const widgets = activeTab.widgets
  const selectedWidget = widgets.find((widget) => widget.id === selectedWidgetId) ?? null
  const selectedMeta = selectedWidget ? catalog[selectedWidget.type] : null

  const allPlugins = useMemo(() => PLUGIN_ORDER.map((type) => catalog[type]), [catalog])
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
      const widget = makeWidget(type, catalogRef.current[type].defaultConfig)
      updateActiveTab((tab) => {
        const next = [...tab.widgets]
        const at = index !== undefined && index >= 0 && index <= next.length ? index : next.length
        next.splice(at, 0, widget)
        return { ...tab, widgets: next }
      })
      setSelectedWidgetId(widget.id)
      setInspectorOpen(true)
      showToast(`Added ${catalogRef.current[type].name}`)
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
      if (!(type in catalogRef.current)) return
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
      if (type in catalogRef.current) addWidget(type)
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

  const switchWorkspace = (id: string) => {
    const target = backendWorkspaces.find((workspace) => workspace.id === id)
    if (!target) return
    const converted = workspaceToState(target, catalogRef.current)
    if (converted) {
      skipPersistRef.current = true
      setState(converted)
    }
    setWorkspaceId(id)
    workspaceVersionRef.current = target.version
    setSelectedWidgetId(null)
  }

  // ---------- inspector: validate + persist plugin config on the server ----------
  const applyCatalogConfig = useCallback(
    (type: PluginType, config: Record<string, unknown>, version: number) => {
      const nextConfig = toWidgetConfig(config)
      configVersionsRef.current[type] = version
      setCatalog((prev) => {
        const next = {
          ...prev,
          [type]: { ...prev[type], defaultConfig: { ...nextConfig } },
        }
        catalogRef.current = next
        return next
      })
      setState((prev) => ({
        ...prev,
        tabs: prev.tabs.map((tab) => ({
          ...tab,
          widgets: tab.widgets.map((widget) =>
            widget.type === type ? { ...widget, config: { ...widget.config, ...nextConfig } } : widget,
          ),
        })),
      }))
    },
    [],
  )

  const applyWidgetConfig = useCallback(
    async (widget: WidgetInstance, config: WidgetConfig) => {
      const type = widget.type
      const name = catalogRef.current[type].name
      if (!hasApiToken) {
        showToast('No API token set — settings cannot be saved')
        return
      }
      try {
        let version = configVersionsRef.current[type]
        if (version === undefined) {
          const current = await getPluginConfig(type)
          version = current.version
          configVersionsRef.current[type] = current.version
        }
        const saved = await putPluginConfig(type, config, version)
        applyCatalogConfig(type, saved.config, saved.version)
        showToast(`${name} updated`)
      } catch (err) {
        const latest = conflictVersion(err)
        if (latest !== null) {
          try {
            const current = await getPluginConfig(type)
            applyCatalogConfig(type, current.config, current.version)
            showToast(`${name} changed elsewhere. Latest settings loaded.`)
          } catch {
            showToast(`${name} changed elsewhere. Reload to sync.`)
          }
          return
        }
        if (err instanceof ApiRequestError && err.status === 422) {
          const details = err.details as { issues?: Array<{ path?: string; message?: string }> } | undefined
          const issue = details?.issues?.[0]
          showToast(issue ? `Invalid setting: ${issue.message ?? 'rejected by server'}` : 'Invalid configuration')
          return
        }
        showToast(`Could not save ${name} settings`)
      }
    },
    [applyCatalogConfig, showToast],
  )

  // ---------- save preset (layout + plugin configs) on the server ----------
  const savePreset = async () => {
    if (!hasApiToken) {
      showToast('No API token set — preset cannot be saved')
      return
    }
    const layout = layoutToPreset(state, catalogRef.current)
    const pluginConfigs = pluginConfigsFromCatalog(catalogRef.current)

    try {
      if (backendReady) {
        // 1. Persist the current workspace layout (and keep its version in sync).
        if (workspaceId && workspaceVersionRef.current !== null) {
          try {
            const res = await putWorkspace(
              workspaceId,
              {
                activeTabId: layout.activeTabId,
                customizable: layout.customizable,
                tabs: layout.tabs,
                version: workspaceVersionRef.current,
              },
              workspaceVersionRef.current,
            )
            workspaceVersionRef.current = res.workspace.version
          } catch (err) {
            const latest = conflictVersion(err)
            if (latest === null) throw err
            workspaceVersionRef.current = latest
          }
        }

        // 2. Create or update the preset record with optimistic concurrency.
        let saved
        if (presetRef.current) {
          const existing = presetRef.current
          try {
            const res = await updatePreset(
              existing.id,
              { layout, pluginConfigs, version: existing.version },
              existing.version,
            )
            saved = res.preset
          } catch (err) {
            const latest = conflictVersion(err)
            if (latest === null) throw err
            const fresh = await getPreset(existing.id)
            presetRef.current = { id: fresh.preset.id, version: fresh.preset.version }
            const retry = await updatePreset(
              existing.id,
              { layout, pluginConfigs, version: fresh.preset.version },
              fresh.preset.version,
            )
            saved = retry.preset
          }
        } else {
          const created = await createPreset({
            name: PRESET_NAME,
            workspaceId: workspaceId || undefined,
            layout,
            pluginConfigs,
          })
          saved = created.preset
        }

        presetRef.current = { id: saved.id, version: saved.version }
        setPresetSaved(true)
        if (savedTimer.current) window.clearTimeout(savedTimer.current)
        savedTimer.current = window.setTimeout(() => setPresetSaved(false), 1800)
        showToast(`Preset "${saved.name}" saved on server (v${saved.version})`)
        return
      }

      // Fallback when the backend is offline: keep the layout in this browser only.
      window.localStorage.setItem(PRESET_KEY, JSON.stringify(state))
      setPresetSaved(true)
      if (savedTimer.current) window.clearTimeout(savedTimer.current)
      savedTimer.current = window.setTimeout(() => setPresetSaved(false), 1800)
      showToast('Backend offline — preset saved in this browser only')
    } catch (err) {
      const message = err instanceof ApiRequestError ? err.message : 'unknown error'
      showToast(`Could not save preset: ${message}`)
    }
  }

  const toggleCustomizable = () => {
    setState((prev) => ({ ...prev, customizable: !prev.customizable }))
  }

  return (
    <div className="flex min-h-screen flex-col md:h-screen md:overflow-hidden">
      <TopBar
        workspaces={backendWorkspaces.map((workspace) => ({ id: workspace.id, name: workspace.name }))}
        workspaceId={workspaceId}
        onWorkspaceChange={switchWorkspace}
        customizable={customizable}
        onToggleCustomizable={toggleCustomizable}
        onAddPlugin={addNextPlugin}
        onSavePreset={() => {
          void savePreset()
        }}
        presetSaved={presetSaved}
        updatedAt={data.updatedAt}
        connection={connection}
        query={query}
        onQueryChange={setQuery}
      />

      <TabBar tabs={tabs} activeTabId={activeTabId} onSelect={selectTab} onNewTab={newTab} />

      {!hasApiToken && (
        <div
          role="alert"
          className="flex items-start gap-2 border-b border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] leading-snug text-amber-200"
        >
          <Icon name="bell" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
          <span>
            <span className="font-semibold text-amber-100">Read-only mode:</span> no API token
            is configured. Inspector settings and presets cannot be saved without a token. Set{' '}
            <code className="rounded bg-amber-500/15 px-1 font-mono text-[10px] text-amber-100">VITE_API_TOKEN</code>{' '}
            in your environment and restart the dev server. Telemetry is still live.
          </span>
        </div>
      )}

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
              const meta = catalog[widget.type]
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
          canPersist={hasApiToken}
          onApply={(config) => {
            if (!selectedWidget) return
            void applyWidgetConfig(selectedWidget, config)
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

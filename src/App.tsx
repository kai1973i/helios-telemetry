const tabs = [
  'Live Telemetry',
  'Solar Wind & Magnetosphere',
  'Aurora & Ground Stations',
  'Spacecraft Instruments',
  'Alert Triggers & Automations',
  'Plugin Manager',
]

const plugins = [
  { name: 'Magnetometer', text: 'Magnetometer transport' },
  { name: 'Proton Flux', text: 'Proton flux proton flux' },
  { name: 'Solar Wind Speed', text: 'Stronger wind widgets' },
  { name: 'Aurora Map', text: 'Oval projection overview' },
  { name: 'Geomagnetic Indices', text: 'Indices geomagnetic indices' },
  { name: 'Radio Blackout', text: 'Continuous radio blackout' },
  { name: 'Custom JS Plugin', text: 'Custom JS plugins' },
]

export default function App() {
  return (
    <div className="flex min-h-screen flex-col text-sm">
      <header className="flex items-center justify-between gap-4 border-b border-slate-800 bg-[#0a1019]/90 px-4 py-3">
        <div className="flex items-center gap-3">
          <span className="grid h-9 w-9 place-items-center rounded-full bg-amber-400 text-lg text-slate-900">☀</span>
          <div>
            <div className="font-semibold tracking-wide text-slate-100">HELIOS //</div>
            <div className="text-[11px] tracking-[0.2em] text-slate-500">MODULAR TELEMETRY</div>
          </div>
        </div>
        <div className="hidden items-center gap-3 md:flex">
          <span className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-xs text-emerald-400">
            ● LIVE STREAMING
          </span>
          <span className="rounded-md border border-slate-700 bg-slate-800/60 px-3 py-1 text-xs text-slate-300">
            + Add Plugin
          </span>
          <span className="rounded-md border border-slate-700 bg-slate-800/60 px-3 py-1 text-xs text-slate-300">
            Save Preset
          </span>
        </div>
      </header>

      <nav className="flex gap-1 overflow-x-auto border-b border-slate-800 bg-[#0a1019] px-3 py-2 text-xs">
        {tabs.map((tab, index) => (
          <span
            key={tab}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 ${
              index === 1
                ? 'border border-cyan-500/40 bg-cyan-500/10 text-cyan-300'
                : 'text-slate-400'
            }`}
          >
            {tab}
          </span>
        ))}
      </nav>

      <main className="grid flex-1 gap-4 p-4 lg:grid-cols-[240px_1fr_280px]">
        <aside className="rounded-lg border border-slate-800 bg-[#0c131e] p-3">
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
            Installed Plugins
          </h2>
          <ul className="space-y-2">
            {plugins.map((plugin) => (
              <li
                key={plugin.name}
                className="flex items-center gap-2 rounded-md border border-slate-800 bg-slate-900/60 px-2 py-2"
              >
                <span className="h-7 w-7 shrink-0 rounded-md bg-slate-800" />
                <span className="min-w-0">
                  <span className="block truncate text-slate-200">{plugin.name}</span>
                  <span className="block truncate text-[11px] text-slate-500">{plugin.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </aside>

        <section className="grid content-start gap-4">
          <div className="rounded-lg border border-dashed border-slate-700 bg-[#0c131e]/60 p-10 text-center">
            <h2 className="text-lg font-semibold text-slate-200">HELIOS Telemetry Dashboard</h2>
            <p className="mx-auto mt-2 max-w-md text-slate-400">
              Grundgerüst steht. Die Widgets und die Interaktion folgen Schritt für Schritt nach der
              TODO-Liste im Repository.
            </p>
          </div>
        </section>

        <aside className="rounded-lg border border-slate-800 bg-[#0c131e] p-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Plugin Config
          </h2>
          <p className="mt-2 text-slate-500">Kein Widget ausgewählt.</p>
        </aside>
      </main>
    </div>
  )
}

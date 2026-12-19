// Generates data/replay.jsonl: 90 frames (1 frame per tick) of offline telemetry.
// Includes a solar wind surge, an M2.4 flare peak and satellite health values.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const out = path.resolve(here, '..', 'data', 'replay.jsonl')
fs.mkdirSync(path.dirname(out), { recursive: true })

let seed = 20261219
const rng = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0
  return seed / 4294967296
}
const gaussian = () => (rng() + rng() + rng() + rng() - 2) / 1.1547
const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))

const lines = []
const FRAMES = 90
for (let frame = 0; frame < FRAMES; frame++) {
  const phase = frame % 90
  let bump = 0
  if (phase >= 40 && phase <= 52) bump = (phase - 39) * 9
  else if (phase > 52 && phase <= 64) bump = Math.max(0, 117 - (phase - 52) * 9)

  const speed = round(clamp(612 + bump + gaussian() * 9, 380, 950), 1)
  const density = round(clamp(4.2 + gaussian() * 0.35, 1, 30), 2)
  const bz = round(clamp(-8.4 + gaussian() * 0.9 - (bump > 0 ? 1.5 : 0), -24, 8), 2)
  const by = round(clamp(2.1 + gaussian() * 0.4, -20, 20), 2)
  const bx = round(clamp(-1.05 + gaussian() * 0.4, -20, 20), 2)
  const bt = round(Math.sqrt(bx * bx + by * by + bz * bz), 2)

  const fphase = frame % 70
  let flux = 4.0e-6
  if (fphase >= 16 && fphase <= 42) flux += 2.0e-5 * Math.exp(-((fphase - 27) ** 2) / (2 * 4 * 4))
  flux = Number((flux * (1 + gaussian() * 0.02)).toPrecision(4))
  const cls = flux >= 1e-5 ? `M${round(flux / 1e-5, 1)}` : flux >= 1e-6 ? `C${round(flux / 1e-6, 1)}` : `B${round(flux / 1e-7, 1)}`

  const kp = round(clamp(5.2 + bump / 500 + gaussian() * 0.12, 0, 9), 2)
  const aurora = round(clamp(0.62 + bump / 900 + gaussian() * 0.03, 0, 1), 3)

  const sats = [
    { id: 'DSCOVR', name: 'DSCOVR', adapterId: 'dscovr', latency: round(180 + Math.abs(gaussian()) * 35, 0), thermal: round(42 + gaussian() * 0.8, 1), lastUpdateAt: frame * 1000 },
    { id: 'SOHO', name: 'SOHO', adapterId: 'soho', latency: round(clamp(240 + gaussian() * 30, 40, 2000), 0), thermal: round(clamp(48 + gaussian() * 0.9, 10, 120), 1), lastUpdateAt: frame * 1000 },
    { id: 'ACE', name: 'ACE', adapterId: 'ace', latency: round(clamp(310 + gaussian() * 30, 40, 2000), 0), thermal: round(clamp(55 + gaussian() * 0.9, 10, 120), 1), lastUpdateAt: frame * 1000 },
    { id: 'GOES-16', name: 'GOES-16', adapterId: 'goes-16', latency: round(clamp(150 + Math.abs(gaussian()) * 25, 40, 2000), 0), thermal: round(clamp(39 + gaussian() * 0.7, 10, 120), 1), lastUpdateAt: frame * 1000 },
  ]
  const maxLatency = Math.max(...sats.map((s) => s.latency))

  const push = (channel, value, payload) => {
    const rec = { frame, t: frame, channel, value }
    if (payload !== undefined) rec.payload = payload
    lines.push(JSON.stringify(rec))
  }
  push('solar_wind.speed', speed)
  push('solar_wind.density', density)
  push('imf.bz', bz)
  push('imf.by', by)
  push('imf.bx', bx)
  push('imf.bt', bt)
  push('kp.index', kp, { sml: round(-420 - (kp - 5) * 120 + gaussian() * 20, 0), rating: kp >= 5 ? 'storm-level' : 'active' })
  push('goes.xray_flux', flux, { class: cls })
  push('aurora.oval.activity', aurora, { ovalLatitude: round(64 - (aurora - 0.5) * 14, 1) })
  push('sat.health', maxLatency, { satellites: sats.map((s) => ({ ...s, status: 'ok' })) })
}

fs.writeFileSync(out, lines.join('\n') + '\n')
console.log(`wrote ${lines.length} lines / ${FRAMES} frames to ${out}`)

import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const dataDir = process.env.HELIOS_DATA_DIR ?? path.resolve(here, '..', 'data')

function parseKeys(raw: string): Record<string, Role> {
  const out: Record<string, Role> = {}
  for (const part of raw.split(',')) {
    const [key, role] = part.trim().split(':')
    if (key && (role === 'viewer' || role === 'operator' || role === 'admin')) out[key] = role
  }
  return out
}

export type Role = 'viewer' | 'operator' | 'admin'

export const config = {
  port: Number(process.env.HELIOS_PORT ?? 8787),
  host: process.env.HELIOS_HOST ?? '0.0.0.0',
  dataDir,
  stateFile: process.env.HELIOS_STATE_FILE ?? path.join(dataDir, 'state.json'),
  replayFile: process.env.HELIOS_REPLAY_FILE ?? path.join(dataDir, 'replay.jsonl'),
  openapiFile: path.resolve(here, '..', 'docs', 'openapi.yaml'),
  tickMs: Number(process.env.HELIOS_TICK_MS ?? 1000),
  replaySpeed: Number(process.env.HELIOS_REPLAY_SPEED ?? 1),
  apiKeys: parseKeys(
    process.env.HELIOS_API_KEYS ?? 'helios-admin:admin,helios-operator:operator,helios-viewer:viewer',
  ),
  allowAnonymousRead: process.env.HELIOS_DEV_ALLOW_ANONYMOUS !== 'false',
  corsOrigins: (process.env.HELIOS_CORS_ORIGINS ?? '*').split(',').map((s) => s.trim()),
  inferenceIntervalMs: Number(process.env.HELIOS_INFERENCE_INTERVAL_MS ?? 5000),
  alertCooldownMs: Number(process.env.HELIOS_ALERT_COOLDOWN_MS ?? 60000),
  webhookTimeoutMs: Number(process.env.HELIOS_WEBHOOK_TIMEOUT_MS ?? 3000),
  maxBufferSamples: Number(process.env.HELIOS_MAX_BUFFER_SAMPLES ?? 7200),
  logLevel: process.env.HELIOS_LOG_LEVEL ?? 'info',
}

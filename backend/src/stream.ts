import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import { WebSocketServer, type WebSocket } from 'ws'
import type { TimeSeriesCache } from './buffers'
import type { Metrics } from './metrics'
import type { StreamEvent, StreamFilter } from './types'
import { log, newId, nowIso } from './util'

export interface StreamClient {
  id: string
  kind: 'sse' | 'ws'
  send: (event: StreamEvent) => void
  filter: StreamFilter
  paused: boolean
  connectedAt: string
  droppedWhilePaused: number
  close: () => void
}

interface HubOptions {
  allowAnonymous: boolean
  isValidToken: (token: string | null) => boolean
  pingIntervalMs?: number
}

export class StreamHub {
  private clients = new Map<string, StreamClient>()
  private sequence = 0
  private wss: WebSocketServer
  private pingTimer: NodeJS.Timeout | null = null

  constructor(
    private cache: TimeSeriesCache,
    private metrics: Metrics,
    private options: HubOptions,
  ) {
    this.wss = new WebSocketServer({ noServer: true })
    this.pingTimer = setInterval(() => this.heartbeat(), options.pingIntervalMs ?? 15_000)
    this.pingTimer.unref?.()
  }

  nextSequence(): number {
    return ++this.sequence
  }

  makeEvent(type: string, stream: StreamEvent['stream'], data: unknown): StreamEvent {
    return { type, stream, ts: nowIso(), sequence: this.nextSequence(), data }
  }

  /** Authorize a WebSocket/SSE token from ?token= or Authorization header. */
  isTokenValid(token: string | null): boolean {
    return this.options.isValidToken(token)
  }

  canConnect(token: string | null): boolean {
    if (this.options.allowAnonymous) return true
    return this.options.isValidToken(token)
  }

  snapshotEvent(): StreamEvent {
    return this.makeEvent(
      'snapshot',
      'raw',
      {
        readings: this.cache.snapshotReadings(),
        channels: this.cache.channels().map((ch) => ({ channel: ch, unit: this.cache.unit(ch) })),
      },
    )
  }

  addClient(kind: 'sse' | 'ws', send: (event: StreamEvent) => void, close: () => void, channels?: string[], streams?: string[]): StreamClient {
    const client: StreamClient = {
      id: newId('cl'),
      kind,
      send,
      filter: {
        channels: channels && channels.length > 0 ? new Set(channels) : null,
        streams: streams && streams.length > 0 ? new Set(streams) : null,
      },
      paused: false,
      connectedAt: nowIso(),
      droppedWhilePaused: 0,
      close,
    }
    this.clients.set(client.id, client)
    this.updateClientMetrics()
    client.send(this.makeEvent('hello', 'control', { clientId: client.id, kind, availableStreams: ['raw', 'inference', 'alerts', 'health'] }))
    client.send(this.snapshotEvent())
    return client
  }

  removeClient(id: string): void {
    if (this.clients.delete(id)) this.updateClientMetrics()
  }

  getClient(id: string): StreamClient | undefined {
    return this.clients.get(id)
  }

  clientsList(): Array<{ id: string; kind: string; paused: boolean; streams: string[] | null; channels: string[] | null; connectedAt: string }> {
    return [...this.clients.values()].map((c) => ({
      id: c.id,
      kind: c.kind,
      paused: c.paused,
      streams: c.filter.streams ? [...c.filter.streams] : null,
      channels: c.filter.channels ? [...c.filter.channels] : null,
      connectedAt: c.connectedAt,
    }))
  }

  control(clientId: string, action: string, payload: { channels?: string[]; streams?: string[] } = {}): boolean {
    const client = this.clients.get(clientId)
    if (!client) return false
    switch (action) {
      case 'pause':
        client.paused = true
        break
      case 'resume':
        client.paused = false
        break
      case 'subscribe':
        if (payload.channels?.length) {
          client.filter.channels = new Set([...(client.filter.channels ?? []), ...payload.channels])
        }
        if (payload.streams?.length) {
          client.filter.streams = new Set([...(client.filter.streams ?? []), ...payload.streams])
        }
        break
      case 'unsubscribe':
        if (payload.channels?.length && client.filter.channels) {
          for (const ch of payload.channels) client.filter.channels.delete(ch)
          if (client.filter.channels.size === 0) client.filter.channels = null
        }
        if (payload.streams?.length && client.filter.streams) {
          for (const s of payload.streams) client.filter.streams.delete(s)
          if (client.filter.streams.size === 0) client.filter.streams = null
        }
        break
      case 'reset':
        client.filter.channels = null
        client.filter.streams = null
        break
      default:
        return false
    }
    client.send(
      this.makeEvent('control', 'control', {
        clientId,
        paused: client.paused,
        channels: client.filter.channels ? [...client.filter.channels] : null,
        streams: client.filter.streams ? [...client.filter.streams] : null,
      }),
    )
    return true
  }

  broadcast(
    type: string,
    stream: StreamEvent['stream'],
    data: unknown,
    opts: { channels?: string[] } = {},
  ): void {
    const event = this.makeEvent(type, stream, data)
    let sent = 0
    for (const client of this.clients.values()) {
      if (client.filter.streams && !client.filter.streams.has(stream)) continue

      let payload = data
      if (type === 'telemetry' && opts.channels && client.filter.channels) {
        const original = data as { channels: Record<string, unknown> }
        const filtered: Record<string, unknown> = {}
        for (const ch of opts.channels) {
          if (client.filter.channels.has(ch) && ch in original.channels) filtered[ch] = original.channels[ch]
        }
        if (Object.keys(filtered).length === 0) continue
        payload = { ...original, channels: filtered }
      } else if (opts.channels && opts.channels.length > 0 && client.filter.channels) {
        if (!opts.channels.some((ch) => client.filter.channels!.has(ch))) continue
      }

      if (client.paused) {
        client.droppedWhilePaused++
        this.metrics.inc('stream.droppedWhilePaused')
        continue
      }
      try {
        client.send(payload === data ? event : { ...event, data: payload })
        sent++
      } catch (err) {
        log('warn', 'stream client send failed, removing client', { clientId: client.id, error: String(err) })
        this.removeClient(client.id)
        try {
          client.close()
        } catch {
          /* ignore */
        }
      }
    }
    this.metrics.inc('stream.eventsBroadcast')
    this.metrics.inc('stream.eventsSent', sent)
  }

  private heartbeat(): void {
    const ev = this.makeEvent('heartbeat', 'health', { ts: nowIso(), sequence: this.sequence })
    for (const client of this.clients.values()) {
      try {
        client.send(ev)
      } catch {
        this.removeClient(client.id)
      }
    }
  }

  private updateClientMetrics(): void {
    let sse = 0
    let ws = 0
    for (const c of this.clients.values()) {
      if (c.kind === 'sse') sse++
      else ws++
    }
    this.metrics.set('stream.sseClients', sse)
    this.metrics.set('stream.wsClients', ws)
  }

  /** Handle HTTP upgrade to /ws with optional token auth and channel filters. */
  handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (url.pathname !== '/ws') {
      socket.destroy()
      return
    }
    const token = url.searchParams.get('token') ?? this.bearer(req)
    if (!this.canConnect(token)) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n')
      socket.destroy()
      return
    }
    const channels = url.searchParams.get('channels')?.split(',').map((s) => s.trim()).filter(Boolean)
    const streams = url.searchParams.get('streams')?.split(',').map((s) => s.trim()).filter(Boolean)

    this.wss.handleUpgrade(req, socket, head, (ws: WebSocket) => {
      const send = (event: StreamEvent) => {
        if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(event))
      }
      const client = this.addClient('ws', send, () => ws.close(), channels, streams)
      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(String(raw)) as { type?: string; channels?: string[]; streams?: string[] }
          if (msg.type === 'pause') this.control(client.id, 'pause')
          else if (msg.type === 'resume') this.control(client.id, 'resume')
          else if (msg.type === 'subscribe') this.control(client.id, 'subscribe', msg)
          else if (msg.type === 'unsubscribe') this.control(client.id, 'unsubscribe', msg)
          else if (msg.type === 'reset') this.control(client.id, 'reset')
          else if (msg.type === 'ping') send(this.makeEvent('pong', 'control', { ts: nowIso() }))
          else send(this.makeEvent('error', 'control', { code: 'UNKNOWN_MESSAGE', message: 'Unsupported message type' }))
        } catch {
          send(this.makeEvent('error', 'control', { code: 'INVALID_JSON', message: 'Message must be JSON' }))
        }
      })
      ws.on('close', () => this.removeClient(client.id))
      ws.on('error', () => this.removeClient(client.id))
    })
  }

  private bearer(req: IncomingMessage): string | null {
    const auth = req.headers.authorization
    if (!auth) return null
    const m = /^Bearer\s+(.+)$/i.exec(auth)
    return m ? m[1].trim() : null
  }

  close(): void {
    if (this.pingTimer) clearInterval(this.pingTimer)
    for (const c of this.clients.values()) {
      try {
        c.close()
      } catch {
        /* ignore */
      }
    }
    this.clients.clear()
    this.wss.close()
  }
}

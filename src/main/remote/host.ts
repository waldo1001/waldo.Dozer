import { chmodSync, lstatSync, mkdirSync, rmSync, statSync } from 'node:fs'
import net from 'node:net'
import { dirname } from 'node:path'
import type { SessionSummary } from '../../shared/contracts'
import { MAX_ANSWER_BYTES, MAX_FRAME_BYTES, MAX_REMOTE_CLIENTS, MAX_WATCH_CLIENTS, REMOTE_PROTOCOL, RESULT_PART_BYTES, type RemoteFrame } from '../../shared/remote'
import type { RemoteClass, RemoteEventClass } from '../../shared/remoteClasses'
import { LINK_CALL_PREFIX, type LinkMethod } from '../../shared/remoteLinks'
import { createFrameDecoder, encodeFrame } from './frames'
import { cleanComputerName } from './peers'

export interface RemoteHostDeps {
  socketPath: string
  appVersion: string
  name: string
  testCopy: boolean
  dispatch(channel: string, args: unknown[]): Promise<unknown>
  classOf(channel: string): RemoteClass
  eventClassOf(event: string): RemoteEventClass
  onClients(count: number): void
  now(): number
  /** How often the silence check runs. Default 1000; a test makes it shorter. */
  checkEveryMs?: number
  /** Slice 126a: the ceiling of one answer. Default `MAX_ANSWER_BYTES`; a test makes it small. */
  maxAnswerBytes?: number
  /** How long a slow client gets to read its `bye` before the socket is cut. Default 2000; a test on a loaded machine needs longer. */
  slowClientGraceMs?: number
  /** Slice 134: adds `originKey` to the summaries of `sessions:listOpen` and `session:summary`. A throw leaves the summary as is. */
  decorate?(summary: SessionSummary): SessionSummary
  /** Slice 258a (B3.2): the answer to a `links:` call of a client, watch or full. */
  links?(clientKey: string, method: string, payload: unknown): Promise<unknown>
  /** Slice 258a: a client said hello or went away. */
  onPeers?(): void
}
export interface RemoteHost {
  start(): Promise<void>
  send(event: string, payload: unknown): void
  stop(): Promise<void>
  /** The attached (full) clients; a watch client is not counted. */
  clients(): number
  /** Slice 127a (decision 1494): attached and watch clients together, what the host's own silence is judged on. */
  connected(): number
  /** Slice 258a (B3.3): a `links:` call to one client; rejects when the client goes away. */
  call(clientKey: string, method: LinkMethod, payload: unknown): Promise<unknown>
  /** The clients that said hello, watch and full, with the name each announced. */
  peers(): Array<{ key: string; name: string; since: number }>
}

/** A unix socket path holds at most 103 bytes on macOS. */
const MAX_SOCKET_PATH_BYTES = 103
/** B2.6: a client that cannot take its bytes (64 MiB unsent) is dropped. */
const MAX_UNSENT_BYTES = 64 * 1024 * 1024
/** B2.7: a client that sent nothing for this long is closed. */
const SILENCE_MS = 45_000
/** Slice 127a: the one method a watch connection may invoke; slice 215 (B3.1, decision 1497 extended): and the list of operators. */
export const WATCH_CHANNELS: readonly string[] = ['sessions:listOpen', 'operators:list']

const isDozerSummary = (value: unknown): boolean => typeof value === 'object' && value !== null && (value as { origin?: unknown }).origin === 'dozer'

interface Client {
  socket: net.Socket
  attached: boolean
  /** Slice 127a (decision 1497): hello said `role: 'watch'`: only `sessions:listOpen` and `session:summary` of Dozer sessions. */
  watch: boolean
  lastSeen: number
  closed: boolean
  key: string
  /** The name of the hello, and when it arrived. */
  name: string
  since: number
  /** Slice 258a: the calls this host made to the client, by their own id from 1. */
  calls: Map<number, { resolve(value: unknown): void; reject(error: Error): void }>
  nextCall: number
}

const modeOf = (path: string): number => statSync(path).mode & 0o777

/** Is something serving on this path? Resolves `true` for a connect that works, `false` for ECONNREFUSED or ENOENT, rejects otherwise. */
function isServed(path: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const probe = net.connect(path)
    probe.once('connect', () => {
      probe.destroy()
      resolve(true)
    })
    probe.once('error', (error: NodeJS.ErrnoException) => {
      probe.destroy()
      if (error.code === 'ECONNREFUSED' || error.code === 'ENOENT') resolve(false)
      else reject(new Error(`The socket could not be checked: ${error.code ?? error.message}`))
    })
  })
}

/**
 * Slice 122, B2: the socket a host serves on. The folder is 0700 and the socket 0600 (both read back); no TCP port. A client's
 * `invoke` runs `dispatch` only for a channel of class `forwarded`; events of class `forwarded` go to every attached client.
 * Never pipes a socket into itself (SDK-FACTS: it stalls).
 */
export function createRemoteHost(deps: RemoteHostDeps): RemoteHost {
  const all = new Set<Client>()
  let server: net.Server | null = null
  let timer: NodeJS.Timeout | null = null
  let stopping = false
  let accepted = 0

  /** The client is gone: the calls made to it end, and whoever lists the peers hears of it. */
  function leftClient(client: Client): void {
    const waiting = [...client.calls.values()]
    client.calls.clear()
    for (const call of waiting) call.reject(new Error(`The connection to ${client.name} was lost.`))
    if (!stopping) deps.onPeers?.()
  }

  const attachedCount = (): number => [...all].filter((c) => c.attached && !c.watch && !c.closed).length
  /** Slice 134 (P5): the summary with the optional `decorate` applied; the summary as it was when `decorate` throws. */
  function safeDecorate(summary: SessionSummary): SessionSummary {
    if (!deps.decorate) return summary
    try {
      return deps.decorate(summary)
    } catch {
      return summary
    }
  }

  const watchCount = (): number => [...all].filter((c) => c.attached && c.watch && !c.closed).length

  function drop(client: Client): void {
    if (client.closed) return
    client.closed = true
    const wasPeer = client.attached
    const wasAttached = client.attached && !client.watch
    client.attached = false
    all.delete(client)
    client.socket.destroy()
    if (wasPeer) leftClient(client)
    if (wasAttached && !stopping) deps.onClients(attachedCount())
  }

  /** Writes one frame. A client with 64 MiB unsent gets `bye`, `slow client`, and goes. Returns what the socket said: `false` means wait for `drain`. */
  function write(client: Client, line: string): boolean {
    if (client.closed) return true
    if (client.socket.writableLength > MAX_UNSENT_BYTES) {
      goodbye(client, 'slow client')
      return true
    }
    return client.socket.write(line)
  }

  /** Resolves on the socket's `drain`, or when it closes (the remaining parts are then dropped). */
  function drained(client: Client): Promise<void> {
    return new Promise((resolve) => {
      const done = (): void => {
        client.socket.off('drain', done)
        client.socket.off('close', done)
        resolve()
      }
      client.socket.once('drain', done)
      client.socket.once('close', done)
    })
  }

  /** Slice 126a (P4): the pieces of one big answer, one at a time; the next only after `drain`. Other frames may go between parts. */
  async function writeParts(client: Client, id: number, text: string): Promise<void> {
    const total = Math.ceil(text.length / RESULT_PART_BYTES)
    for (let seq = 0; seq < total; seq++) {
      if (client.closed) return
      const data = text.slice(seq * RESULT_PART_BYTES, (seq + 1) * RESULT_PART_BYTES)
      const ok = write(client, encodeFrame({ t: 'result-part', id, seq, total, data }))
      if (!ok && seq < total - 1) await drained(client)
    }
  }

  function goodbye(client: Client, reason: 'host quit' | 'slow client'): void {
    if (client.closed) return
    const wasPeer = client.attached
    const wasAttached = client.attached && !client.watch
    client.attached = false
    if (wasPeer) leftClient(client)
    client.socket.end(encodeFrame({ t: 'bye', reason }))
    const kill = setTimeout(() => drop(client), reason === 'slow client' ? (deps.slowClientGraceMs ?? 2000) : 500)
    kill.unref()
    client.socket.once('close', () => clearTimeout(kill))
    if (wasAttached && !stopping) deps.onClients(attachedCount())
  }

  function refuse(client: Client, reason: 'versions differ' | 'too many clients' | 'test copy'): void {
    client.socket.end(encodeFrame({ t: 'refused', reason, appVersion: deps.appVersion }))
    setTimeout(() => drop(client), 500).unref()
  }

  function onHello(client: Client, frame: Extract<RemoteFrame, { t: 'hello' }>): void {
    if (frame.testCopy !== deps.testCopy) return refuse(client, 'test copy')
    if (frame.protocol !== REMOTE_PROTOCOL || frame.appVersion !== deps.appVersion) return refuse(client, 'versions differ')
    const watch = frame.role === 'watch'
    if (watch ? watchCount() >= MAX_WATCH_CLIENTS : attachedCount() >= MAX_REMOTE_CLIENTS) return refuse(client, 'too many clients')
    client.attached = true
    client.watch = watch
    client.name = cleanComputerName(frame.name)
    client.since = deps.now()
    write(client, encodeFrame({ t: 'hello', protocol: REMOTE_PROTOCOL, appVersion: deps.appVersion, name: deps.name, testCopy: deps.testCopy }))
    if (!watch) deps.onClients(attachedCount())
    deps.onPeers?.()
  }

  async function onInvoke(client: Client, frame: Extract<RemoteFrame, { t: 'invoke' }>): Promise<void> {
    const answer = (result: RemoteFrame): void => {
      const line = encodeFrame(result)
      const bytes = Buffer.byteLength(line)
      if (bytes <= RESULT_PART_BYTES) return void write(client, line)
      if (bytes > (deps.maxAnswerBytes ?? MAX_ANSWER_BYTES)) return void write(client, encodeFrame({ t: 'result', id: frame.id, ok: false, error: 'The answer is too large.' }))
      void writeParts(client, frame.id, line.slice(0, -1))
    }
    // Slice 258a (B3.2): a link call comes first: watch and full clients alike, and it is no method of the window, so `classOf` never sees it.
    if (frame.channel.startsWith(LINK_CALL_PREFIX)) {
      if (!deps.links) return answer({ t: 'result', id: frame.id, ok: false, error: 'Not available from another computer.' })
      try {
        answer({ t: 'result', id: frame.id, ok: true, value: await deps.links(client.key, frame.channel.slice(LINK_CALL_PREFIX.length), frame.args[0]) })
      } catch (error) {
        answer({ t: 'result', id: frame.id, ok: false, error: error instanceof Error ? error.message : String(error) })
      }
      return
    }
    if (client.watch && !WATCH_CHANNELS.includes(frame.channel)) return answer({ t: 'result', id: frame.id, ok: false, error: 'Not available to a watch connection.' })
    let cls: RemoteClass
    try {
      cls = deps.classOf(frame.channel)
    } catch (error) {
      return answer({ t: 'result', id: frame.id, ok: false, error: error instanceof Error ? error.message : String(error) })
    }
    if (cls !== 'forwarded') return answer({ t: 'result', id: frame.id, ok: false, error: 'Not available from another computer.' })
    try {
      let value = await deps.dispatch(frame.channel, frame.args)
      // Slice 127a (decision 1490): the attach list is the Dozer sessions only; imported ones (94,891 on the real mini) never cross.
      if (frame.channel === 'sessions:list' && Array.isArray(value)) value = value.filter(isDozerSummary)
      // Slice 134 (P5): the open list gets the repo identity of each session; nothing else is decorated.
      if (frame.channel === 'sessions:listOpen' && typeof value === 'object' && value !== null && Array.isArray((value as { sessions?: unknown }).sessions)) {
        value = { ...(value as { sessions: SessionSummary[] }), sessions: (value as { sessions: SessionSummary[] }).sessions.map(safeDecorate) }
      }
      try {
        answer({ t: 'result', id: frame.id, ok: true, value })
      } catch (error) {
        // JSON.stringify refused the value (a BigInt, a cycle): the caller still gets an answer.
        answer({ t: 'result', id: frame.id, ok: false, error: error instanceof Error ? error.message : String(error) })
      }
    } catch (error) {
      answer({ t: 'result', id: frame.id, ok: false, error: error instanceof Error ? error.message : String(error) })
    }
  }

  function onFrame(client: Client, frame: RemoteFrame): void {
    if (!client.attached) {
      if (frame.t === 'hello') return onHello(client, frame)
      return drop(client) // the first frame must be hello
    }
    switch (frame.t) {
      case 'ping':
        return void write(client, encodeFrame({ t: 'ping' }))
      case 'invoke':
        void onInvoke(client, frame)
        return
      case 'result': {
        // Slice 258a (B3.3): the answer to a call this host made; an unknown id is ignored.
        const call = client.calls.get(frame.id)
        if (!call) return
        client.calls.delete(frame.id)
        if (frame.ok) call.resolve(frame.value)
        else call.reject(new Error(frame.error))
        return
      }
      default:
        return drop(client) // a second hello, or a frame only a host sends
    }
  }

  function accept(socket: net.Socket): void {
    const client: Client = { socket, attached: false, watch: false, lastSeen: deps.now(), closed: false, key: `c${++accepted}`, name: '', since: 0, calls: new Map(), nextCall: 1 }
    // A client that never said hello and is being refused is already ending; it is counted by nobody.
    all.add(client)
    const decoder = createFrameDecoder(
      (frame) => onFrame(client, frame),
      () => drop(client)
    )
    socket.on('data', (chunk) => {
      client.lastSeen = deps.now()
      if (!client.closed) decoder.push(chunk)
    })
    socket.on('error', () => drop(client))
    socket.on('close', () => drop(client))
  }

  async function prepare(): Promise<void> {
    const path = deps.socketPath
    if (Buffer.byteLength(path) > MAX_SOCKET_PATH_BYTES) throw new Error('The path of the socket is too long.')
    const dir = dirname(path)
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    chmodSync(dir, 0o700)
    if (modeOf(dir) !== 0o700) throw new Error('The socket could not be made private.')
    let exists = true
    try {
      lstatSync(path)
    } catch {
      exists = false
    }
    if (exists) {
      if (await isServed(path)) throw new Error('Another copy already serves on this folder.')
      rmSync(path, { force: true })
    }
  }

  return {
    async start() {
      if (server) return
      stopping = false
      await prepare()
      const next = net.createServer(accept)
      await new Promise<void>((resolve, reject) => {
        next.once('error', reject)
        next.listen(deps.socketPath, () => {
          next.off('error', reject)
          resolve()
        })
      })
      try {
        chmodSync(deps.socketPath, 0o600)
        if (modeOf(deps.socketPath) !== 0o600 || modeOf(dirname(deps.socketPath)) !== 0o700) throw new Error('The socket could not be made private.')
      } catch (error) {
        await new Promise<void>((resolve) => next.close(() => resolve()))
        rmSync(deps.socketPath, { force: true })
        throw error instanceof Error && error.message === 'The socket could not be made private.' ? error : new Error('The socket could not be made private.')
      }
      next.on('error', () => undefined)
      server = next
      timer = setInterval(() => {
        const now = deps.now()
        for (const client of [...all]) if (now - client.lastSeen >= SILENCE_MS) drop(client)
      }, deps.checkEveryMs ?? 1000)
      timer.unref()
    },

    send(event, payload) {
      if (deps.eventClassOf(event) !== 'forwarded') return
      const targets = [...all].filter((c) => c.attached)
      if (targets.length === 0) return
      // Slice 134: only with a client to send to (the decorate reads a file), and before encoding.
      if (event === 'session:summary' && isDozerSummary(payload)) payload = safeDecorate(payload as SessionSummary)
      let line: string
      try {
        line = encodeFrame({ t: 'event', event, payload })
      } catch {
        return // a payload JSON cannot hold is dropped, never thrown into the emitter
      }
      // A watch client sees only the summaries of Dozer sessions (decision 1497); everything else is dropped for it.
      // Slice 215 (B3.1): and the list of operators when it changes (`operators:memory-changed` stays with the full clients).
      const watchSees = (event === 'session:summary' && isDozerSummary(payload)) || event === 'operators:changed'
      for (const client of targets) if (!client.watch || watchSees) write(client, line)
    },

    async stop() {
      const closing = server
      if (!closing) return
      server = null
      stopping = true
      if (timer) clearInterval(timer)
      timer = null
      const done = new Promise<void>((resolve) => closing.close(() => resolve()))
      for (const client of [...all]) {
        if (client.closed) continue
        const wasPeer = client.attached
        client.attached = false
        if (wasPeer) leftClient(client)
        client.socket.end(encodeFrame({ t: 'bye', reason: 'host quit' }))
        setTimeout(() => drop(client), 300).unref()
      }
      await Promise.race([done, new Promise<void>((r) => setTimeout(r, 1500).unref())])
      for (const client of [...all]) drop(client)
      rmSync(deps.socketPath, { force: true })
    },

    clients: attachedCount,
    connected: () => attachedCount() + watchCount(),

    call(clientKey, method, payload) {
      const client = [...all].find((c) => c.key === clientKey && c.attached && !c.closed)
      if (!client) return Promise.reject(new Error('The connection was lost.'))
      const id = client.nextCall++
      return new Promise<unknown>((resolve, reject) => {
        const line = encodeFrame({ t: 'invoke', id, channel: `${LINK_CALL_PREFIX}${method}`, args: [payload] })
        if (Buffer.byteLength(line) > MAX_FRAME_BYTES) return reject(new Error('The request is too large.'))
        client.calls.set(id, { resolve, reject })
        write(client, line)
      })
    },

    peers: () => [...all].filter((c) => c.attached && !c.closed).map((c) => ({ key: c.key, name: c.name, since: c.since }))
  }
}

import { MAX_ANSWER_BYTES, MAX_FRAME_BYTES, REMOTE_PROTOCOL, type RemoteFrame, type RemoteHostEntry, type RemoteState, type RemoteStatus } from '../../shared/remote'
import type { SessionSummary } from '../../shared/contracts'
import type { Device } from '../../shared/device'
import { EVENT_LISTS } from '../../shared/remoteClasses'
import { createFrameDecoder, encodeFrame, parseFrame } from './frames'
import { answerLinkInvoke } from './linkCalls'
import { cleanComputerName } from './peers'
import { retryDelay } from './reconnect'

/** What the client needs of the `ssh` child (`ChildProcess` fits). Tests pass pass-through streams. */
export interface SshChild {
  stdin: NodeJS.WritableStream
  stdout: NodeJS.ReadableStream
  stderr: NodeJS.ReadableStream
  kill(signal: NodeJS.Signals): void
  on(event: 'exit' | 'error', listener: (arg: unknown) => void): void
}

export interface RemoteClientDeps {
  /** Throws the Error of B3.3 (`That is not an ssh target.`, `A test copy attaches only through a fake ssh.`) or B3.5. */
  spawn(host: RemoteHostEntry): SshChild
  appVersion: string
  /** This Mac's name, sent in `hello`. */
  name: string
  /** Slice 149: the word for this computer in the texts; default Mac. */
  device?: Device
  testCopy: boolean
  onEvent(event: string, payload: unknown): void
  onStatus(status: RemoteStatus): void
  /** B3.7: the window must show another side now (close the other windows, reload the main one). */
  onSwitch(): void
  saveAttached(id: string | null): void
  localWaiting(): number
  setTimer(fn: () => void, ms: number): () => void
  now(): number
  // 122f:
  /** B6.3: the stored host; the client starts in `reconnecting` and the first try runs at once. */
  initialHost?: RemoteHostEntry | null
  /** B6.4: the main window last finished loading while `attached`. Absent: false (a reconnect reloads). */
  loadedAttached?(): boolean
  /** B6.5 and B6.8 (beyond the interface of the spec, named in the report): the host's session list of a catch-up, before its summaries are passed on. */
  onCatchUp?(sessions: SessionSummary[], hostName: string): void
  /** Slice 258a (B3.4): a `links:` call of the host. */
  onLinkCall?(host: RemoteHostEntry, method: string, payload: unknown): Promise<unknown>
  // 126a:
  /** Decision 1487: every failed remote call is logged here (channel and error text, never arguments or results). The app passes its `log`. */
  log?(level: 'warn', scope: string, message: string, data: Record<string, unknown>): void
  /** The ceiling of one joined answer in characters. Default `MAX_ANSWER_BYTES`; a test makes it small. */
  maxAnswerBytes?: number
}

export interface RemoteClient {
  attach(host: RemoteHostEntry): Promise<RemoteStatus>
  detach(): Promise<RemoteStatus>
  invoke(channel: string, args: unknown[]): Promise<unknown>
  status(): RemoteStatus
  /** B3.11: ends the child, keeps the stored id, changes no state. */
  stop(): Promise<void>
  /** B6.2: while `reconnecting` and waiting for the next try, tries at once. */
  retryNow(): void
  /** Slice 258a: the name the host sent in its hello, while attached; else null. */
  announced(): string | null
}

/** B3.5: the answer to `hello` is awaited this long. */
const HELLO_TIMEOUT_MS = 15_000
/** B3.9: a ping every 15 s; a host that sent nothing for 45 s is gone. */
const PING_EVERY_MS = 15_000
const SILENCE_MS = 45_000
/** B3.6: SIGTERM first, SIGKILL after 3 s. */
const KILL_AFTER_MS = 3_000
const DETAIL_MAX = 300
const STDERR_KEEP = 8192

interface Pending {
  /** Slice 126a: the pieces of a big answer that arrived so far. */
  parts: { next: number; total: number; chunks: string[]; chars: number } | null
  resolve(value: unknown): void
  reject(error: Error): void
}

interface Conn {
  host: RemoteHostEntry
  child: SshChild
  phase: 'hello' | 'live'
  /** Slice 258a: the name of the host's hello. */
  announced: string
  lastSeen: number
  pending: Map<number, Pending>
  nextId: number
  stderr: string
  /** The attach promise's resolver while the connection is in its `hello` phase. */
  settle: ((status: RemoteStatus) => void) | null
  cancelHello: (() => void) | null
  cancelTick: (() => void) | null
  cancelKill: (() => void) | null
  /** A try of the retries (B6.2), not an `attach` call: its failure schedules the next try instead of ending in `failed`. */
  retrying: boolean
  /** We ended it (detach, failure, stop, replacement): its further events are not a lost connection. */
  killed: boolean
  exited: boolean
  exitWaiters: Array<() => void>
}

function lastLine(text: string): string | null {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '')
  const line = lines[lines.length - 1]
  return line === undefined ? null : line.slice(0, DETAIL_MAX)
}

/**
 * Slice 122, B3: the client side of a remote host. One connection at most, through the user's own ssh child; the window shows the
 * host while `showsHost`. Pure of Electron: spawn, timers, clock and the effects of a change are injected.
 */
export function createRemoteClient(deps: RemoteClientDeps): RemoteClient {
  let state: RemoteState = 'detached'
  /** B6.2: the host the retries aim at while `reconnecting`, and how many tries failed since the loss. */
  let reconnectHost: RemoteHostEntry | null = null
  let attempt = 0
  let cancelRetry: (() => void) | null = null
  let stopped = false
  let hostId: string | null = null
  let name: string | null = null
  let error: string | null = null
  let detail: string | null = null
  let conn: Conn | null = null
  /** The host the window shows now (it changes when `onSwitch` runs). */
  let shownId: string | null = deps.initialHost?.id ?? null

  const showsHost = (): boolean => state === 'attached' || state === 'reconnecting'
  const status = (): RemoteStatus => ({ supported: true, state, showsHost: showsHost(), hostId, name, error, detail, localWaiting: deps.localWaiting() })
  const publish = (): void => deps.onStatus(status())
  /** B3.7: when the host the window should show differs from the one it shows, the window switches. */
  const syncWindow = (): void => {
    const now = showsHost() ? hostId : null
    if (now === shownId) return
    shownId = now
    deps.onSwitch()
  }

  const rejectPending = (c: Conn, message: string): void => {
    const waiting = [...c.pending.values()]
    c.pending.clear()
    for (const p of waiting) p.reject(new Error(message))
  }

  /** SIGTERM now, SIGKILL after 3 s unless it exited; resolves when the child is gone (or SIGKILL was sent). */
  function endChild(c: Conn): Promise<void> {
    c.cancelHello?.()
    c.cancelTick?.()
    c.cancelHello = null
    c.cancelTick = null
    const done = new Promise<void>((resolve) => {
      if (c.exited) resolve()
      else c.exitWaiters.push(resolve)
    })
    if (c.killed) return done
    c.killed = true
    if (c.exited) return done
    try {
      c.child.kill('SIGTERM')
    } catch {
      // already gone
    }
    c.cancelKill = deps.setTimer(() => {
      c.cancelKill = null
      if (c.exited) return
      try {
        c.child.kill('SIGKILL')
      } catch {
        // already gone
      }
      markExited(c)
    }, KILL_AFTER_MS)
    return done
  }

  function markExited(c: Conn): void {
    if (c.exited) return
    c.exited = true
    c.cancelKill?.()
    c.cancelKill = null
    const waiters = c.exitWaiters.splice(0)
    for (const w of waiters) w()
  }

  /** The attach ended without a connection: `failed` with the text, the window back on this Mac. */
  function failAttach(c: Conn | null, message: string): RemoteStatus {
    const settle = c?.settle ?? null
    if (c) {
      c.settle = null
      void endChild(c)
      if (conn === c) conn = null
    }
    state = 'failed'
    error = message
    detail = c ? lastLine(c.stderr) : null
    hostId = null
    name = null
    publish()
    syncWindow()
    const result = status()
    settle?.(result)
    return result
  }

  /** B6.2: waits `retryDelay(attempt)`, then tries again; one wait at a time. */
  function scheduleRetry(): void {
    cancelRetry?.()
    cancelRetry = null
    if (stopped || state !== 'reconnecting') return
    cancelRetry = deps.setTimer(() => {
      cancelRetry = null
      tryConnect()
    }, retryDelay(attempt))
  }

  /** B6.2: one try is the attach of B3.5 (spawn, hello), without the state `connecting`: the window keeps showing the host. */
  function tryConnect(): void {
    const host = reconnectHost
    if (host === null || state !== 'reconnecting' || conn !== null || stopped) return
    let child: SshChild
    try {
      child = deps.spawn(host)
    } catch (e) {
      detail = e instanceof Error ? e.message.slice(0, DETAIL_MAX) : String(e).slice(0, DETAIL_MAX)
      attempt++
      publish()
      scheduleRetry()
      return
    }
    open(host, child, () => undefined, true)
  }

  /** A try ended without a connection (the child ended, no answer in 15 s, an answer that is no hello): the next try follows. */
  function retryFailed(c: Conn): void {
    if (conn === c) conn = null
    void endChild(c)
    const line = lastLine(c.stderr)
    const changed = line !== null && line !== detail
    if (line !== null) detail = line
    attempt++
    if (changed) publish()
    scheduleRetry()
  }

  /** A `refused` answer to a try ends the retries (B6.2): detached, the stored id cleared, `failed` with the answer's text. */
  function refuseRetry(c: Conn, text: string): void {
    reconnectHost = null
    cancelRetry?.()
    cancelRetry = null
    deps.saveAttached(null)
    failAttach(c, text)
  }

  /** The hello phase of `c` ended badly: a plain attach fails, a try of the retries goes on. */
  function helloFailed(c: Conn, message: string): void {
    if (c.retrying) retryFailed(c)
    else failAttach(c, message)
  }

  /**
   * B6.1: the connection of an attached client ended. The window keeps showing the host (`reconnecting`, no reload, `attachedId`
   * stays); pending calls reject; the retries start.
   */
  function lost(c: Conn): void {
    if (conn !== c) return
    const text = `The connection to ${c.host.name} was lost.`
    conn = null
    rejectPending(c, text)
    void endChild(c)
    // A connection that was lost again during its own catch-up counts as a failed try, so a host that dies at once is not hammered.
    attempt = state === 'reconnecting' ? attempt + 1 : 0
    state = 'reconnecting'
    reconnectHost = c.host
    hostId = c.host.id
    name = c.host.name
    error = null
    detail = lastLine(c.stderr)
    publish()
    scheduleRetry()
  }

  function hostRefusedText(c: Conn, frame: Extract<RemoteFrame, { t: 'refused' }>): string {
    const host = c.host.name
    if (frame.reason === 'versions differ') return `This ${deps.device ?? 'Mac'} runs Dozer ${deps.appVersion}, ${host} runs ${frame.appVersion}. Update both to the same version.`
    if (frame.reason === 'too many clients') return `${host} already has 4 computers attached.`
    return deps.testCopy ? `${host} is not a test copy.` : `${host} is a test copy.`
  }

  function becomeAttached(c: Conn): void {
    c.cancelHello?.()
    c.cancelHello = null
    c.phase = 'live'
    c.lastSeen = deps.now()
    scheduleTick(c)
    // B6.4: a try of the retries when the window still shows this host: it catches up in place when it finished loading while attached,
    // else it reloads once.
    if (c.retrying && shownId === c.host.id && (deps.loadedAttached?.() ?? false)) {
      void catchUp(c)
      return
    }
    finishAttached(c, c.retrying && shownId === c.host.id)
  }

  function finishAttached(c: Conn, reload: boolean): void {
    attempt = 0
    cancelRetry?.()
    cancelRetry = null
    reconnectHost = null
    state = 'attached'
    hostId = c.host.id
    name = c.host.name
    error = null
    detail = null
    if (!c.retrying) deps.saveAttached(c.host.id)
    publish()
    if (reload) {
      shownId = c.host.id
      deps.onSwitch()
    } else syncWindow()
    const settle = c.settle
    c.settle = null
    settle?.(status())
  }

  /**
   * B6.5: the window missed events while the connection was down. In this order: the host's sessions (the notice of B6.8 sees the list,
   * then one `session:summary` each), the schedules, the brain, and only then the status `attached`. The host buffers nothing.
   */
  async function catchUp(c: Conn): Promise<void> {
    const current = (): boolean => conn === c && !c.killed
    let list: SessionSummary[] | null = null
    try {
      const value = await call(c, 'sessions:list', [])
      if (Array.isArray(value)) list = value as SessionSummary[]
    } catch {
      // a host error for this call: the rest of the catch-up goes on; a lost connection is handled by `lost`
    }
    if (!current()) return
    if (list !== null) {
      deps.onCatchUp?.(list, c.host.name)
      for (const session of list) deps.onEvent('session:summary', session)
    }
    let schedules: unknown = null
    try {
      schedules = await call(c, 'schedules:list', [])
    } catch {
      // as above
    }
    if (!current()) return
    if (Array.isArray(schedules)) deps.onEvent('schedules:changed', schedules)
    // Slice 215 (B1.3): the operators of the host, as an `operators:changed` of the whole list.
    let operators: unknown = null
    try {
      operators = await call(c, 'operators:list', [])
    } catch {
      // as above
    }
    if (!current()) return
    if (Array.isArray(operators)) deps.onEvent('operators:changed', operators)
    deps.onEvent('brain:changed', {})
    finishAttached(c, false)
  }

  function write(c: Conn, frame: RemoteFrame): void {
    try {
      c.child.stdin.write(encodeFrame(frame))
    } catch {
      // the child is ending; its exit says so
    }
  }

  function scheduleTick(c: Conn): void {
    c.cancelTick = deps.setTimer(() => {
      c.cancelTick = null
      if (conn !== c || c.killed) return
      if (deps.now() - c.lastSeen > SILENCE_MS) return lost(c)
      write(c, { t: 'ping' })
      scheduleTick(c)
    }, PING_EVERY_MS)
  }

  function onFrame(c: Conn, frame: RemoteFrame): void {
    if (conn !== c || c.killed) return
    if (c.phase === 'hello') {
      if (frame.t === 'hello') {
        c.announced = cleanComputerName(frame.name)
        return becomeAttached(c)
      }
      if (frame.t === 'refused') {
        const text = hostRefusedText(c, frame)
        if (c.retrying) refuseRetry(c, text)
        else failAttach(c, text)
        return
      }
      helloFailed(c, `Could not reach ${c.host.name}.`)
      return
    }
    switch (frame.t) {
      case 'result': {
        const p = c.pending.get(frame.id)
        if (!p) return
        c.pending.delete(frame.id)
        if (frame.ok) p.resolve(frame.value)
        else p.reject(new Error(frame.error))
        return
      }
      case 'result-part':
        return onPart(c, frame)
      case 'event':
        // Only the events of the forwarded list pass: a host that sends this Mac's own kind (a quit request, settings) or a name nobody
        // listed is ignored.
        if (EVENT_LISTS.forwarded.includes(frame.event)) deps.onEvent(frame.event, frame.payload)
        return
      case 'ping':
        return
      case 'invoke':
        void answerLink(c, frame)
        return
      case 'bye':
        return lost(c)
      default:
        return lost(c) // a hello or a refusal after the handshake: not a host we understand
    }
  }

  /** Slice 258a (B3.4): the host calls this computer. */
  async function answerLink(c: Conn, frame: Extract<RemoteFrame, { t: 'invoke' }>): Promise<void> {
    const onLinkCall = deps.onLinkCall
    const line = await answerLinkInvoke(frame, onLinkCall && ((method, payload) => onLinkCall(c.host, method, payload)))
    if (conn !== c || c.killed) return
    try {
      c.child.stdin.write(line)
    } catch {
      // the child is ending; its exit says so
    }
  }

  /** Slice 126a: the pieces of one answer are kept in order; the last one joins them into the `result` the call waits for. */
  function onPart(c: Conn, frame: Extract<RemoteFrame, { t: 'result-part' }>): void {
    const p = c.pending.get(frame.id)
    if (!p) return // an unknown id (a call that ended already): ignored
    const have = p.parts ?? { next: 0, total: frame.total, chunks: [], chars: 0 }
    if (frame.seq !== have.next || frame.total !== have.total) return lost(c) // out of order: a bad frame ends the connection
    p.parts = have
    have.next++
    have.chars += frame.data.length
    if (have.chars > (deps.maxAnswerBytes ?? MAX_ANSWER_BYTES)) {
      c.pending.delete(frame.id)
      p.reject(new Error('The answer is too large.'))
      return
    }
    have.chunks.push(frame.data)
    if (have.next < have.total) return
    c.pending.delete(frame.id)
    let joined: RemoteFrame | null = null
    try {
      joined = parseFrame(have.chunks.join(''))
    } catch {
      joined = null
    }
    have.chunks = []
    if (joined === null || joined.t !== 'result' || joined.id !== frame.id) {
      p.reject(new Error(`The connection to ${c.host.name} was lost.`))
      return lost(c)
    }
    if (joined.ok) p.resolve(joined.value)
    else p.reject(new Error(joined.error))
  }

  function onEnded(c: Conn, how: 'exit' | 'error', arg: unknown): void {
    if (how === 'exit') markExited(c)
    if (c.killed || conn !== c) return
    if (c.phase === 'live') return lost(c)
    if (c.retrying) return retryFailed(c)
    if (how === 'error' && (arg as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') {
      failAttach(c, deps.device === 'PC' ? 'ssh was not found on this PC. Turn on OpenSSH Client in Settings, System, Optional features.' : 'ssh was not found on this Mac.')
      return
    }
    const text = c.stderr
    // 255 is ssh itself failing (a host that does not answer, a warning about a key file): always `Could not reach`, whatever stderr
    // says. macOS `nc -U` says nothing for a socket that is missing or refuses (observed, SDK-FACTS) and exits 1, which ssh passes on;
    // so exit 1 counts like the two texts of B3.5.
    if (how === 'exit' && arg !== 255 && (text.includes('No such file or directory') || text.includes('Connection refused') || arg === 1)) {
      failAttach(c, `${c.host.name} does not accept other computers. Turn on Remote access in its Settings.`)
      return
    }
    failAttach(c, `Could not reach ${c.host.name}.`)
  }

  function open(host: RemoteHostEntry, child: SshChild, settle: (status: RemoteStatus) => void, retrying = false): void {
    const c: Conn = {
      host,
      child,
      phase: 'hello',
      announced: '',
      lastSeen: deps.now(),
      pending: new Map(),
      nextId: 1,
      stderr: '',
      settle,
      retrying,
      cancelHello: null,
      cancelTick: null,
      cancelKill: null,
      killed: false,
      exited: false,
      exitWaiters: []
    }
    conn = c
    const decoder = createFrameDecoder(
      (frame) => onFrame(c, frame),
      () => {
        if (c.phase === 'hello') helloFailed(c, `Could not reach ${host.name}.`)
        else lost(c)
      }
    )
    child.stdout.on('data', (chunk: Buffer | string) => {
      c.lastSeen = deps.now()
      decoder.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
    })
    child.stderr.on('data', (chunk: Buffer | string) => {
      c.stderr = (c.stderr + chunk.toString()).slice(-STDERR_KEEP)
    })
    child.stdin.on('error', () => undefined)
    child.on('exit', (code) => onEnded(c, 'exit', code))
    child.on('error', (e) => onEnded(c, 'error', e))
    c.cancelHello = deps.setTimer(() => {
      c.cancelHello = null
      helloFailed(c, `Could not reach ${host.name}.`)
    }, HELLO_TIMEOUT_MS)
    write(c, { t: 'hello', protocol: REMOTE_PROTOCOL, appVersion: deps.appVersion, name: deps.name, testCopy: deps.testCopy })
  }

  /** One call on the connection `c` (a live one), whatever the state says: `invoke` and the catch-up use it. */
  function call(c: Conn, channel: string, args: unknown[]): Promise<unknown> {
    const id = c.nextId++
    let line: string
    try {
      line = encodeFrame({ t: 'invoke', id, channel, args })
    } catch (e) {
      return logged(channel, Promise.reject(e instanceof Error ? e : new Error(String(e))))
    }
    if (Buffer.byteLength(line) > MAX_FRAME_BYTES) return logged(channel, Promise.reject(new Error('The request is too large.')))
    return logged(
      channel,
      new Promise<unknown>((resolve, reject) => {
        c.pending.set(id, { parts: null, resolve, reject })
        try {
          c.child.stdin.write(line)
        } catch (e) {
          c.pending.delete(id)
          reject(e instanceof Error ? e : new Error(String(e)))
        }
      })
    )
  }

  /** Decision 1487: a call that ends with an error is logged once, with its channel and the error text. Never arguments or results. */
  function logged(channel: string, promise: Promise<unknown>): Promise<unknown> {
    return promise.then(
      (value) => value,
      (e: unknown) => {
        deps.log?.('warn', 'remote', 'remote call failed', { channel, error: e instanceof Error ? e.message : String(e) })
        throw e
      }
    )
  }

  const api: RemoteClient = {
    attach(host) {
      if (state === 'connecting') return Promise.reject(new Error('Already connecting.'))
      // Choosing the host the window is reconnecting to is "try now": the state stays `reconnecting`, the window keeps showing the host,
      // the stored id stays, and a try that gets hello catches up in place.
      if (state === 'reconnecting' && reconnectHost?.id === host.id) {
        api.retryNow()
        return Promise.resolve(status())
      }
      stopped = false
      const wasReconnecting = state === 'reconnecting'
      cancelRetry?.()
      cancelRetry = null
      reconnectHost = null
      const previous = conn
      if (previous || wasReconnecting) {
        // B3.5: attach while attached to another host detaches first, without a switch of its own.
        conn = null
        if (previous) {
          rejectPending(previous, `Not connected to ${previous.host.name}.`)
          void endChild(previous)
        }
        deps.saveAttached(null)
      }
      state = 'connecting'
      hostId = host.id
      name = host.name
      error = null
      detail = null
      publish()
      return new Promise<RemoteStatus>((resolve) => {
        let child: SshChild
        try {
          child = deps.spawn(host)
        } catch (e) {
          resolve(failAttach(null, e instanceof Error ? e.message : String(e)))
          return
        }
        open(host, child, resolve)
      })
    },

    async detach() {
      const c = conn
      if (state === 'connecting' && c) {
        conn = null
        const settle = c.settle
        c.settle = null
        void endChild(c)
        state = 'detached'
        hostId = null
        name = null
        error = null
        detail = null
        publish()
        syncWindow()
        settle?.(status())
        return status()
      }
      cancelRetry?.()
      cancelRetry = null
      reconnectHost = null
      if (state === 'attached' || state === 'reconnecting') {
        conn = null
        if (c) {
          rejectPending(c, `Not connected to ${c.host.name}.`)
          void endChild(c)
        }
        deps.saveAttached(null)
      } else if (state === 'detached') {
        return status()
      }
      state = 'detached'
      hostId = null
      name = null
      error = null
      detail = null
      publish()
      syncWindow()
      return status()
    },

    invoke(channel, args) {
      const c = conn
      if (state !== 'attached' || !c || c.phase !== 'live') return logged(channel, Promise.reject(new Error(`Not connected to ${name ?? 'the host'}.`)))
      return call(c, channel, args)
    },

    status,

    announced: () => (state === 'attached' && conn !== null && conn.phase === 'live' && !conn.killed ? conn.announced : null),

    stop() {
      stopped = true
      cancelRetry?.()
      cancelRetry = null
      const c = conn
      conn = null
      if (!c) return Promise.resolve()
      rejectPending(c, `Not connected to ${c.host.name}.`)
      const settle = c.settle
      c.settle = null
      const done = endChild(c)
      settle?.(status())
      return done
    },

    retryNow() {
      if (state !== 'reconnecting' || cancelRetry === null || conn !== null) return
      cancelRetry()
      cancelRetry = null
      tryConnect()
    }
  }

  // B6.3: a stored host: the window shows it before it exists, and the first try runs at once.
  const initial = deps.initialHost ?? null
  if (initial !== null) {
    state = 'reconnecting'
    hostId = initial.id
    name = initial.name
    reconnectHost = initial
    // The first try is not one of the retries: its failure waits `retryDelay(0)`, 1 s, like a loss does.
    attempt = -1
    publish()
    tryConnect()
  }
  return api
}

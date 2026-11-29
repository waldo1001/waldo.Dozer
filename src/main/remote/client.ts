import { MAX_FRAME_BYTES, REMOTE_PROTOCOL, type RemoteFrame, type RemoteHostEntry, type RemoteState, type RemoteStatus } from '../../shared/remote'
import { EVENT_LISTS } from '../../shared/remoteClasses'
import { createFrameDecoder, encodeFrame } from './frames'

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
  testCopy: boolean
  onEvent(event: string, payload: unknown): void
  onStatus(status: RemoteStatus): void
  /** B3.7: the window must show another side now (close the other windows, reload the main one). */
  onSwitch(): void
  saveAttached(id: string | null): void
  localWaiting(): number
  setTimer(fn: () => void, ms: number): () => void
  now(): number
}

export interface RemoteClient {
  attach(host: RemoteHostEntry): Promise<RemoteStatus>
  detach(): Promise<RemoteStatus>
  invoke(channel: string, args: unknown[]): Promise<unknown>
  status(): RemoteStatus
  /** B3.11: ends the child, keeps the stored id, changes no state. */
  stop(): Promise<void>
  /** 122f (B6.2): a retry at once. Nothing to retry in this part. */
  retryNow(): void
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
  resolve(value: unknown): void
  reject(error: Error): void
}

interface Conn {
  host: RemoteHostEntry
  child: SshChild
  phase: 'hello' | 'live'
  lastSeen: number
  pending: Map<number, Pending>
  nextId: number
  stderr: string
  /** The attach promise's resolver while the connection is in its `hello` phase. */
  settle: ((status: RemoteStatus) => void) | null
  cancelHello: (() => void) | null
  cancelTick: (() => void) | null
  cancelKill: (() => void) | null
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
  let hostId: string | null = null
  let name: string | null = null
  let error: string | null = null
  let detail: string | null = null
  let conn: Conn | null = null
  /** The host the window shows now (it changes when `onSwitch` runs). */
  let shownId: string | null = null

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

  /** B3.9: the connection of an attached client ended; this part detaches and says so (122f replaces it). */
  function lost(c: Conn): void {
    if (conn !== c) return
    const text = `The connection to ${c.host.name} was lost.`
    conn = null
    rejectPending(c, text)
    void endChild(c)
    deps.saveAttached(null)
    state = 'failed'
    error = text
    detail = lastLine(c.stderr)
    hostId = null
    name = null
    publish()
    syncWindow()
  }

  function hostRefusedText(c: Conn, frame: Extract<RemoteFrame, { t: 'refused' }>): string {
    const host = c.host.name
    if (frame.reason === 'versions differ') return `This Mac runs Claunes ${deps.appVersion}, ${host} runs ${frame.appVersion}. Update both to the same version.`
    if (frame.reason === 'too many clients') return `${host} already has 4 Macs attached.`
    return deps.testCopy ? `${host} is not a test copy.` : `${host} is a test copy.`
  }

  function becomeAttached(c: Conn): void {
    c.cancelHello?.()
    c.cancelHello = null
    c.phase = 'live'
    c.lastSeen = deps.now()
    state = 'attached'
    hostId = c.host.id
    name = c.host.name
    error = null
    detail = null
    deps.saveAttached(c.host.id)
    publish()
    syncWindow()
    scheduleTick(c)
    const settle = c.settle
    c.settle = null
    settle?.(status())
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
      if (frame.t === 'hello') return becomeAttached(c)
      if (frame.t === 'refused') {
        failAttach(c, hostRefusedText(c, frame))
        return
      }
      failAttach(c, `Could not reach ${c.host.name}.`)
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
      case 'event':
        // Only the events of the forwarded list pass: a host that sends this Mac's own kind (a quit request, settings) or a name nobody
        // listed is ignored.
        if (EVENT_LISTS.forwarded.includes(frame.event)) deps.onEvent(frame.event, frame.payload)
        return
      case 'ping':
        return
      case 'bye':
        return lost(c)
      default:
        return lost(c) // a hello, a refusal or an invoke after the handshake: not a host we understand
    }
  }

  function onEnded(c: Conn, how: 'exit' | 'error', arg: unknown): void {
    if (how === 'exit') markExited(c)
    if (c.killed || conn !== c) return
    if (c.phase === 'live') return lost(c)
    if (how === 'error' && (arg as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') {
      failAttach(c, 'ssh was not found on this Mac.')
      return
    }
    const text = c.stderr
    // 255 is ssh itself failing (a host that does not answer, a warning about a key file): always `Could not reach`, whatever stderr
    // says. macOS `nc -U` says nothing for a socket that is missing or refuses (observed, SDK-FACTS) and exits 1, which ssh passes on;
    // so exit 1 counts like the two texts of B3.5.
    if (how === 'exit' && arg !== 255 && (text.includes('No such file or directory') || text.includes('Connection refused') || arg === 1)) {
      failAttach(c, `${c.host.name} does not accept other Macs. Turn on Remote access in its Settings.`)
      return
    }
    failAttach(c, `Could not reach ${c.host.name}.`)
  }

  function open(host: RemoteHostEntry, child: SshChild, settle: (status: RemoteStatus) => void): void {
    const c: Conn = {
      host,
      child,
      phase: 'hello',
      lastSeen: deps.now(),
      pending: new Map(),
      nextId: 1,
      stderr: '',
      settle,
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
        if (c.phase === 'hello') failAttach(c, `Could not reach ${host.name}.`)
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
      failAttach(c, `Could not reach ${host.name}.`)
    }, HELLO_TIMEOUT_MS)
    write(c, { t: 'hello', protocol: REMOTE_PROTOCOL, appVersion: deps.appVersion, name: deps.name, testCopy: deps.testCopy })
  }

  return {
    attach(host) {
      if (state === 'connecting') return Promise.reject(new Error('Already connecting.'))
      const previous = conn
      if (previous) {
        // B3.5: attach while attached to another host detaches first, without a switch of its own.
        conn = null
        rejectPending(previous, `Not connected to ${previous.host.name}.`)
        void endChild(previous)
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
      if (state === 'attached' && c) {
        conn = null
        rejectPending(c, `Not connected to ${c.host.name}.`)
        void endChild(c)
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
      if (state !== 'attached' || !c || c.phase !== 'live') return Promise.reject(new Error(`Not connected to ${name ?? 'the host'}.`))
      const id = c.nextId++
      let line: string
      try {
        line = encodeFrame({ t: 'invoke', id, channel, args })
      } catch (e) {
        return Promise.reject(e instanceof Error ? e : new Error(String(e)))
      }
      if (Buffer.byteLength(line) > MAX_FRAME_BYTES) return Promise.reject(new Error('The request is too large.'))
      return new Promise<unknown>((resolve, reject) => {
        c.pending.set(id, { resolve, reject })
        try {
          c.child.stdin.write(line)
        } catch (e) {
          c.pending.delete(id)
          reject(e instanceof Error ? e : new Error(String(e)))
        }
      })
    },

    status,

    stop() {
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
      // 122f
    }
  }
}

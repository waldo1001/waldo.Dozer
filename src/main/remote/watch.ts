import type { Operator, SessionSummary } from '../../shared/contracts'
import { MAX_ANSWER_BYTES, MAX_FRAME_BYTES, REMOTE_PROTOCOL, type RemoteFrame, type RemoteHostEntry, type RemoteOpenGroup, type RemoteOperatorGroup } from '../../shared/remote'
import type { Device } from '../../shared/device'
import { EVENT_LISTS } from '../../shared/remoteClasses'
import type { SshChild } from './client'
import { createFrameDecoder, encodeFrame, parseFrame } from './frames'
import { answerLinkInvoke } from './linkCalls'
import { LINK_CALL_PREFIX, type LinkMethod } from '../../shared/remoteLinks'
import { openSessions } from './openList'
import { cleanComputerName } from './peers'
import { retryDelay } from './reconnect'

/** The same timing as the attach connection (122d, 122f): hello within 15 s, a ping every 15 s, 45 s of silence is a lost host, SIGKILL 3 s after SIGTERM. */
const HELLO_TIMEOUT_MS = 15_000
const PING_EVERY_MS = 15_000
const SILENCE_MS = 45_000
const KILL_AFTER_MS = 3_000
/** After a wake the live connections are pinged at once; a host that sent nothing within this long is lost (not the 45 s of a quiet host). */
const WAKE_CHECK_MS = 5_000
/** Slice 128a (decision 1510): a full connection that failed this many tries in a row is reported as `failed` (`<name> is not reachable.`); its tries go on. */
const FULL_UNREACHABLE_AFTER = 4

/** What a promoted (full) connection says about itself (slice 128a). */
export type FullState = 'open' | 'reconnecting' | 'failed'

export interface RemoteWatchDeps {
  /** The ssh child of one host (`spawnSsh` of `clientInstance`): the same command and the same fake-ssh rules as the attach connection. May throw. */
  spawn(host: RemoteHostEntry): SshChild
  appVersion: string
  /** This Mac's name, sent in `hello`. */
  name: string
  /** Slice 149: the word for this computer in the texts; default Mac. */
  device?: Device
  testCopy: boolean
  setTimer(fn: () => void, ms: number): () => void
  now(): number
  /** Some group changed (a state, a row). */
  onChange(): void
  /** A `session:summary` of a watched host was applied: the row before it (undefined: unknown until now) and the new one. Not called for the list taken at hello. */
  onSummary?(host: RemoteHostEntry, previous: SessionSummary | undefined, next: SessionSummary): void
  log?(level: 'warn', scope: string, message: string, data: Record<string, unknown>): void
  /** Slice 128a (decision 1502): the state of the full connection of `host` changed (not called for a watch connection). */
  onFull?(host: RemoteHostEntry, state: FullState, error: string | null): void
  /** Slice 128a: an event of the forwarded list that arrived over the full connection of `host` (a `session:summary` also updates the group). */
  onFullEvent?(host: RemoteHostEntry, event: string, payload: unknown): void
  /** Slice 258a (B3.4): a `links:` call of the host. */
  onLinkCall?(host: RemoteHostEntry, method: string, payload: unknown): Promise<unknown>
}

export interface RemoteWatch {
  /**
   * The hosts of Settings and the host the window shows now (null: this Mac). Starts a connection for a host without one, ends the
   * connection of a host that is gone or that the window shows.
   */
  sync(hosts: readonly RemoteHostEntry[], shownHostId: string | null): void
  /** One group per host in the order of `sync`, the shown host left out. With `thisMac` (the window is attached) a group `This Mac` comes first. No hosts: empty. */
  groups(thisMac: readonly SessionSummary[] | null): RemoteOpenGroup[]
  /**
   * Slice 215 (B3.3): one group per configured host that answered `operators:list` at least once, in the order of `sync`, the shown host left
   * out. The list is kept while the host is unreachable (memory only) and holds no removed operator.
   */
  operatorGroups(): RemoteOperatorGroup[]
  /** A try at once (`remote.retryWatch`). Does nothing while a try runs or for an unknown host. */
  retry(hostId: string): void
  /** Every open session of every watched host that is `open` (the dock badge counts them). */
  sessions(): SessionSummary[]
  /**
   * The Mac woke or its screen unlocked (122f, B6.2): an entry that waits for its retry tries at once (a refused host does not: its retries
   * ended); a live connection is pinged at once and is lost when the host says nothing within 5 s.
   */
  wake(): void
  /**
   * Slice 128a (decision 1502): the host whose connection is a full client now (null: none; at most one). Its watch connection ends and a
   * full one (hello without `role`) takes its place; the group keeps its rows and its state meanwhile. The host that had it goes back to watch.
   */
  setFull(hostId: string | null): void
  /** Slice 128a: one call over the full connection of `hostId`; rejects `Not connected to <name>.` while there is none that is live. */
  invoke(hostId: string, channel: string, args: unknown[]): Promise<unknown>
  /** Slice 258a (B3.5): a `links:` call over the live connection of `hostId`, watch or full; rejects `Not connected to <name>.` without one. */
  link(hostId: string, method: LinkMethod, payload: unknown): Promise<unknown>
  /** The name the host sent in its hello, while its connection is live; else null. */
  announced(hostId: string): string | null
  /** Ends every ssh child (SIGTERM, SIGKILL after 3 s) and every retry. */
  stop(): Promise<void>
}

interface Pending {
  next: number
  total: number
  chunks: string[]
  chars: number
}

interface CallPending {
  parts: { next: number; total: number; chunks: string[]; chars: number } | null
  resolve(value: unknown): void
  reject(error: Error): void
}

interface Conn {
  child: SshChild
  /** Slice 128a: a full client (hello without `role`); it carries calls and every forwarded event. */
  full: boolean
  pending: Map<number, CallPending>
  nextId: number
  phase: 'hello' | 'list' | 'live'
  /** Slice 258a: the name of the host's hello. */
  announced: string
  lastSeen: number
  listId: number
  parts: Pending | null
  /** Summaries that arrived while the list was still on its way: applied after it. */
  queued: SessionSummary[]
  cancelHello: (() => void) | null
  cancelTick: (() => void) | null
  cancelWake: (() => void) | null
  /** Anything arrived since the last wake ping. */
  heard: boolean
  cancelKill: (() => void) | null
  killed: boolean
  exited: boolean
  exitWaiters: Array<() => void>
}

interface Entry {
  host: RemoteHostEntry
  state: RemoteOpenGroup['state']
  sessions: Map<string, SessionSummary>
  /** Slice 215: the operators of the last answer (removed ones dropped); null until the host answered once. Kept while unreachable. */
  operators: Operator[] | null
  /** The host's own `more` of the list taken at hello. */
  baseMore: number
  /** The ids of the list taken at hello and of every summary seen since: a summary of any other id came out of the host's cut. */
  known: Set<string>
  conn: Conn | null
  /** Failed tries in a row since the last good list. */
  failures: number
  cancelRetry: (() => void) | null
  /** A refusal (or a spawn that cannot work) ended the retries: only `retry` tries again. */
  gaveUp: boolean
  removed: boolean
  /** Slice 128a: this host is the one with a full connection. */
  full: boolean
  /** The last state told to `onFull` (dedupe), with its error. */
  fullTold: string | null
}

function isOperator(value: unknown): value is Operator {
  return typeof value === 'object' && value !== null && typeof (value as { id?: unknown }).id === 'string' && typeof (value as { name?: unknown }).name === 'string'
}

function isSummary(value: unknown): value is SessionSummary {
  return typeof value === 'object' && value !== null && typeof (value as { id?: unknown }).id === 'string' && typeof (value as { status?: unknown }).status === 'string'
}

/**
 * Slice 127b (decision 1493): one light "watch" connection per host of Settings, for the Remote section. It carries the open list of
 * `sessions:listOpen` and the `session:summary` events after it. Pure of Electron: spawn, timers and the clock are injected.
 */
export function createRemoteWatch(deps: RemoteWatchDeps): RemoteWatch {
  const entries = new Map<string, Entry>()
  let order: RemoteHostEntry[] = []
  let shownId: string | null = null
  let stopped = false
  let lastSignature = ''
  /** Slice 128a: the host that has (or is to have) the full connection. */
  let fullId: string | null = null

  const log = (message: string, data: Record<string, unknown>): void => deps.log?.('warn', 'remote', message, data)
  const changed = (): void => {
    try {
      deps.onChange()
    } catch (error) {
      log('the watch listener failed', { error: error instanceof Error ? error.message : String(error) })
    }
  }

  function rejectPending(c: Conn, message: string): void {
    const waiting = [...c.pending.values()]
    c.pending.clear()
    for (const p of waiting) p.reject(new Error(message))
  }

  function tellFull(e: Entry, state: FullState, error: string | null): void {
    const key = `${state}|${error ?? ''}`
    if (!e.full && state !== 'failed') return
    if (e.fullTold === key) return
    e.fullTold = key
    try {
      deps.onFull?.(e.host, state, error)
    } catch (error2) {
      log('the watch listener failed', { error: error2 instanceof Error ? error2.message : String(error2) })
    }
  }

  function markExited(c: Conn): void {
    if (c.exited) return
    c.exited = true
    c.cancelKill?.()
    c.cancelKill = null
    for (const w of c.exitWaiters.splice(0)) w()
  }

  /** SIGTERM now, SIGKILL after 3 s unless it exited; resolves when the child is gone. */
  function endChild(c: Conn): Promise<void> {
    c.cancelHello?.()
    c.cancelTick?.()
    c.cancelWake?.()
    c.cancelWake = null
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

  function setState(e: Entry, state: RemoteOpenGroup['state']): void {
    if (e.state === state) return
    e.state = state
    changed()
  }

  function scheduleRetry(e: Entry): void {
    e.cancelRetry?.()
    e.cancelRetry = null
    if (stopped || e.removed || e.gaveUp) return
    e.cancelRetry = deps.setTimer(() => {
      e.cancelRetry = null
      tryConnect(e)
    }, retryDelay(Math.max(0, e.failures - 1)))
  }

  /** A try or a live connection ended: the group is unreachable (its rows are stale), the next try follows after 1, 2, 5, 10, 30 s. */
  function connFailed(e: Entry, c: Conn): void {
    if (e.conn !== c) return
    e.conn = null
    rejectPending(c, `The connection to ${e.host.name} was lost.`)
    void endChild(c)
    e.failures++
    e.sessions.clear()
    e.known.clear()
    e.baseMore = 0
    if (e.state === 'unreachable') changed()
    else setState(e, 'unreachable')
    scheduleRetry(e)
    if (e.full) {
      // 128a (decision 1510): `reconnecting` while the tries go on; after a few in a row `failed`, which a good try ends.
      if (e.failures >= FULL_UNREACHABLE_AFTER) tellFull(e, 'failed', `${e.host.name} is not reachable.`)
      else tellFull(e, 'reconnecting', null)
    }
  }

  /** A text for a refusal, the same words the attach connection uses (122d). */
  function refusedText(e: Entry, frame: Extract<RemoteFrame, { t: 'refused' }>): string {
    const host = e.host.name
    if (frame.reason === 'versions differ') return `This ${deps.device ?? 'Mac'} runs Dozer ${deps.appVersion}, ${host} runs ${frame.appVersion}. Update both to the same version.`
    if (frame.reason === 'too many clients') return `${host} already has 4 computers attached.`
    return deps.testCopy ? `${host} is not a test copy.` : `${host} is a test copy.`
  }

  /** A full connection that cannot be had (refused, or a spawn that cannot work): the inline view fails and the host stays on a watch connection. */
  function fullFailed(e: Entry, text: string): void {
    e.full = false
    tellFull(e, 'failed', text)
    e.gaveUp = false
    e.failures = 0
    tryConnect(e)
  }

  /** A refusal (versions differ, test copy, too many clients) ends the retries for this host. */
  function giveUp(e: Entry, why: string): void {
    e.gaveUp = true
    e.sessions.clear()
    e.known.clear()
    e.baseMore = 0
    log('the watch connection ended', { host: e.host.name, why })
    if (e.state === 'unreachable') changed()
    else setState(e, 'unreachable')
  }

  function tryConnect(e: Entry): void {
    if (stopped || e.removed || e.conn !== null) return
    let child: SshChild
    try {
      child = deps.spawn(e.host)
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error)
      if (e.full) return fullSpawnFailed(e, text)
      giveUp(e, text)
      return
    }
    const c: Conn = {
      child,
      full: e.full,
      pending: new Map(),
      nextId: 2,
      phase: 'hello',
      announced: '',
      lastSeen: deps.now(),
      listId: 1,
      parts: null,
      queued: [],
      cancelHello: null,
      cancelTick: null,
      cancelWake: null,
      heard: false,
      cancelKill: null,
      killed: false,
      exited: false,
      exitWaiters: []
    }
    e.conn = c
    const decoder = createFrameDecoder(
      (frame) => onFrame(e, c, frame),
      () => connFailed(e, c)
    )
    child.stdout.on('data', (chunk: Buffer | string) => {
      c.lastSeen = deps.now()
      c.heard = true
      decoder.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
    })
    child.stderr.on('data', () => undefined)
    child.stdin.on('error', () => undefined)
    const ended = (how: 'exit' | 'error'): void => {
      if (how === 'exit') markExited(c)
      if (c.killed || e.conn !== c) return
      connFailed(e, c)
    }
    child.on('exit', () => ended('exit'))
    child.on('error', () => ended('error'))
    c.cancelHello = deps.setTimer(() => {
      c.cancelHello = null
      connFailed(e, c)
    }, HELLO_TIMEOUT_MS)
    write(c, { t: 'hello', protocol: REMOTE_PROTOCOL, appVersion: deps.appVersion, name: deps.name, testCopy: deps.testCopy, ...(c.full ? {} : { role: 'watch' as const }) })
  }

  /** A spawn that throws for a full connection: the inline view fails, and the watch connection is tried (it throws the same, which ends its retries). */
  function fullSpawnFailed(e: Entry, text: string): void {
    e.full = false
    tellFull(e, 'failed', text)
    giveUp(e, text)
  }

  function write(c: Conn, frame: RemoteFrame): void {
    try {
      c.child.stdin.write(encodeFrame(frame))
    } catch {
      // the child is ending; its exit says so
    }
  }

  function scheduleTick(e: Entry, c: Conn): void {
    c.cancelTick = deps.setTimer(() => {
      c.cancelTick = null
      if (e.conn !== c || c.killed) return
      if (deps.now() - c.lastSeen > SILENCE_MS) return connFailed(e, c)
      write(c, { t: 'ping' })
      scheduleTick(e, c)
    }, PING_EVERY_MS)
  }

  function onFrame(e: Entry, c: Conn, frame: RemoteFrame): void {
    if (e.conn !== c || c.killed) return
    if (c.phase === 'hello') {
      if (frame.t === 'hello') {
        c.cancelHello?.()
        c.cancelHello = null
        c.phase = 'list'
        c.announced = cleanComputerName(frame.name)
        c.lastSeen = deps.now()
        scheduleTick(e, c)
        write(c, { t: 'invoke', id: c.listId, channel: 'sessions:listOpen', args: [] })
        askOperators(e, c)
        return
      }
      if (frame.t === 'refused') {
        e.conn = null
        void endChild(c)
        if (c.full) return fullFailed(e, refusedText(e, frame))
        giveUp(e, frame.reason)
        return
      }
      return connFailed(e, c)
    }
    switch (frame.t) {
      case 'result': {
        if (frame.id === c.listId && c.phase === 'list') return onList(e, c, frame.ok ? { ok: true, value: frame.value } : { ok: false, error: frame.error })
        const p = c.pending.get(frame.id)
        if (!p) return
        c.pending.delete(frame.id)
        if (frame.ok) p.resolve(frame.value)
        else p.reject(new Error(frame.error))
        return
      }
      case 'result-part':
        if (frame.id !== c.listId) return onCallPart(e, c, frame) // a call of a full connection, or the operators list (215)
        return onPart(e, c, frame)
      case 'event':
        if (c.full && EVENT_LISTS.forwarded.includes(frame.event)) passFullEvent(e, frame.event, frame.payload)
        if (frame.event === 'operators:changed') {
          if (Array.isArray(frame.payload)) setOperators(e, frame.payload)
          return
        }
        if (frame.event !== 'session:summary' || !isSummary(frame.payload)) return
        if (c.phase === 'list') c.queued.push(frame.payload)
        else applySummary(e, frame.payload)
        return
      case 'ping':
        return
      case 'invoke':
        void answerLink(e, c, frame)
        return
      default:
        return connFailed(e, c) // a bye, or a frame a host never sends after the handshake
    }
  }

  /** Slice 258a (B3.4): the host calls this computer. */
  async function answerLink(e: Entry, c: Conn, frame: Extract<RemoteFrame, { t: 'invoke' }>): Promise<void> {
    const onLinkCall = deps.onLinkCall
    const line = await answerLinkInvoke(frame, onLinkCall && ((method, payload) => onLinkCall(e.host, method, payload)))
    if (e.conn !== c || c.killed) return
    try {
      c.child.stdin.write(line)
    } catch {
      // the child is ending; its exit says so
    }
  }

  /** Slice 215 (B3.2): the operators of the host, asked beside `sessions:listOpen`; an answer that is not a list, or an error, changes nothing. */
  function askOperators(e: Entry, c: Conn): void {
    const id = c.nextId++
    c.pending.set(id, {
      parts: null,
      resolve: (value) => {
        if (e.conn === c && Array.isArray(value)) setOperators(e, value)
      },
      reject: () => undefined
    })
    write(c, { t: 'invoke', id, channel: 'operators:list', args: [] })
  }

  function setOperators(e: Entry, list: unknown[]): void {
    e.operators = list.filter(isOperator).filter((o) => o.removedAt == null)
    changed()
  }

  function passFullEvent(e: Entry, event: string, payload: unknown): void {
    try {
      deps.onFullEvent?.(e.host, event, payload)
    } catch (error) {
      log('the watch listener failed', { error: error instanceof Error ? error.message : String(error) })
    }
  }

  /** Slice 128a: the pieces of one answer to a call on the full connection (as 126a, at the client). */
  function onCallPart(e: Entry, c: Conn, frame: Extract<RemoteFrame, { t: 'result-part' }>): void {
    const p = c.pending.get(frame.id)
    if (!p) return
    const have = p.parts ?? { next: 0, total: frame.total, chunks: [], chars: 0 }
    if (frame.seq !== have.next || frame.total !== have.total) return connFailed(e, c)
    p.parts = have
    have.next++
    have.chars += frame.data.length
    if (have.chars > MAX_ANSWER_BYTES) {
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
      p.reject(new Error(`The connection to ${e.host.name} was lost.`))
      return connFailed(e, c)
    }
    if (joined.ok) p.resolve(joined.value)
    else p.reject(new Error(joined.error))
  }

  /** The answer to `sessions:listOpen` can cross in parts (126a); the last one joins them. */
  function onPart(e: Entry, c: Conn, frame: Extract<RemoteFrame, { t: 'result-part' }>): void {
    if (frame.id !== c.listId || c.phase !== 'list') return
    const have = c.parts ?? { next: 0, total: frame.total, chunks: [], chars: 0 }
    if (frame.seq !== have.next || frame.total !== have.total) return connFailed(e, c)
    c.parts = have
    have.next++
    have.chars += frame.data.length
    if (have.chars > MAX_ANSWER_BYTES) return connFailed(e, c)
    have.chunks.push(frame.data)
    if (have.next < have.total) return
    let joined: RemoteFrame | null = null
    try {
      joined = parseFrame(have.chunks.join(''))
    } catch {
      joined = null
    }
    c.parts = null
    if (joined === null || joined.t !== 'result' || joined.id !== c.listId) return connFailed(e, c)
    onList(e, c, joined.ok ? { ok: true, value: joined.value } : { ok: false, error: joined.error })
  }

  function onList(e: Entry, c: Conn, answer: { ok: true; value: unknown } | { ok: false; error: string }): void {
    if (c.phase !== 'list') return
    const value = answer.ok ? (answer.value as { sessions?: unknown; more?: unknown } | null) : null
    if (!answer.ok || value === null || typeof value !== 'object' || !Array.isArray(value.sessions)) {
      log('the open list could not be taken', { host: e.host.name, error: answer.ok ? 'unexpected answer' : answer.error })
      return connFailed(e, c)
    }
    c.phase = 'live'
    e.failures = 0
    e.sessions = new Map()
    for (const s of value.sessions) if (isSummary(s) && s.origin === 'dozer' && s.status !== 'done') e.sessions.set(s.id, s)
    e.baseMore = typeof value.more === 'number' && value.more > 0 ? Math.floor(value.more) : 0
    e.state = 'open'
    e.known = new Set(e.sessions.keys())
    // Events that crossed before the list answer can be older than the list: only the last of each id counts, against the listed row.
    const last = new Map<string, SessionSummary>()
    for (const s of c.queued.splice(0)) last.set(s.id, s)
    for (const s of last.values()) applySummary(e, s, false)
    changed()
    if (c.full) tellFull(e, 'open', null)
  }

  function applySummary(e: Entry, next: SessionSummary, notify = true): void {
    if (next.origin !== 'dozer') return
    const previous = e.sessions.get(next.id)
    // A session the list did not hold came out of the host's cut: it is no longer counted in `more` (once per id).
    if (!e.known.has(next.id)) {
      e.known.add(next.id)
      if (e.baseMore > 0) e.baseMore--
    }
    if (next.status === 'done') e.sessions.delete(next.id)
    else e.sessions.set(next.id, next)
    if (notify) changed()
    try {
      deps.onSummary?.(e.host, previous, next)
    } catch (error) {
      log('the watch listener failed', { error: error instanceof Error ? error.message : String(error) })
    }
  }

  function removeEntry(e: Entry): Promise<void> {
    e.removed = true
    e.cancelRetry?.()
    e.cancelRetry = null
    const c = e.conn
    e.conn = null
    entries.delete(e.host.id)
    if (!c) return Promise.resolve()
    rejectPending(c, `Not connected to ${e.host.name}.`)
    return endChild(c)
  }

  /** Slice 128a: the connection of this host is replaced by one of the other kind (`e.full` is already set). The rows and the state stay. */
  function swap(e: Entry): void {
    e.fullTold = null
    e.cancelRetry?.()
    e.cancelRetry = null
    e.gaveUp = false
    e.failures = 0
    const c = e.conn
    e.conn = null
    if (c) {
      rejectPending(c, `Not connected to ${e.host.name}.`)
      void endChild(c)
      changed() // slice 258a: the computer is away until the new connection is live
    }
    tryConnect(e)
  }

  /** One call on the live connection `c`; `hostName` is for the text when there is none. A failure is logged (channel and error only). */
  function callOn(c: Conn | null, hostName: string | undefined, channel: string, args: unknown[]): Promise<unknown> {
    const fail = (message: string): Promise<unknown> => {
      log('remote call failed', { channel, error: message })
      return Promise.reject(new Error(message))
    }
    if (!c || c.phase !== 'live' || c.killed) return fail(`Not connected to ${hostName ?? 'the host'}.`)
    const id = c.nextId++
    let line: string
    try {
      line = encodeFrame({ t: 'invoke', id, channel, args })
    } catch (error) {
      return fail(error instanceof Error ? error.message : String(error))
    }
    if (Buffer.byteLength(line) > MAX_FRAME_BYTES) return fail('The request is too large.')
    return new Promise<unknown>((resolve, reject) => {
      c.pending.set(id, { parts: null, resolve, reject })
      try {
        c.child.stdin.write(line)
      } catch (error) {
        c.pending.delete(id)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    }).then(
      (value) => value,
      (error: unknown) => {
        log('remote call failed', { channel, error: error instanceof Error ? error.message : String(error) })
        throw error
      }
    )
  }

  return {
    sync(hosts, shown) {
      if (stopped) return
      // A status change that moves nothing (the same hosts, the same shown host) changes nothing and tells nobody.
      const signature = JSON.stringify([hosts.map((h) => [h.id, h.name, h.target]), shown])
      if (signature === lastSignature) return
      lastSignature = signature
      order = [...hosts]
      shownId = shown
      const want = new Set(hosts.filter((h) => h.id !== shown).map((h) => h.id))
      for (const e of [...entries.values()]) if (!want.has(e.host.id)) void removeEntry(e)
      for (const host of hosts) {
        if (!want.has(host.id) || entries.has(host.id)) continue
        const e: Entry = { host, state: 'connecting', sessions: new Map(), operators: null, baseMore: 0, known: new Set(), conn: null, failures: 0, cancelRetry: null, gaveUp: false, removed: false, full: host.id === fullId, fullTold: null }
        entries.set(host.id, e)
        tryConnect(e)
      }
      changed()
    },

    groups(thisMac) {
      if (order.length === 0) return []
      const out: RemoteOpenGroup[] = []
      if (thisMac !== null) {
        const mine = openSessions(thisMac)
        out.push({ hostId: null, name: `This ${deps.device ?? 'Mac'}`, state: 'open', sessions: mine.sessions, more: mine.more })
      }
      for (const host of order) {
        const e = entries.get(host.id)
        if (e === undefined || host.id === shownId) continue
        const open = e.state === 'open' ? openSessions([...e.sessions.values()]) : { sessions: [], more: 0 }
        out.push({ hostId: host.id, name: host.name, state: e.state, sessions: open.sessions, more: open.more + (e.state === 'open' ? e.baseMore : 0) })
      }
      return out
    },

    operatorGroups() {
      const out: RemoteOperatorGroup[] = []
      for (const host of order) {
        const e = entries.get(host.id)
        if (e === undefined || host.id === shownId || e.operators === null) continue
        out.push({ hostId: host.id, name: host.name, state: e.state, operators: [...e.operators] })
      }
      return out
    },

    retry(hostId) {
      const e = entries.get(hostId)
      // 128a: a host whose full connection failed (refused) is tried as a full client again.
      if (!stopped && e !== undefined && fullId === hostId && !e.full) {
        e.full = true
        swap(e)
        return
      }
      if (stopped || e === undefined || e.conn !== null) return
      e.cancelRetry?.()
      e.cancelRetry = null
      e.gaveUp = false
      e.failures = 0
      setState(e, 'connecting')
      tryConnect(e)
    },

    wake() {
      if (stopped) return
      for (const e of [...entries.values()]) {
        if (e.removed || e.gaveUp) continue
        if (e.conn === null) {
          if (e.cancelRetry === null) continue
          e.cancelRetry()
          e.cancelRetry = null
          tryConnect(e)
          continue
        }
        const c = e.conn
        if (c.phase === 'hello' || c.killed || c.cancelWake !== null) continue
        c.heard = false
        write(c, { t: 'ping' })
        c.cancelWake = deps.setTimer(() => {
          c.cancelWake = null
          if (e.conn === c && !c.killed && !c.heard) connFailed(e, c)
        }, WAKE_CHECK_MS)
      }
    },

    sessions() {
      return [...entries.values()].flatMap((e) => (e.state === 'open' ? [...e.sessions.values()] : []))
    },

    setFull(hostId) {
      if (stopped) return
      fullId = hostId
      for (const e of [...entries.values()]) {
        const want = e.host.id === hostId
        if (e.full === want) continue
        e.full = want
        swap(e)
      }
    },

    invoke(hostId, channel, args) {
      const e = entries.get(hostId)
      const c = e?.conn
      return callOn(c && c.full ? c : null, e?.host.name, channel, args)
    },

    link(hostId, method, payload) {
      const e = entries.get(hostId)
      return callOn(e?.conn ?? null, e?.host.name, `${LINK_CALL_PREFIX}${method}`, [payload])
    },

    announced(hostId) {
      const c = entries.get(hostId)?.conn
      return c && c.phase === 'live' && !c.killed ? c.announced : null
    },

    stop() {
      stopped = true
      return Promise.all([...entries.values()].map((e) => removeEntry(e))).then(() => undefined)
    }
  }
}

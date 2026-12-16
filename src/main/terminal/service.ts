import { statSync } from 'node:fs'
import { basename } from 'node:path'
import type { Account, AccountId, ClaunesEvents, ProfileId, SessionId, SessionSummary, TerminalRunResult, TerminalSnapshot } from '../../shared/contracts'
import { isLocalAccount, providerOf } from '../../shared/provider'
import { isTestCopy } from '../../shared/testCopy'
import { log } from '../platform/log'
import { runBytes } from './input'
import { OutputTracker } from './output'
import { RunCapture, RUN_WAIT_MS } from './runCapture'
import type { PtyLike, SpawnPty } from './ptyHost'
import { buildShellEnv, pickShell, shellArgs, type ShellName } from './shellEnv'
import { writeShellInit } from './shellInit'
import { endPty } from './ptyEnd'

export interface TerminalServiceDeps {
  spawnPty: SpawnPty
  sessions: () => SessionSummary[]
  profileAccountId: (profileId: ProfileId) => AccountId | undefined
  /** Slice 45, B10 (P24): whether a folder is the chat folder. A chat has no terminal. */
  isChat?: (path: string) => boolean
  getAccount: (id: AccountId) => Account | undefined
  loginShellPath: () => Promise<string | undefined>
  base: NodeJS.ProcessEnv
  /** `<CLAUNES_HOME>/terminal/init` */
  initDir: string
  emit: <E extends 'terminal:data' | 'terminal:exit' | 'terminal:runOutput'>(event: E, payload: ClaunesEvents[E]) => void
  now?: () => number
  setTimer?: typeof setTimeout
  clearTimer?: typeof clearTimeout
  setInterval?: typeof setInterval
  clearInterval?: typeof clearInterval
  /** Slice 116: the platform the shells are for (default `process.platform`); tests run the Windows paths on the Mac. */
  platform?: NodeJS.Platform
}

export interface TerminalService {
  attach(id: SessionId): Promise<TerminalSnapshot>
  run(id: SessionId, text: string): Promise<TerminalRunResult>
  /** Slice 96: types the fixed command `claude` with Run's checks and no capture. */
  signIn(id: SessionId): Promise<TerminalRunResult>
  input(id: SessionId, data: string): void
  resize(id: SessionId, cols: number, rows: number): void
  restart(id: SessionId): Promise<TerminalSnapshot>
  /** B6.2: a summary was published; a Done session ends its shell. */
  onSummary(summary: SessionSummary): void
  /** B6.3: SIGHUP to every shell, no wait (the `process` `exit` path; slice 106: `will-quit` uses `endAllAndWait`). */
  endAll(): void
  /** Slice 106: shells not exited plus starts in flight. */
  liveCount(): number
  /** Slice 106: SIGHUP all, wait up to hupMs, SIGKILL the rest, wait up to killMs; refuses new starts from the first call on. */
  endAllAndWait(limits?: { hupMs: number; killMs: number }): Promise<{ ended: number; killed: number }>
}

interface ShellEntry {
  sessionId: SessionId
  generation: number
  pty: PtyLike
  shellName: ShellName
  output: OutputTracker
  /** Slice 116 (B4, P4): Windows only; true from a sent Enter until the next Claunes prompt marker. */
  awaitingPrompt: boolean
  state: 'starting' | 'running' | 'exited'
  exitCode: number | null
  exitSignal: number | null
  endWhenIdle: boolean
  /** Settles when the first prompt appeared or 10 s passed. */
  ready: Promise<void>
  pending: string
  pendingSeq: number
  flushTimer: ReturnType<typeof setTimeout> | undefined
  idleTimer: ReturnType<typeof setInterval> | undefined
  /** A restart replaced this shell: its late output and exit mean nothing any more. */
  detached: boolean
  removeOnExit: boolean
  /** A restart ends this shell on purpose: no `terminal:exit` for the old generation. */
  suppressExit: boolean
  /** Slice 94: the output of the last Run click until the command gives the prompt back (B1). */
  capture: RunCapture | undefined
  captureTimer: ReturnType<typeof setTimeout> | undefined
  exitWaiters: (() => void)[]
  subscriptions: { dispose(): void }[]
}

const FIRST_PROMPT_MS = 10_000
const FLUSH_MS = 8
const IDLE_POLL_MS = 1000
const RESTART_WAIT_MS = 2000
const DEFAULT_SIZE = { cols: 80, rows: 24 }

export function createTerminalService(deps: TerminalServiceDeps): TerminalService {
  // Resolved at call time, so fake timers installed after creation still apply.
  const timer = {
    set: (fn: () => void, ms: number) => (deps.setTimer ?? setTimeout)(fn, ms),
    clear: (handle: ReturnType<typeof setTimeout> | undefined) => (deps.clearTimer ?? clearTimeout)(handle),
    setEvery: (fn: () => void, ms: number) => (deps.setInterval ?? setInterval)(fn, ms),
    clearEvery: (handle: ReturnType<typeof setInterval> | undefined) => (deps.clearInterval ?? clearInterval)(handle)
  }
  const entries = new Map<SessionId, ShellEntry>()
  const starts = new Map<SessionId, Promise<ShellEntry>>()
  const generations = new Map<SessionId, number>()
  const sizes = new Map<SessionId, { cols: number; rows: number }>()
  /** Slice 106 (P7): set by `endAllAndWait`; from then on no pty is spawned. */
  let quitting = false
  let ending: Promise<{ ended: number; killed: number }> | undefined

  // A test copy writes no shell history (the user's real ~/.zsh_history would otherwise collect the smoke's commands).
  const platform = deps.platform ?? process.platform
  const windows = platform === 'win32'
  const noHistory = isTestCopy(deps.base)
  // Windows reads no init files: the PowerShell init goes in as an argument (slice 116, B3.6).
  if (!windows) writeShellInit(deps.initDir, { noHistory })

  /** B2. */
  function resolveTarget(id: SessionId): { summary: SessionSummary; account: Account } {
    const summary = deps.sessions().find((s) => s.id === id)
    if (!summary) throw new Error('Unknown session')
    if (deps.isChat?.(summary.projectPath)) throw new Error('A chat has no terminal.')
    if (summary.origin !== 'claunes' || summary.status === 'done') throw new Error('This session has no terminal: it is done or not a Claunes session.')
    const accountId = summary.accountId ?? deps.profileAccountId(summary.profileId)
    const account = accountId ? deps.getAccount(accountId) : undefined
    if (!account || account.deletedAt) throw new Error('This session has no account. Attach an account to its profile first.')
    let isDirectory = false
    try {
      isDirectory = statSync(summary.projectPath).isDirectory()
    } catch {
      // reported below
    }
    if (!isDirectory) throw new Error(`The project folder does not exist: ${summary.projectPath}`)
    return { summary, account }
  }

  function busyName(entry: ShellEntry): string | null {
    if (entry.state === 'exited') return null
    // Slice 116 (B4, P4, P5): node-pty's `process` is the terminal name on Windows, so busy is Enter sent and no prompt marker since.
    if (windows) return entry.awaitingPrompt ? 'a command is running' : null
    let name: string
    try {
      name = basename(entry.pty.process).replace(/^-/, '')
    } catch {
      return null
    }
    return name !== entry.shellName ? name : null
  }

  /** The checks of a Run and of a sign-in, in this order: the shell is started and ready, not starting, no pending capture, no foreground process. */
  async function claimShell(id: SessionId): Promise<{ entry: ShellEntry } | { refused: TerminalRunResult }> {
    // B7.1: while a shell starts (also a new generation after an exit) a second run is told so, not queued behind the first.
    if (starts.has(id)) return { refused: { ok: false, reason: 'starting' } }
    let entry = entries.get(id)
    if (!entry || entry.state === 'exited') {
      entry = await startOnce(id)
      await entry.ready
      if (entry.state === 'exited') throw new Error('The shell ended before it was ready.')
    } else if (entry.state === 'starting') {
      return { refused: { ok: false, reason: 'starting' } }
    }
    if (entry.capture) return { refused: { ok: false, reason: 'busy', process: entry.capture.command.trim().split(/\s+/)[0] ?? '' } }
    const busy = busyName(entry)
    if (busy !== null) return { refused: { ok: false, reason: 'busy', process: busy } }
    return { entry }
  }

  /** Run and Sign in: a sent Enter makes a Windows shell busy until its next prompt marker (B4). */
  function writeTyped(entry: ShellEntry, bytes: string): void {
    if (windows && bytes.includes('\r')) entry.awaitingPrompt = true
    entry.pty.write(bytes)
  }

  function snapshotOf(entry: ShellEntry): TerminalSnapshot {
    const { buffer, seq } = entry.output.snapshot()
    return {
      sessionId: entry.sessionId,
      generation: entry.generation,
      state: entry.state === 'exited' ? 'exited' : 'running',
      seq,
      buffer,
      shell: entry.shellName,
      exitCode: entry.exitCode,
      exitSignal: entry.exitSignal,
      busyProcess: busyName(entry)
    }
  }

  function flush(entry: ShellEntry): void {
    timer.clear(entry.flushTimer)
    entry.flushTimer = undefined
    if (entry.pending.length === 0) return
    const data = entry.pending
    entry.pending = ''
    deps.emit('terminal:data', { sessionId: entry.sessionId, generation: entry.generation, seq: entry.pendingSeq, data })
  }

  function stopIdleWatch(entry: ShellEntry): void {
    timer.clearEvery(entry.idleTimer)
    entry.idleTimer = undefined
  }

  /** Slice 94, B1.5: ends the pending capture of a Run and emits its output, unless the session is Done by then. */
  function finishCapture(entry: ShellEntry, end: 'ended' | 'running' | 'shellEnded', exitCode: number | null): void {
    const capture = entry.capture
    if (!capture) return
    timer.clear(entry.captureTimer)
    entry.captureTimer = undefined
    entry.capture = undefined
    if (deps.sessions().find((s) => s.id === entry.sessionId)?.status === 'done') return
    const result = capture.result(entry.sessionId, end, exitCode)
    log('info', 'terminal', 'run output', { sessionId: entry.sessionId, end, chars: result.output.length, cutChars: result.cutChars })
    deps.emit('terminal:runOutput', result)
  }

  /** B1.4/B1.5: the capture goes without an event (Done, endAll). */
  function dropCapture(entry: ShellEntry): void {
    timer.clear(entry.captureTimer)
    entry.captureTimer = undefined
    entry.capture = undefined
  }

  async function startShell(id: SessionId): Promise<ShellEntry> {
    const { summary, account } = resolveTarget(id)
    const loginShellPath = await deps.loginShellPath()
    if (quitting) throw new Error('The app is quitting.')
    const shell = pickShell(deps.base['SHELL'], undefined, platform, deps.base)
    const env = buildShellEnv({ base: deps.base, configDir: account.configDir, loginShellPath, initDir: deps.initDir, shellName: shell.name, provider: providerOf(account), ...(isLocalAccount(account) && account.local ? { local: account.local } : {}) })
    const size = sizes.get(id) ?? DEFAULT_SIZE
    const generation = (generations.get(id) ?? 0) + 1
    generations.set(id, generation)
    const pty = deps.spawnPty(shell.path, shellArgs(shell.name, deps.initDir, { noHistory }), { name: 'xterm-256color', cols: size.cols, rows: size.rows, cwd: summary.projectPath, env })
    const output = new OutputTracker({ setTimer: timer.set, clearTimer: timer.clear })
    const entry: ShellEntry = {
      sessionId: id,
      generation,
      pty,
      shellName: shell.name,
      output,
      awaitingPrompt: false,
      state: 'starting',
      exitCode: null,
      exitSignal: null,
      endWhenIdle: false,
      ready: Promise.resolve(),
      pending: '',
      pendingSeq: 0,
      flushTimer: undefined,
      idleTimer: undefined,
      detached: false,
      removeOnExit: false,
      suppressExit: false,
      capture: undefined,
      captureTimer: undefined,
      exitWaiters: [],
      subscriptions: []
    }
    entry.ready = output.waitForPrompt(FIRST_PROMPT_MS).then((seen) => {
      if (!seen && entry.state !== 'exited') log('warn', 'terminal', 'no prompt marker within 10 s', { sessionId: id, generation })
      if (entry.state === 'starting') entry.state = 'running'
    })
    entry.subscriptions.push(
      pty.onData((data) => {
        if (entry.detached) return
        const markers = output.promptCount
        output.push(data)
        if (output.promptCount > markers) entry.awaitingPrompt = false
        const code = entry.capture?.push(data) ?? null
        entry.pending += data
        entry.pendingSeq = output.snapshot().seq
        if (entry.flushTimer === undefined) entry.flushTimer = timer.set(() => flush(entry), FLUSH_MS)
        if (code !== null) finishCapture(entry, 'ended', code)
      }),
      pty.onExit(({ exitCode, signal }) => {
        if (entry.detached) return
        flush(entry)
        entry.state = 'exited'
        entry.exitCode = exitCode
        entry.exitSignal = signal ? signal : null
        output.release() // a run waiting for the first prompt fails now, not after 10 s
        stopIdleWatch(entry)
        if (entry.removeOnExit) dropCapture(entry)
        else finishCapture(entry, 'shellEnded', null)
        log('info', 'terminal', 'shell exited', { sessionId: id, generation, exitCode })
        if (!entry.suppressExit) deps.emit('terminal:exit', { sessionId: id, generation, exitCode, signal: signal ? signal : null })
        if (entry.removeOnExit && entries.get(id) === entry) entries.delete(id)
        for (const wake of entry.exitWaiters.splice(0)) wake()
      })
    )
    entries.set(id, entry)
    log('info', 'terminal', 'shell started', { sessionId: id, generation, shellName: shell.name, pid: pty.pid })
    return entry
  }

  /** One start at a time per session: two callers while it starts share the same shell. */
  function startOnce(id: SessionId): Promise<ShellEntry> {
    let pending = starts.get(id)
    if (!pending) {
      pending = startShell(id).finally(() => starts.delete(id))
      starts.set(id, pending)
    }
    return pending
  }

  function onSummary(summary: SessionSummary): void {
    if (summary.status !== 'done') return
    // A start in flight has no entry yet: the shell would outlive Done until quit. Apply Done once it exists.
    const pending = starts.get(summary.id)
    if (pending) {
      void pending.then(
        () => onSummary(summary),
        () => undefined
      )
      return
    }
    const entry = entries.get(summary.id)
    if (!entry) return
    if (entry.state === 'exited') {
      entries.delete(summary.id)
      return
    }
    entry.removeOnExit = true
    if (busyName(entry) === null) {
      endPty(entry.pty, platform, 'SIGHUP')
      return
    }
    // P7: a running command (git push) is not killed by Done; the shell ends when it finishes.
    entry.endWhenIdle = true
    if (entry.idleTimer !== undefined) return
    entry.idleTimer = timer.setEvery(() => {
      if (entry.state === 'exited') return stopIdleWatch(entry)
      if (busyName(entry) !== null) return
      stopIdleWatch(entry)
      endPty(entry.pty, platform, 'SIGHUP')
    }, IDLE_POLL_MS)
  }

  async function endAllAndWait(limits: { hupMs: number; killMs: number }): Promise<{ ended: number; killed: number }> {
    await Promise.allSettled([...starts.values()])
    const waited: ShellEntry[] = []
    const waits: Promise<void>[] = []
    for (const entry of entries.values()) {
      stopIdleWatch(entry)
      dropCapture(entry)
      if (entry.state === 'exited') continue
      waited.push(entry)
      waits.push(new Promise<void>((resolve) => entry.exitWaiters.push(resolve)))
      try {
        endPty(entry.pty, platform, 'SIGHUP')
      } catch {
        // already gone
      }
    }
    if (waited.length === 0) return { ended: 0, killed: 0 }
    let killed = 0
    await new Promise<void>((resolve) => {
      let first: ReturnType<typeof setTimeout> | undefined
      let second: ReturnType<typeof setTimeout> | undefined
      const done = (): void => {
        timer.clear(first)
        timer.clear(second)
        resolve()
      }
      void Promise.all(waits).then(done)
      first = timer.set(() => {
        for (const entry of waited) {
          if (entry.state === 'exited') continue
          killed++
          try {
            endPty(entry.pty, platform, 'SIGKILL')
          } catch {
            // already gone
          }
        }
        // After the SIGKILL the shells are as good as gone: go on at the latest killMs later.
        second = timer.set(done, limits.killMs)
      }, limits.hupMs)
    })
    return { ended: waited.length, killed }
  }

  return {
    async attach(id) {
      resolveTarget(id)
      const entry = entries.get(id) ?? (await startOnce(id))
      return snapshotOf(entry)
    },

    async run(id, text) {
      resolveTarget(id)
      const claimed = await claimShell(id)
      if ('refused' in claimed) return claimed.refused
      const { entry } = claimed
      writeTyped(entry, runBytes(text, entry.output.bracketedPaste))
      entry.capture = new RunCapture(text)
      const started = entry
      entry.captureTimer = timer.set(() => finishCapture(started, 'running', null), RUN_WAIT_MS)
      return { ok: true }
    },

    // Slice 96 (B3, P8): types the fixed command `claude` with Run's checks and without Run's capture
    // (no composer draft, no timer, nothing logged with the command).
    async signIn(id) {
      const { account } = resolveTarget(id)
      if (providerOf(account) !== 'claude') throw new Error('Sign in is only for a Claude session.')
      const claimed = await claimShell(id)
      if ('refused' in claimed) return claimed.refused
      writeTyped(claimed.entry, runBytes('claude', claimed.entry.output.bracketedPaste))
      return { ok: true }
    },

    input(id, data) {
      const entry = entries.get(id)
      if (!entry || entry.state === 'exited') return
      try {
        if (windows && data.includes('\r')) entry.awaitingPrompt = true
        entry.pty.write(data)
      } catch {
        // The shell is going away; its exit event follows.
      }
    },

    resize(id, cols, rows) {
      sizes.set(id, { cols, rows })
      const entry = entries.get(id)
      if (!entry || entry.state === 'exited') return
      try {
        entry.pty.resize(cols, rows)
      } catch {
        // Same: ignore a resize racing the exit.
      }
    },

    async restart(id) {
      resolveTarget(id)
      const pendingStart = starts.get(id)
      if (pendingStart) await pendingStart.catch(() => undefined)
      const previous = entries.get(id)
      if (previous && previous.state !== 'exited') {
        previous.removeOnExit = false
        previous.suppressExit = true
        await new Promise<void>((resolve) => {
          let second: ReturnType<typeof setTimeout> | undefined
          let first: ReturnType<typeof setTimeout> | undefined
          const done = (): void => {
            timer.clear(first)
            timer.clear(second)
            resolve()
          }
          previous.exitWaiters.push(done)
          endPty(previous.pty, platform, 'SIGHUP')
          first = timer.set(() => {
            endPty(previous.pty, platform, 'SIGKILL')
            // After the SIGKILL the shell is as good as gone: go on at the latest 2 s later.
            second = timer.set(done, RESTART_WAIT_MS)
          }, RESTART_WAIT_MS)
        })
      }
      if (previous) {
        // onExit may never have fired (SIGKILL and the 2 s fallback passed): the capture and its 120 s timer must not outlive this generation (P6: a restart drafts shellEnded).
        finishCapture(previous, 'shellEnded', null)
        previous.detached = true
        stopIdleWatch(previous)
        timer.clear(previous.flushTimer)
        for (const subscription of previous.subscriptions) subscription.dispose()
        if (entries.get(id) === previous) entries.delete(id)
      }
      return snapshotOf(await startOnce(id))
    },

    onSummary,

    liveCount() {
      let count = starts.size
      for (const entry of entries.values()) if (entry.state !== 'exited') count++
      return count
    },

    endAllAndWait(limits = { hupMs: RESTART_WAIT_MS, killMs: RESTART_WAIT_MS }) {
      quitting = true
      ending ??= endAllAndWait(limits)
      return ending
    },

    endAll() {
      for (const entry of entries.values()) {
        stopIdleWatch(entry)
        dropCapture(entry)
        if (entry.state === 'exited') continue
        try {
          endPty(entry.pty, platform, 'SIGHUP')
        } catch {
          // already gone
        }
      }
    }
  }
}

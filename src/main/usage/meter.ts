import { isDeepStrictEqual } from 'node:util'
import type { AccountId, AccountUsage, AccountUsageStatus, ClaunesEvents, SessionId, UsageWindow } from '../../shared/contracts'
import { log } from '../platform/log'
import type { UsageHooks, UsageRefreshReason } from '../sessions/manager'
import type { SdkQueryHandle } from '../sessions/sdkClient'
import { parseUsage } from './adapter'
import type { UsageCallOutcome } from './usageRun'

/** Decision 106, P1: at most one usage call per account in this time; triggers inside it collapse into one trailing call. */
export const USAGE_MIN_INTERVAL_MS = 60_000
export const USAGE_CALL_TIMEOUT_MS = 15_000
/** The reset-time refresh waits this long after the reset, so the server has rolled the window over. */
export const USAGE_RESET_GRACE_MS = 5_000
/** The longest delay `setTimeout` accepts (2^31 - 1 ms, about 24.8 days). */
const MAX_TIMER_MS = 2_147_483_647

/** Slice 49: why the account and profile screens ask. `open` skips figures younger than the minimum interval; `refresh` always asks. */
export type UsageFetchReason = 'open' | 'refresh'

export interface UsageMeterDeps {
  enabled: boolean
  emit(payload: ClaunesEvents['usage:changed']): void
  /** Slice 49: the status of an account changed (the account and profile screens). */
  emitStatus(payload: ClaunesEvents['usage:status']): void
  /** Slice 49: only a logged-in account is fetched for. Default: every account. */
  isLoggedIn?(accountId: AccountId): boolean
  /** Slice 49: asks the usage of an account that has no live run (a short process with no prompt, `usageRun.ts`). */
  askWithoutRun?(accountId: AccountId): Promise<UsageCallOutcome>
  /** Slice 169a (A2.2): every new set of figures, for the sample ring. An exception is caught and logged. */
  onFigures?(accountId: AccountId, windows: UsageWindow[], at: string): void
  now?: () => number
  minIntervalMs?: number
  callTimeoutMs?: number
}

type Run = Pick<SdkQueryHandle, 'usage'>

interface AccountState {
  usage: AccountUsage | null
  unavailable: boolean
  /** Slice 49, P9: the last call failed (the figures, if any, are older). A success clears it. */
  lastFailed: boolean
  lastCallAt: number | null
  inflight: boolean
  again: boolean
  throttleTimer: ReturnType<typeof setTimeout> | null
  resetTimer: ReturnType<typeof setTimeout> | null
  callTimer: ReturnType<typeof setTimeout> | null
}

const sameWindows = (a: UsageWindow[], b: UsageWindow[]): boolean =>
  a.length === b.length && a.every((w, i) => w.key === b[i]!.key && w.label === b[i]!.label && w.percent === b[i]!.percent && w.resetsAt === b[i]!.resetsAt)

/**
 * Decision 104 / slice 27 B3-B4: the plan limits of each account, fed from the live runs the session manager reports.
 * Nothing here is persisted; the renderer only reads. No interval timer: a throttle timer and a reset timer per account, at most.
 */
export class UsageMeter implements UsageHooks {
  private enabled: boolean
  /** Live runs in start order (the latest run of an account is the last one of that account). */
  private readonly runs = new Map<SessionId, { accountId: AccountId; run: Run }>()
  private readonly states = new Map<AccountId, AccountState>()
  private readonly now: () => number
  private readonly minIntervalMs: number
  private readonly callTimeoutMs: number
  /** Slice 49: the last status published per account, so an unchanged status is not emitted again. */
  private readonly published = new Map<AccountId, AccountUsageStatus>()
  private askWithoutRun: UsageMeterDeps['askWithoutRun']

  constructor(private readonly deps: UsageMeterDeps) {
    this.enabled = deps.enabled
    this.now = deps.now ?? Date.now
    this.minIntervalMs = deps.minIntervalMs ?? USAGE_MIN_INTERVAL_MS
    this.callTimeoutMs = deps.callTimeoutMs ?? USAGE_CALL_TIMEOUT_MS
    this.askWithoutRun = deps.askWithoutRun
  }

  /** Slice 49: set after construction, once the session singleton can build the runless ask. */
  setAskWithoutRun(fn: (accountId: AccountId) => Promise<UsageCallOutcome>): void {
    this.askWithoutRun = fn
  }

  runStarted(sessionId: SessionId, accountId: AccountId, run: Run): void {
    this.runs.delete(sessionId)
    this.runs.set(sessionId, { accountId, run })
    if (!this.enabled) return
    const state = this.states.get(accountId)
    if (state?.usage) {
      state.usage = { ...state.usage, sessionIds: this.sessionIdsOf(accountId) }
      this.deps.emit({ accountId, usage: state.usage })
    }
    this.refresh(accountId, 'start')
    this.publishStatus(accountId)
  }

  runEnded(sessionId: SessionId): void {
    const entry = this.runs.get(sessionId)
    if (!entry) return
    this.runs.delete(sessionId)
    const { accountId } = entry
    const state = this.states.get(accountId)
    if (!state) return
    // Slice 49, P8: the figures stay in memory after the last run; only the timers that belong to a live run go.
    if (this.sessionIdsOf(accountId).length === 0) {
      for (const key of ['throttleTimer', 'resetTimer'] as const) {
        if (state[key]) clearTimeout(state[key]!)
        state[key] = null
      }
    }
    if (state.usage) {
      state.usage = { ...state.usage, sessionIds: this.sessionIdsOf(accountId) }
      this.deps.emit({ accountId, usage: state.usage })
    }
    this.publishStatus(accountId)
  }

  /** A session trigger (start, turn end, rate limit, reset): only an account with a live run is asked (slice 27). */
  refresh(accountId: AccountId, reason: UsageRefreshReason): void {
    if (!this.enabled || this.sessionIdsOf(accountId).length === 0) return
    const state = this.stateOf(accountId)
    if (state.unavailable) return
    this.request(accountId, state, reason)
  }

  /**
   * Slice 49, B2.4: the account and profile screens ask. `open` does nothing while figures are younger than the minimum interval (P10);
   * `refresh` always asks, inside the interval as one trailing call. An explicit ask tries an unavailable account again.
   */
  fetch(accountId: AccountId, reason: UsageFetchReason): void {
    if (!this.enabled) return
    if (!(this.deps.isLoggedIn?.(accountId) ?? true)) return
    const known = this.states.get(accountId)
    if (reason === 'open' && known?.usage && known.lastCallAt !== null && this.now() - known.lastCallAt < this.minIntervalMs) return
    const state = this.stateOf(accountId)
    state.unavailable = false
    if (state.inflight && reason === 'open') return
    this.request(accountId, state, reason)
  }

  /** Slice 49, B2.6: what the screens show for an account. */
  status(accountId: AccountId): AccountUsageStatus {
    if (!this.enabled) return { kind: 'off' }
    const state = this.states.get(accountId)
    if (!state) return { kind: 'loading' }
    const busy = state.inflight || state.throttleTimer !== null
    if (state.usage) return { kind: 'figures', usage: state.usage, refreshing: busy, lastRefreshFailed: state.lastFailed }
    if (busy) return { kind: 'loading' }
    if (state.unavailable) return { kind: 'unavailable' }
    return state.lastFailed ? { kind: 'failed' } : { kind: 'loading' }
  }

  get(accountId: AccountId): AccountUsage | null {
    return this.enabled ? (this.states.get(accountId)?.usage ?? null) : null
  }

  setEnabled(enabled: boolean): void {
    if (enabled === this.enabled) return
    this.enabled = enabled
    if (!enabled) {
      const known = new Set<AccountId>([...this.states.keys(), ...this.published.keys()])
      for (const [accountId, state] of [...this.states]) {
        this.forget(accountId, state)
        if (state.usage) this.deps.emit({ accountId, usage: null })
      }
      for (const accountId of known) this.publishStatus(accountId)
      return
    }
    for (const accountId of new Set([...this.runs.values()].map((r) => r.accountId))) this.refresh(accountId, 'enabled')
    for (const accountId of this.published.keys()) this.publishStatus(accountId)
  }

  dispose(): void {
    for (const state of this.states.values()) this.clearTimers(state)
  }

  // ---- internals ----

  private sessionIdsOf(accountId: AccountId): SessionId[] {
    return [...this.runs].filter(([, r]) => r.accountId === accountId).map(([id]) => id)
  }

  private stateOf(accountId: AccountId): AccountState {
    let state = this.states.get(accountId)
    if (!state) {
      state = { usage: null, unavailable: false, lastFailed: false, lastCallAt: null, inflight: false, again: false, throttleTimer: null, resetTimer: null, callTimer: null }
      this.states.set(accountId, state)
    }
    return state
  }

  private clearTimers(state: AccountState): void {
    for (const key of ['throttleTimer', 'resetTimer', 'callTimer'] as const) {
      if (state[key]) clearTimeout(state[key]!)
      state[key] = null
    }
  }

  /** Drops the account's state and timers; an answer still in flight finds a different (or no) state and is dropped. */
  private forget(accountId: AccountId, state: AccountState): void {
    this.clearTimers(state)
    this.states.delete(accountId)
  }

  private latestRun(accountId: AccountId): Run | undefined {
    const ids = this.sessionIdsOf(accountId)
    const last = ids.at(-1)
    return last === undefined ? undefined : this.runs.get(last)?.run
  }

  /** The shared path of a session trigger, a screen ask and a trailing call: one call at a time, 60 s apart per account. */
  private request(accountId: AccountId, state: AccountState, reason: string): void {
    if (state.inflight) {
      state.again = true
      return
    }
    const now = this.now()
    if (state.lastCallAt !== null && now < state.lastCallAt + this.minIntervalMs) {
      if (!state.throttleTimer) {
        state.throttleTimer = setTimeout(() => {
          state.throttleTimer = null
          if (this.states.get(accountId) === state && this.enabled) this.request(accountId, state, 'coalesced')
          this.publishStatus(accountId)
        }, state.lastCallAt + this.minIntervalMs - now)
      }
      this.publishStatus(accountId)
      return
    }
    void this.call(accountId, state, reason)
  }

  private async call(accountId: AccountId, state: AccountState, reason: string): Promise<void> {
    state.lastCallAt = this.now()
    const run = this.latestRun(accountId)
    if (run && !run.usage) {
      state.unavailable = true
      this.clearFigures(accountId, state, 'unavailable')
      this.publishStatus(accountId)
      return
    }
    const ask = run ? undefined : this.askWithoutRun
    if (!run && !ask) {
      this.markFailed(accountId, state, 'failed')
      this.publishStatus(accountId)
      return
    }
    state.inflight = true
    log('debug', 'usage', 'usage call', { accountId, reason })
    this.publishStatus(accountId)
    const outcome = await new Promise<UsageCallOutcome>((resolve) => {
      if (run) state.callTimer = setTimeout(() => resolve({ kind: 'timeout' }), this.callTimeoutMs)
      // The runless ask carries its own limit (20 s, `usageRun.ts`); it never rejects, but a throw counts as failed.
      const asked = (async () => (run ? run.usage!() : ask!(accountId)))()
      asked.then(
        (value) => resolve(run ? { kind: 'value', value } : (value as UsageCallOutcome)),
        () => resolve({ kind: 'failed' })
      )
    })
    if (this.states.get(accountId) !== state || !this.enabled) return // dropped: switched off
    if (state.callTimer) clearTimeout(state.callTimer)
    state.callTimer = null
    state.inflight = false
    this.handle(accountId, state, outcome)
    if (state.again) {
      state.again = false
      this.request(accountId, state, 'coalesced')
    }
    this.publishStatus(accountId)
  }

  private handle(accountId: AccountId, state: AccountState, outcome: UsageCallOutcome): void {
    if (outcome.kind === 'failed' || outcome.kind === 'timeout') return this.markFailed(accountId, state, outcome.kind === 'timeout' ? 'timeout' : 'failed')
    let windows: UsageWindow[]
    if (outcome.kind === 'windows') {
      windows = outcome.windows // slice 76a: already parsed (a Codex account)
    } else {
      const parsed = parseUsage(outcome.value)
      if (parsed.kind === 'unavailable') {
        state.unavailable = true
        return this.clearFigures(accountId, state, 'unavailable')
      }
      if (parsed.kind === 'invalid') return this.markFailed(accountId, state, 'invalid')
      windows = parsed.windows
    }
    if (windows.length === 0) return this.markFailed(accountId, state, 'empty')
    this.publishFigures(accountId, state, windows)
  }

  /** Slice 76a (B1.4): figures a live Codex session reported (`account/rateLimits/updated`); no call, no throttle. */
  ingest(accountId: AccountId, windows: UsageWindow[]): void {
    if (!this.enabled || windows.length === 0) return
    const state = this.stateOf(accountId)
    state.lastCallAt = this.now() // fresh figures: a `fetch('open')` right after is throttled like any recent figure (the 60 s rule)
    this.publishFigures(accountId, state, windows)
    this.publishStatus(accountId)
  }

  private publishFigures(accountId: AccountId, state: AccountState, windows: UsageWindow[]): void {
    const previous = state.usage
    const usage: AccountUsage = { accountId, windows, fetchedAt: new Date(this.now()).toISOString(), sessionIds: this.sessionIdsOf(accountId) }
    state.usage = usage
    state.unavailable = false
    state.lastFailed = false
    if (!previous || !sameWindows(previous.windows, usage.windows)) this.deps.emit({ accountId, usage })
    this.scheduleReset(accountId, state, usage)
    try {
      this.deps.onFigures?.(accountId, windows, usage.fetchedAt)
    } catch (error) {
      log('warn', 'usage', 'onFigures failed', { accountId, error: error instanceof Error ? error.message : String(error) })
    }
  }

  /** Slice 49, P9: a failed, timed-out or unreadable answer keeps the older figures and flags the failure; nothing is emitted on `usage:changed`. */
  private markFailed(accountId: AccountId, state: AccountState, reason: 'empty' | 'invalid' | 'failed' | 'timeout'): void {
    state.lastFailed = true
    log('debug', 'usage', 'usage call failed', { accountId, reason })
  }

  /** The login has no plan limits (or a run without a usage method): no figures. */
  private clearFigures(accountId: AccountId, state: AccountState, reason: 'unavailable'): void {
    if (state.resetTimer) clearTimeout(state.resetTimer)
    state.resetTimer = null
    const had = state.usage !== null
    state.usage = null
    state.lastFailed = false
    log('debug', 'usage', 'usage unavailable', { accountId, reason })
    if (had) this.deps.emit({ accountId, usage: null })
  }

  /** Emits `usage:status` when the status of the account differs from the last one emitted. */
  private publishStatus(accountId: AccountId): void {
    const status = this.status(accountId)
    const last = this.published.get(accountId)
    if (last && isDeepStrictEqual(last, status)) return
    this.published.set(accountId, status)
    this.deps.emitStatus({ accountId, status })
  }

  /** B4.7: one refresh just after the earliest reset still ahead of us. */
  private scheduleReset(accountId: AccountId, state: AccountState, usage: AccountUsage): void {
    if (state.resetTimer) clearTimeout(state.resetTimer)
    state.resetTimer = null
    if (this.sessionIdsOf(accountId).length === 0) return // slice 49, B2.5: the reset refresh belongs to a live run
    const now = this.now()
    const ahead = usage.windows.flatMap((w) => (w.resetsAt !== null && Date.parse(w.resetsAt) > now ? [Date.parse(w.resetsAt)] : []))
    if (ahead.length === 0) return
    const wait = Math.min(...ahead) - now + USAGE_RESET_GRACE_MS
    if (wait > MAX_TIMER_MS) return // Node clamps a longer delay to 1 ms; the throttle would turn that into a 60 s poll
    state.resetTimer = setTimeout(() => {
      state.resetTimer = null
      if (this.states.get(accountId) === state) this.refresh(accountId, 'reset')
    }, wait)
  }
}

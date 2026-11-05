import type { AccountId, AccountUsage, ClaunesEvents, SessionId, UsageWindow } from '../../shared/contracts'
import { log } from '../platform/log'
import type { UsageHooks, UsageRefreshReason } from '../sessions/manager'
import type { SdkQueryHandle } from '../sessions/sdkClient'
import { parseUsage } from './adapter'

/** Decision 106, P1: at most one usage call per account in this time; triggers inside it collapse into one trailing call. */
export const USAGE_MIN_INTERVAL_MS = 60_000
export const USAGE_CALL_TIMEOUT_MS = 15_000
/** The reset-time refresh waits this long after the reset, so the server has rolled the window over. */
export const USAGE_RESET_GRACE_MS = 5_000
/** The longest delay `setTimeout` accepts (2^31 - 1 ms, about 24.8 days). */
const MAX_TIMER_MS = 2_147_483_647

export interface UsageMeterDeps {
  enabled: boolean
  emit(payload: ClaunesEvents['usage:changed']): void
  now?: () => number
  minIntervalMs?: number
  callTimeoutMs?: number
}

type Run = Pick<SdkQueryHandle, 'usage'>

interface AccountState {
  usage: AccountUsage | null
  unavailable: boolean
  lastCallAt: number | null
  inflight: boolean
  again: boolean
  throttleTimer: ReturnType<typeof setTimeout> | null
  resetTimer: ReturnType<typeof setTimeout> | null
  callTimer: ReturnType<typeof setTimeout> | null
}

type CallOutcome = { kind: 'value'; value: unknown } | { kind: 'failed' } | { kind: 'timeout' }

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

  constructor(private readonly deps: UsageMeterDeps) {
    this.enabled = deps.enabled
    this.now = deps.now ?? Date.now
    this.minIntervalMs = deps.minIntervalMs ?? USAGE_MIN_INTERVAL_MS
    this.callTimeoutMs = deps.callTimeoutMs ?? USAGE_CALL_TIMEOUT_MS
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
  }

  runEnded(sessionId: SessionId): void {
    const entry = this.runs.get(sessionId)
    if (!entry) return
    this.runs.delete(sessionId)
    const { accountId } = entry
    const state = this.states.get(accountId)
    if (this.sessionIdsOf(accountId).length === 0) {
      if (state) this.forget(accountId, state)
      if (state?.usage) this.deps.emit({ accountId, usage: null })
      return
    }
    if (state?.usage) {
      state.usage = { ...state.usage, sessionIds: this.sessionIdsOf(accountId) }
      this.deps.emit({ accountId, usage: state.usage })
    }
  }

  refresh(accountId: AccountId, reason: UsageRefreshReason): void {
    if (!this.enabled || this.sessionIdsOf(accountId).length === 0) return
    const state = this.stateOf(accountId)
    if (state.unavailable) return
    if (state.inflight) {
      state.again = true
      return
    }
    const now = this.now()
    if (state.lastCallAt !== null && now < state.lastCallAt + this.minIntervalMs) {
      if (!state.throttleTimer) {
        state.throttleTimer = setTimeout(() => {
          state.throttleTimer = null
          if (this.states.get(accountId) === state) this.refresh(accountId, 'coalesced')
        }, state.lastCallAt + this.minIntervalMs - now)
      }
      return
    }
    void this.call(accountId, state, reason)
  }

  get(accountId: AccountId): AccountUsage | null {
    return this.enabled ? (this.states.get(accountId)?.usage ?? null) : null
  }

  setEnabled(enabled: boolean): void {
    if (enabled === this.enabled) return
    this.enabled = enabled
    if (!enabled) {
      for (const [accountId, state] of [...this.states]) {
        this.forget(accountId, state)
        if (state.usage) this.deps.emit({ accountId, usage: null })
      }
      return
    }
    for (const accountId of new Set([...this.runs.values()].map((r) => r.accountId))) this.refresh(accountId, 'enabled')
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
      state = { usage: null, unavailable: false, lastCallAt: null, inflight: false, again: false, throttleTimer: null, resetTimer: null, callTimer: null }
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

  private async call(accountId: AccountId, state: AccountState, reason: UsageRefreshReason): Promise<void> {
    state.lastCallAt = this.now()
    const run = this.latestRun(accountId)
    if (!run?.usage) {
      state.unavailable = true
      this.clearFigures(accountId, state, 'unavailable')
      return
    }
    state.inflight = true
    log('debug', 'usage', 'usage call', { accountId, reason })
    const outcome = await new Promise<CallOutcome>((resolve) => {
      state.callTimer = setTimeout(() => resolve({ kind: 'timeout' }), this.callTimeoutMs)
      const asked = (async () => run.usage!())()
      asked.then(
        (value) => resolve({ kind: 'value', value }),
        () => resolve({ kind: 'failed' })
      )
    })
    if (this.states.get(accountId) !== state || !this.enabled) return // dropped: switched off, or the account lost its runs
    if (state.callTimer) clearTimeout(state.callTimer)
    state.callTimer = null
    state.inflight = false
    this.handle(accountId, state, outcome)
    if (state.again) {
      state.again = false
      this.refresh(accountId, 'coalesced')
    }
  }

  private handle(accountId: AccountId, state: AccountState, outcome: CallOutcome): void {
    if (outcome.kind !== 'value') return this.clearFigures(accountId, state, outcome.kind === 'timeout' ? 'timeout' : 'failed')
    const parsed = parseUsage(outcome.value)
    if (parsed.kind === 'unavailable') {
      state.unavailable = true
      return this.clearFigures(accountId, state, 'unavailable')
    }
    if (parsed.kind === 'invalid') return this.clearFigures(accountId, state, 'invalid')
    if (parsed.windows.length === 0) return this.clearFigures(accountId, state, 'empty')
    const previous = state.usage
    const usage: AccountUsage = { accountId, windows: parsed.windows, fetchedAt: new Date(this.now()).toISOString(), sessionIds: this.sessionIdsOf(accountId) }
    state.usage = usage
    if (!previous || !sameWindows(previous.windows, usage.windows)) this.deps.emit({ accountId, usage })
    this.scheduleReset(accountId, state, usage)
  }

  private clearFigures(accountId: AccountId, state: AccountState, reason: 'empty' | 'invalid' | 'failed' | 'timeout' | 'unavailable'): void {
    if (state.resetTimer) clearTimeout(state.resetTimer)
    state.resetTimer = null
    const had = state.usage !== null
    state.usage = null
    log('debug', 'usage', 'usage unavailable', { accountId, reason })
    if (had) this.deps.emit({ accountId, usage: null })
  }

  /** B4.7: one refresh just after the earliest reset still ahead of us. */
  private scheduleReset(accountId: AccountId, state: AccountState, usage: AccountUsage): void {
    if (state.resetTimer) clearTimeout(state.resetTimer)
    state.resetTimer = null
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

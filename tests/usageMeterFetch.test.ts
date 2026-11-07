import { isDeepStrictEqual } from 'node:util'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AccountUsageStatus, ClaunesEvents } from '../src/shared/contracts'
import { USAGE_MIN_INTERVAL_MS, UsageMeter } from '../src/main/usage/meter'
import type { UsageCallOutcome } from '../src/main/usage/usageRun'
import { usageResponse, type FakeRateLimits } from './fakes/fakeSdk'

// Slice 49a, B2: the fetch the account and profile screens ask for, the status, and the figures that stay.
const BASE = Date.parse('2026-11-07T12:00:00.000Z')
const at = (ms: number) => new Date(BASE + ms).toISOString()
const MIN = 60_000
const SEC = 1000

const limits = (over: Partial<FakeRateLimits> = {}): FakeRateLimits => ({
  five_hour: { utilization: 24, resets_at: at(92 * MIN) },
  seven_day: { utilization: 60, resets_at: at(3900 * MIN) },
  model_scoped: [{ display_name: 'Fable', utilization: 0, resets_at: at(3900 * MIN) }],
  ...over
})
const value = (response: unknown = usageResponse(limits())): UsageCallOutcome => ({ kind: 'value', value: response })
const okRun = () => ({ usage: vi.fn(async () => usageResponse(limits())) })

function setup(over: { enabled?: boolean; ask?: (id: string) => Promise<UsageCallOutcome>; loggedIn?: boolean; noAsk?: boolean } = {}) {
  const changed: ClaunesEvents['usage:changed'][] = []
  const statuses: AccountUsageStatus[] = []
  const ask = vi.fn(over.ask ?? (async () => value()))
  const meter = new UsageMeter({
    enabled: over.enabled ?? true,
    emit: (p) => changed.push(p),
    emitStatus: (p) => statuses.push(p.status),
    now: () => Date.now(),
    isLoggedIn: () => over.loggedIn ?? true,
    ...(over.noAsk ? {} : { askWithoutRun: ask })
  })
  return { meter, changed, statuses, ask }
}
const flush = () => vi.advanceTimersByTimeAsync(0)
const kinds = (statuses: AccountUsageStatus[]) => statuses.map((s) => s.kind)

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(BASE)
})
afterEach(() => vi.useRealTimers())

describe('UsageMeter.fetch and status (slice 49a)', () => {
  it('T9. with no live run, an open asks the runless ask once: loading, then figures, one usage:changed, no timer left', async () => {
    const { meter, changed, statuses, ask } = setup()
    meter.fetch('a', 'open')
    expect(ask).toHaveBeenCalledTimes(1)
    expect(ask).toHaveBeenCalledWith('a')
    await flush()
    expect(kinds(statuses)).toEqual(['loading', 'figures'])
    const last = statuses.at(-1)!
    expect(last.kind === 'figures' && last.refreshing).toBe(false)
    expect(last.kind === 'figures' && last.lastRefreshFailed).toBe(false)
    expect(changed).toHaveLength(1)
    expect(changed[0]!.usage!.windows).toHaveLength(3)
    expect(changed[0]!.usage!.sessionIds).toEqual([])
    expect(vi.getTimerCount()).toBe(0) // the reset refresh belongs to a live run
    expect(meter.status('a').kind).toBe('figures')
    meter.dispose()
  })

  it('T10. with a live run of the account, a refresh asks that run, not the runless ask (P11)', async () => {
    const { meter, ask } = setup()
    const run = okRun()
    meter.runStarted('s1', 'a', run)
    await flush()
    await vi.advanceTimersByTimeAsync(USAGE_MIN_INTERVAL_MS + 1)
    meter.fetch('a', 'refresh')
    await flush()
    expect(run.usage).toHaveBeenCalledTimes(2)
    expect(ask).not.toHaveBeenCalled()
    meter.dispose()
  })

  it('T11. figures 30 s old are not fetched on open (P10); at 61 s one call, and the status is figures with refreshing meanwhile', async () => {
    let release!: (o: UsageCallOutcome) => void
    const { meter, ask } = setup()
    meter.fetch('a', 'open')
    await flush()
    expect(ask).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(30 * SEC)
    meter.fetch('a', 'open')
    await flush()
    expect(ask).toHaveBeenCalledTimes(1)
    ask.mockImplementationOnce(() => new Promise<UsageCallOutcome>((r) => (release = r)))
    await vi.advanceTimersByTimeAsync(31 * SEC)
    meter.fetch('a', 'open')
    expect(ask).toHaveBeenCalledTimes(2)
    const meanwhile = meter.status('a')
    expect(meanwhile.kind === 'figures' && meanwhile.refreshing).toBe(true)
    release(value())
    await flush()
    const after = meter.status('a')
    expect(after.kind === 'figures' && after.refreshing).toBe(false)
    meter.dispose()
  })

  it('T12. a refresh 10 s after a call makes no call now, one trailing call at 60 s; the status shows it as refreshing', async () => {
    const { meter, ask } = setup()
    meter.fetch('a', 'open')
    await flush()
    await vi.advanceTimersByTimeAsync(10 * SEC)
    meter.fetch('a', 'refresh')
    expect(ask).toHaveBeenCalledTimes(1)
    const waiting = meter.status('a')
    expect(waiting.kind === 'figures' && waiting.refreshing).toBe(true)
    await vi.advanceTimersByTimeAsync(49 * SEC)
    expect(ask).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1 * SEC)
    expect(ask).toHaveBeenCalledTimes(2)
    meter.dispose()
  })

  it('T13. a failing refresh keeps the old figures, flags the failure and emits no null (P9)', async () => {
    const { meter, changed, ask } = setup()
    meter.fetch('a', 'open')
    await flush()
    const before = meter.get('a')!
    ask.mockResolvedValueOnce({ kind: 'failed' })
    await vi.advanceTimersByTimeAsync(USAGE_MIN_INTERVAL_MS + 1)
    meter.fetch('a', 'refresh')
    await flush()
    const status = meter.status('a')
    expect(status.kind).toBe('figures')
    if (status.kind !== 'figures') throw new Error('unreachable')
    expect(status.lastRefreshFailed).toBe(true)
    expect(status.usage.windows).toEqual(before.windows)
    expect(status.usage.fetchedAt).toBe(before.fetchedAt)
    expect(changed.some((c) => c.usage === null)).toBe(false)
    expect(meter.get('a')).not.toBeNull()
    // a later success clears the flag
    await vi.advanceTimersByTimeAsync(USAGE_MIN_INTERVAL_MS + 1)
    meter.fetch('a', 'refresh')
    await flush()
    const healed = meter.status('a')
    expect(healed.kind === 'figures' && healed.lastRefreshFailed).toBe(false)
    meter.dispose()
  })

  it('T13b. an unreadable answer and an answer with no window also keep the figures', async () => {
    const { meter, ask } = setup()
    meter.fetch('a', 'open')
    await flush()
    for (const answer of [value('nonsense'), value(usageResponse({}))]) {
      ask.mockResolvedValueOnce(answer)
      await vi.advanceTimersByTimeAsync(USAGE_MIN_INTERVAL_MS + 1)
      meter.fetch('a', 'refresh')
      await flush()
      const status = meter.status('a')
      expect(status.kind === 'figures' && status.lastRefreshFailed).toBe(true)
    }
    meter.dispose()
  })

  it('T14. without figures, a timeout gives the status failed', async () => {
    const { meter, statuses } = setup({ ask: async () => ({ kind: 'timeout' }) })
    meter.fetch('a', 'open')
    await flush()
    expect(meter.status('a')).toEqual({ kind: 'failed' })
    expect(kinds(statuses)).toEqual(['loading', 'failed'])
    meter.dispose()
  })

  it('T14b. without an ask wired the status is failed and nothing throws', async () => {
    const { meter } = setup({ noAsk: true })
    meter.fetch('a', 'open')
    await flush()
    expect(meter.status('a')).toEqual({ kind: 'failed' })
    meter.dispose()
  })

  it('T15. a login with no plan limits is unavailable; a later open asks again', async () => {
    const { meter, ask } = setup({ ask: async () => value(usageResponse(null)) })
    meter.fetch('a', 'open')
    await flush()
    expect(meter.status('a')).toEqual({ kind: 'unavailable' })
    expect(meter.get('a')).toBeNull()
    await vi.advanceTimersByTimeAsync(USAGE_MIN_INTERVAL_MS + 1)
    meter.fetch('a', 'open')
    expect(ask).toHaveBeenCalledTimes(2)
    meter.dispose()
  })

  it('T15b. an open inside the 60 s window clears unavailable and schedules one trailing call; a session trigger skips an unavailable account', async () => {
    const { meter, ask } = setup({ ask: async () => value(usageResponse(null)) })
    meter.fetch('a', 'open')
    await flush()
    await vi.advanceTimersByTimeAsync(5 * SEC)
    meter.fetch('a', 'open')
    expect(ask).toHaveBeenCalledTimes(1)
    expect(meter.status('a')).toEqual({ kind: 'loading' })
    await vi.advanceTimersByTimeAsync(55 * SEC)
    expect(ask).toHaveBeenCalledTimes(2)
    // unavailable again: a session trigger does nothing (even with a live run) until the next explicit ask
    const run = okRun()
    meter.runStarted('s1', 'a', run)
    await flush()
    await vi.advanceTimersByTimeAsync(USAGE_MIN_INTERVAL_MS + 1)
    meter.refresh('a', 'turn_end')
    await flush()
    expect(run.usage).toHaveBeenCalledTimes(0)
    meter.dispose()
  })

  it('T16. with the meter off a fetch makes no call and the status is off; switching off emits off for the known accounts', async () => {
    const off = setup({ enabled: false })
    off.meter.fetch('a', 'open')
    expect(off.ask).not.toHaveBeenCalled()
    expect(off.meter.status('a')).toEqual({ kind: 'off' })

    const { meter, statuses } = setup()
    meter.fetch('a', 'open')
    meter.fetch('b', 'open')
    await flush()
    statuses.length = 0
    meter.setEnabled(false)
    expect(statuses).toHaveLength(2)
    expect(statuses.every((s) => s.kind === 'off')).toBe(true)
    expect(meter.status('b')).toEqual({ kind: 'off' })
    meter.dispose()
  })

  it('T17. an account that is not logged in is not fetched for and its status is unchanged', async () => {
    const { meter, ask, statuses } = setup({ loggedIn: false })
    const before = meter.status('a')
    meter.fetch('a', 'open')
    meter.fetch('a', 'refresh')
    await flush()
    expect(ask).not.toHaveBeenCalled()
    expect(statuses).toHaveLength(0)
    expect(meter.status('a')).toEqual(before)
  })

  it('T18. the last run ending keeps the figures with no session, emits no null and leaves no timer (P8)', async () => {
    const { meter, changed } = setup()
    meter.runStarted('s1', 'a', okRun())
    await flush()
    expect(vi.getTimerCount()).toBeGreaterThan(0) // the reset timer
    meter.runEnded('s1')
    const kept = meter.get('a')
    expect(kept).not.toBeNull()
    expect(kept!.sessionIds).toEqual([])
    expect(kept!.windows).toHaveLength(3)
    expect(changed.some((c) => c.usage === null)).toBe(false)
    expect(changed.at(-1)!.usage!.sessionIds).toEqual([])
    expect(vi.getTimerCount()).toBe(0)
    const status = meter.status('a')
    expect(status.kind).toBe('figures')
    meter.dispose()
  })

  it('T18b. a trailing session trigger does not survive the last run', async () => {
    const { meter } = setup()
    const run = okRun()
    meter.runStarted('s1', 'a', run)
    await flush()
    await vi.advanceTimersByTimeAsync(10 * SEC)
    meter.refresh('a', 'turn_end') // trailing timer
    expect(vi.getTimerCount()).toBeGreaterThan(0)
    meter.runEnded('s1')
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(2 * MIN)
    expect(run.usage).toHaveBeenCalledTimes(1)
    meter.dispose()
  })

  it('T19. an equal status is emitted once, however many triggers produce it', async () => {
    let release!: (o: UsageCallOutcome) => void
    const { meter, statuses } = setup({ ask: () => new Promise<UsageCallOutcome>((r) => (release = r)) })
    meter.fetch('a', 'open')
    meter.fetch('a', 'open')
    meter.fetch('a', 'refresh')
    expect(kinds(statuses)).toEqual(['loading'])
    release(value())
    await flush()
    expect(statuses.every((s, i) => i === 0 || !isDeepEqual(s, statuses[i - 1]!))).toBe(true)
    meter.dispose()
  })
})

const isDeepEqual = (a: unknown, b: unknown): boolean => isDeepStrictEqual(a, b)

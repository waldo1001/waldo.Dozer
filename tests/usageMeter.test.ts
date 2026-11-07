import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaunesEvents } from '../src/shared/contracts'
import { USAGE_CALL_TIMEOUT_MS, USAGE_MIN_INTERVAL_MS, UsageMeter } from '../src/main/usage/meter'
import { usageResponse, type FakeRateLimits } from './fakes/fakeSdk'

const BASE = Date.parse('2026-11-05T12:00:00.000Z')
const at = (ms: number) => new Date(BASE + ms).toISOString()
const MIN = 60_000

const limits = (over: Partial<FakeRateLimits> = {}): FakeRateLimits => ({
  five_hour: { utilization: 24, resets_at: at(92 * MIN) },
  seven_day: { utilization: 60, resets_at: at(3900 * MIN) },
  model_scoped: [{ display_name: 'Fable', utilization: 0, resets_at: at(3900 * MIN) }],
  ...over
})
const okRun = (response: unknown = usageResponse(limits())) => ({ usage: vi.fn(async () => response) })

type Payload = ClaunesEvents['usage:changed']
function setup(deps: { enabled?: boolean } = {}) {
  const emits: Payload[] = []
  const meter = new UsageMeter({ enabled: deps.enabled ?? true, emit: (p) => emits.push(p), emitStatus: () => undefined, now: () => Date.now() })
  return { meter, emits }
}
const flush = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(BASE)
})
afterEach(() => vi.useRealTimers())

describe('UsageMeter', () => {
  it('8. a started run is asked at once; the figures and one emit follow', async () => {
    const { meter, emits } = setup()
    const run = okRun()
    meter.runStarted('s1', 'a1', run)
    expect(run.usage).toHaveBeenCalledTimes(1)
    await flush()
    const usage = meter.get('a1')!
    expect(usage.windows).toHaveLength(3)
    expect(usage.sessionIds).toEqual(['s1'])
    expect(emits).toHaveLength(1)
    expect(emits[0]).toEqual({ accountId: 'a1', usage })
    meter.dispose()
  })

  it('9. triggers inside 60 s collapse into one trailing call', async () => {
    const { meter } = setup()
    const run = okRun()
    meter.runStarted('s1', 'a1', run)
    await flush()
    await vi.advanceTimersByTimeAsync(10_000)
    meter.refresh('a1', 'turn_end')
    await vi.advanceTimersByTimeAsync(10_000)
    meter.refresh('a1', 'turn_end')
    await flush()
    expect(run.usage).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(USAGE_MIN_INTERVAL_MS)
    expect(run.usage).toHaveBeenCalledTimes(2)
    meter.dispose()
  })

  it('10. a refresh while a call is pending gives exactly one more call', async () => {
    const { meter } = setup()
    let release!: (v: unknown) => void
    const run = { usage: vi.fn().mockImplementationOnce(() => new Promise((r) => (release = r))).mockResolvedValue(usageResponse(limits())) }
    meter.runStarted('s1', 'a1', run)
    meter.refresh('a1', 'rate_limit')
    meter.refresh('a1', 'turn_end')
    expect(run.usage).toHaveBeenCalledTimes(1)
    release(usageResponse(limits()))
    await flush()
    await vi.advanceTimersByTimeAsync(USAGE_MIN_INTERVAL_MS)
    expect(run.usage).toHaveBeenCalledTimes(2)
    meter.dispose()
  })

  it('11. a second session of the account joins the figures; the trailing call uses its run', async () => {
    const { meter, emits } = setup()
    const run1 = okRun()
    const run2 = okRun()
    meter.runStarted('s1', 'a1', run1)
    await flush()
    await vi.advanceTimersByTimeAsync(1000)
    meter.runStarted('s2', 'a1', run2)
    expect(run2.usage).not.toHaveBeenCalled()
    expect(meter.get('a1')!.sessionIds).toEqual(['s1', 's2'])
    expect(emits.at(-1)!.usage!.sessionIds).toEqual(['s1', 's2'])
    await vi.advanceTimersByTimeAsync(USAGE_MIN_INTERVAL_MS)
    expect(run2.usage).toHaveBeenCalledTimes(1)
    expect(run1.usage).toHaveBeenCalledTimes(1)
    meter.dispose()
  })

  it('12. two accounts are asked at once, one call each', () => {
    const { meter } = setup()
    const r1 = okRun()
    const r2 = okRun()
    meter.runStarted('s1', 'a1', r1)
    meter.runStarted('s2', 'a2', r2)
    expect(r1.usage).toHaveBeenCalledTimes(1)
    expect(r2.usage).toHaveBeenCalledTimes(1)
    meter.dispose()
  })

  it('13. an unavailable account is not asked again by session triggers until a fetch asks (slice 49)', async () => {
    const { meter, emits } = setup()
    const run = okRun(usageResponse(null))
    meter.runStarted('s1', 'a1', run)
    await flush()
    expect(meter.get('a1')).toBeNull()
    expect(emits.filter((e) => e.usage !== null)).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(USAGE_MIN_INTERVAL_MS)
    meter.refresh('a1', 'turn_end')
    await flush()
    expect(run.usage).toHaveBeenCalledTimes(1)
    meter.runEnded('s1')
    meter.runStarted('s1', 'a1', run)
    expect(run.usage).toHaveBeenCalledTimes(1) // ending the last run no longer clears "unavailable"
    meter.fetch('a1', 'refresh') // an explicit ask tries again
    expect(run.usage).toHaveBeenCalledTimes(2)
    meter.dispose()
  })

  it('14. a failing call keeps the figures, flags the failure and does not throw (slice 49, P9)', async () => {
    const { meter, emits } = setup()
    const run = { usage: vi.fn().mockResolvedValueOnce(usageResponse(limits())).mockRejectedValue(new Error('boom')) }
    meter.runStarted('s1', 'a1', run)
    await flush()
    const before = meter.get('a1')
    expect(before).not.toBeNull()
    await vi.advanceTimersByTimeAsync(USAGE_MIN_INTERVAL_MS)
    meter.refresh('a1', 'turn_end')
    await flush()
    expect(emits.some((e) => e.usage === null)).toBe(false)
    expect(meter.get('a1')).toEqual(before)
    const status = meter.status('a1')
    expect(status.kind === 'figures' && status.lastRefreshFailed).toBe(true)
    meter.dispose()
  })

  it('15. a call that never settles times out after 15 s and the next one is allowed after 60 s', async () => {
    const { meter, emits } = setup()
    const run = { usage: vi.fn().mockResolvedValueOnce(usageResponse(limits())).mockImplementation(() => new Promise(() => {})) }
    meter.runStarted('s1', 'a1', run)
    await flush()
    await vi.advanceTimersByTimeAsync(USAGE_MIN_INTERVAL_MS)
    meter.refresh('a1', 'turn_end') // call 2: hangs
    expect(run.usage).toHaveBeenCalledTimes(2)
    expect(meter.get('a1')).not.toBeNull()
    await vi.advanceTimersByTimeAsync(USAGE_CALL_TIMEOUT_MS)
    expect(meter.get('a1')).not.toBeNull() // slice 49, P9: the figures stay, flagged
    expect(emits.some((e) => e.usage === null)).toBe(false)
    const status = meter.status('a1')
    expect(status.kind === 'figures' && status.lastRefreshFailed).toBe(true)
    await vi.advanceTimersByTimeAsync(USAGE_MIN_INTERVAL_MS - USAGE_CALL_TIMEOUT_MS)
    meter.refresh('a1', 'turn_end')
    expect(run.usage).toHaveBeenCalledTimes(3)
    meter.dispose()
  })

  it('16. the last run ending keeps the figures and clears every timer (slice 49, P8)', async () => {
    const { meter, emits } = setup()
    meter.runStarted('s1', 'a1', okRun())
    await flush()
    expect(vi.getTimerCount()).toBeGreaterThan(0) // the reset timer
    meter.runEnded('s1')
    expect(emits.some((e) => e.usage === null)).toBe(false)
    expect(emits.at(-1)!.usage!.sessionIds).toEqual([])
    expect(meter.get('a1')!.windows).toHaveLength(3)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('17. one of two runs ending leaves the figures with the other', async () => {
    const { meter, emits } = setup()
    meter.runStarted('s1', 'a1', okRun())
    await flush()
    await vi.advanceTimersByTimeAsync(1000)
    meter.runStarted('s2', 'a1', okRun())
    meter.runEnded('s1')
    expect(emits.at(-1)!.usage!.sessionIds).toEqual(['s2'])
    meter.dispose()
  })

  it('18. switching off clears, stops calls and drops a pending answer', async () => {
    const { meter, emits } = setup()
    const first = okRun()
    meter.runStarted('s1', 'a1', first)
    await flush()
    meter.setEnabled(false)
    expect(emits.at(-1)).toEqual({ accountId: 'a1', usage: null })
    expect(meter.get('a1')).toBeNull()
    meter.refresh('a1', 'turn_end')
    meter.runStarted('s9', 'a2', okRun())
    expect(first.usage).toHaveBeenCalledTimes(1)

    const { meter: m2, emits: e2 } = setup()
    let release!: (v: unknown) => void
    const pending = { usage: vi.fn(() => new Promise((r) => (release = r))) }
    m2.runStarted('s1', 'a1', pending)
    m2.setEnabled(false)
    release(usageResponse(limits()))
    await flush()
    expect(e2).toHaveLength(0)
    expect(m2.get('a1')).toBeNull()
    meter.dispose()
    m2.dispose()
  })

  it('19. switching on again asks the tracked run at once', async () => {
    const { meter } = setup()
    const run = okRun()
    meter.runStarted('s1', 'a1', run)
    await flush()
    meter.setEnabled(false)
    meter.setEnabled(true)
    expect(run.usage).toHaveBeenCalledTimes(2)
    meter.dispose()
  })

  it('20. constructed off, nothing is asked', () => {
    const { meter } = setup({ enabled: false })
    const run = okRun()
    meter.runStarted('s1', 'a1', run)
    expect(run.usage).not.toHaveBeenCalled()
    expect(meter.get('a1')).toBeNull()
  })

  it('21. a run without usage is never asked and shows nothing', async () => {
    const { meter } = setup()
    meter.runStarted('s1', 'a1', {})
    await flush()
    await vi.advanceTimersByTimeAsync(USAGE_MIN_INTERVAL_MS)
    meter.refresh('a1', 'turn_end')
    await flush()
    expect(meter.get('a1')).toBeNull()
  })

  it('22. an answer with the same windows does not emit again', async () => {
    const { meter, emits } = setup()
    const run = okRun()
    meter.runStarted('s1', 'a1', run)
    await flush()
    await vi.advanceTimersByTimeAsync(USAGE_MIN_INTERVAL_MS)
    meter.refresh('a1', 'turn_end')
    await flush()
    expect(run.usage).toHaveBeenCalledTimes(2)
    expect(emits).toHaveLength(1)
    meter.dispose()
  })

  it('23b. a reset further away than setTimeout can wait sets no timer', async () => {
    const { meter } = setup()
    const run = okRun(usageResponse({ seven_day: { utilization: 5, resets_at: at(30 * 24 * 60 * MIN) } }))
    meter.runStarted('s1', 'a1', run)
    await flush()
    expect(meter.get('a1')).not.toBeNull()
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(5 * MIN)
    expect(run.usage).toHaveBeenCalledTimes(1)
    meter.dispose()
  })

  it('23. the reset time triggers one refresh, 5 s after it', async () => {
    const { meter } = setup()
    const run = okRun(usageResponse({ five_hour: { utilization: 90, resets_at: at(10 * MIN) } }))
    meter.runStarted('s1', 'a1', run)
    await flush()
    await vi.advanceTimersByTimeAsync(10 * MIN + 5000)
    expect(run.usage).toHaveBeenCalledTimes(2)
    meter.dispose()
  })
})

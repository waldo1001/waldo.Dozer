import { describe, expect, it, vi } from 'vitest'
import { createRemoteServe } from '../src/main/sessionLinks/remoteServe'
import { LinkService, WAIT_MAX_MS, type LinkServiceDeps } from '../src/main/sessionLinks/service'
import type { LinkSubject } from '../src/main/sessionLinks/view'
import type { SessionManager } from '../src/main/sessions/manager'
import type { SessionSummary } from '../src/shared/contracts'
import type { LinkMethod } from '../src/shared/remoteLinks'
import { sessionLinkOf } from '../src/shared/sessionLinks'
import { summary } from './overviewHelpers'

// Slice 258d (B7.4): wait_for_session on another computer, and the serving side of `links:waitCheck`.

const THERE = '0b7c1111-2222-4333-8444-555566667777'
const LINK = `${sessionLinkOf(THERE)}@Mini`
const CANCELLED = { text: 'Wait cancelled.', isError: false }

function setup(opts: { granted?: boolean } = {}) {
  const state = { clock: 1_000, busy: true, sleeps: [] as number[], hang: false }
  const replies: unknown[] = []
  const call = vi.fn(async (_name: string, _method: LinkMethod, _payload: unknown): Promise<unknown> => (state.hang ? new Promise(() => undefined) : replies.shift()))
  const activity = { read: vi.fn(), waitStart: vi.fn(), waitEnd: vi.fn() }
  let wake: () => void = () => undefined
  const stuckSleep = { on: false }
  const deps: LinkServiceDeps = {
    grants: { has: () => opts.granted ?? true } as never,
    subject: () => undefined,
    chain: (id) => [id],
    loadEvents: async () => [],
    readerBusy: () => state.busy,
    now: () => state.clock,
    sleep: async (ms) => {
      state.sleeps.push(ms)
      state.clock += ms
      if (stuckSleep.on) await new Promise<void>((resolve) => (wake = resolve))
    },
    activity: activity as never,
    remote: { find: () => 'Mini', call, isLocal: () => false }
  }
  return { service: new LinkService(deps), state, replies, call, activity, stuckSleep, wake: () => wake() }
}
const tick = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

describe('wait on another computer (B7.4)', () => {
  it('asks every 2 seconds until done and returns that text', async () => {
    const s = setup()
    s.replies.push({ done: false }, { done: false }, { done: true, text: 'Stopped waiting: the session finished its turn' })
    expect(await s.service.wait('reader', { link: LINK })).toEqual({ text: 'Stopped waiting: the session finished its turn', isError: false })
    expect(s.call.mock.calls.map((c) => [c[0], c[1], c[2]])).toEqual([
      ['Mini', 'waitCheck', { id: THERE, waitedMs: 0 }],
      ['Mini', 'waitCheck', { id: THERE, waitedMs: 2000 }],
      ['Mini', 'waitCheck', { id: THERE, waitedMs: 4000 }]
    ])
    expect(s.state.sleeps).toEqual([2000, 2000])
    expect(s.activity.waitStart).not.toHaveBeenCalled()
    expect(s.activity.waitEnd).not.toHaveBeenCalled()
  })

  it('a call that fails ends the wait with its text as an error', async () => {
    const s = setup()
    s.call.mockRejectedValueOnce(new Error('No computer called "Mini" is connected. Call list_sessions to see the connected computers.'))
    expect(await s.service.wait('reader', { link: LINK })).toEqual({ text: 'No computer called "Mini" is connected. Call list_sessions to see the connected computers.', isError: true })
    expect(s.call).toHaveBeenCalledTimes(1)
  })

  it('a refusal there ends the wait; a malformed answer too', async () => {
    const s = setup()
    s.replies.push({ text: 'That session no longer exists in Dozer.', isError: true }, { done: 'yes' })
    expect(await s.service.wait('reader', { link: LINK })).toEqual({ text: 'That session no longer exists in Dozer.', isError: true })
    expect(await s.service.wait('reader', { link: LINK })).toEqual({ text: 'The answer could not be read.', isError: true })
  })

  it('a computer that never says done is not asked past the longest wait', async () => {
    const s = setup()
    s.call.mockImplementation(async () => ({ done: false }))
    expect(await s.service.wait('reader', { link: LINK })).toEqual({ text: 'The answer could not be read.', isError: true })
    expect((s.call.mock.calls.at(-1)![2] as { waitedMs: number }).waitedMs).toBe(WAIT_MAX_MS)
  })

  it('a Stop during a call or a sleep ends the wait and asks no more', async () => {
    const during = setup()
    during.state.hang = true
    const call = new AbortController()
    const first = during.service.wait('reader', { link: LINK }, call.signal)
    await tick()
    call.abort()
    expect(await first).toEqual(CANCELLED)
    expect(during.call).toHaveBeenCalledTimes(1)

    const sleeping = setup()
    sleeping.stuckSleep.on = true
    sleeping.replies.push({ done: false })
    const sleep = new AbortController()
    const second = sleeping.service.wait('reader', { link: LINK }, sleep.signal)
    await tick()
    sleep.abort()
    expect(await second).toEqual(CANCELLED)
    expect(sleeping.call).toHaveBeenCalledTimes(1)
  })

  it('an already stopped call asks nothing; a reader that is no longer busy gets no text of the answer', async () => {
    const s = setup()
    const gone = new AbortController()
    gone.abort()
    expect(await s.service.wait('reader', { link: LINK }, gone.signal)).toEqual(CANCELLED)
    expect(s.call).not.toHaveBeenCalled()
    s.call.mockImplementationOnce(async () => {
      s.state.busy = false
      return { done: true, text: 'late' }
    })
    expect(await s.service.wait('reader', { link: LINK })).toEqual(CANCELLED)
  })

  it('without a grant it calls nothing', async () => {
    const s = setup({ granted: false })
    expect((await s.service.wait('reader', { link: LINK })).isError).toBe(true)
    expect(s.call).not.toHaveBeenCalled()
  })
})

describe('serving links:waitCheck', () => {
  function serveFor(over: Partial<SessionSummary> | null) {
    const subject: LinkSubject | undefined =
      over === null ? undefined : { summary: summary({ id: THERE, title: 'Target', origin: 'dozer', status: 'working', ...over }), accountLabel: 'Test-Acct', pending: [], continuedAs: null, runningSubagents: 0 }
    const manager = { linkSubject: () => subject, linkEvents: async () => [] } as unknown as SessionManager
    return createRemoteServe({ manager: () => manager, targets: () => undefined })
  }

  it('a working session is not done; a finished one gives the wait text', async () => {
    expect(await serveFor({})('Laptop', 'waitCheck', { id: THERE, waitedMs: 0 })).toEqual({ done: false })
    const done = (await serveFor({ status: 'idle' })('Laptop', 'waitCheck', { id: THERE, waitedMs: 0 })) as { done: boolean; text: string }
    expect(done.done).toBe(true)
    expect(done.text).toMatch(/^Stopped waiting: the session finished its turn\n/)
  })

  it('an unknown session and one that is not a Dozer session are gone', async () => {
    const gone = { text: 'That session no longer exists in Dozer.', isError: true }
    expect(await serveFor(null)('Laptop', 'waitCheck', { id: THERE })).toEqual(gone)
    expect(await serveFor({ origin: 'external' })('Laptop', 'waitCheck', { id: THERE })).toEqual(gone)
  })

  it('the longest wait ends it; a waitedMs that is no number counts as 0', async () => {
    const late = (await serveFor({})('Laptop', 'waitCheck', { id: THERE, waitedMs: WAIT_MAX_MS })) as { done: boolean; text: string }
    expect(late.text).toContain('still working after 10 minutes')
    expect(await serveFor({})('Laptop', 'waitCheck', { id: THERE, waitedMs: '999999999' })).toEqual({ done: false })
  })
})

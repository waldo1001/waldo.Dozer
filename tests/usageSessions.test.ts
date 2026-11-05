import { describe, expect, it, vi } from 'vitest'
import type { UsageHooks } from '../src/main/sessions/manager'
import { rateLimitEvent, resultError, resultSuccess, systemInit } from './fakes/fakeSdk'
import { createHarness, flush } from './fakes/sessionsHarness'

const recorder = () => ({ runStarted: vi.fn(), runEnded: vi.fn(), refresh: vi.fn() }) satisfies UsageHooks
const thrower = (): UsageHooks => ({
  runStarted: () => {
    throw new Error('x')
  },
  runEnded: () => {
    throw new Error('x')
  },
  refresh: () => {
    throw new Error('x')
  }
})
const begin = async (usage?: UsageHooks) => {
  const h = createHarness(undefined, undefined, usage ? { usage } : {})
  const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'hi' })
  return { h, s, run: h.runs.at(-1)! }
}
const state = (h: ReturnType<typeof createHarness>, id: string) => h.manager.list().find((x) => x.id === id)!

describe('the session manager feeds the usage meter (B5)', () => {
  it('24. starting a session reports the run', async () => {
    const usage = recorder()
    const { s, run } = await begin(usage)
    expect(usage.runStarted).toHaveBeenCalledTimes(1)
    expect(usage.runStarted).toHaveBeenCalledWith(s.id, 'a1', run)
  })

  it('25. every rate limit event asks for a refresh; rejected still sets usageLimit', async () => {
    const usage = recorder()
    const { h, s, run } = await begin(usage)
    run.emit(systemInit(s.id))
    run.emit(rateLimitEvent(s.id, { status: 'allowed' }))
    await flush()
    expect(usage.refresh).toHaveBeenCalledWith('a1', 'rate_limit')
    usage.refresh.mockClear()
    run.emit(rateLimitEvent(s.id, { status: 'rejected', rateLimitType: 'five_hour' }))
    await flush()
    expect(usage.refresh).toHaveBeenCalledWith('a1', 'rate_limit')
    expect(state(h, s.id).usageLimit).toMatchObject({ rateLimitType: 'five_hour' })
  })

  it('26. a finished turn asks for a refresh, success and error alike', async () => {
    const usage = recorder()
    const { s, run } = await begin(usage)
    run.emit(resultSuccess(s.id))
    await flush()
    expect(usage.refresh).toHaveBeenCalledWith('a1', 'turn_end')
    usage.refresh.mockClear()
    run.emit(resultError(s.id, ['broke']))
    await flush()
    expect(usage.refresh).toHaveBeenCalledWith('a1', 'turn_end')
  })

  it('27. Done, a stream end and quit each end the run once', async () => {
    const usage = recorder()
    const h = createHarness(undefined, undefined, { usage })
    const a = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/a', firstMessage: 'a' })
    const b = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/b', firstMessage: 'b' })
    const c = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/c', firstMessage: 'c' })
    h.runs[0]!.emit(resultSuccess(a.id))
    await flush()
    await h.manager.markDone(a.id)
    expect(usage.runEnded.mock.calls.filter(([id]) => id === a.id)).toHaveLength(1)
    h.runs[1]!.end()
    await flush()
    expect(usage.runEnded.mock.calls.filter(([id]) => id === b.id)).toHaveLength(1)
    await h.manager.quitAll()
    expect(usage.runEnded.mock.calls.filter(([id]) => id === c.id)).toHaveLength(1)
    expect(usage.runEnded.mock.calls.filter(([id]) => id === a.id)).toHaveLength(1)
    expect(usage.runEnded.mock.calls.filter(([id]) => id === b.id)).toHaveLength(1)
  })

  it('28. hooks that throw change nothing', async () => {
    const plain = await begin()
    const broken = await begin(thrower())
    for (const { h, s, run } of [plain, broken]) {
      run.emit(systemInit(s.id))
      run.emit(rateLimitEvent(s.id, { status: 'rejected', rateLimitType: 'five_hour' }))
      run.emit(resultError(s.id, ['Usage limit reached']))
      await flush()
    }
    const pick = ({ h, s }: typeof plain) => {
      const x = state(h, s.id)
      return { status: x.status, usageLimit: x.usageLimit, turns: x.turns, notices: h.events(s.id).filter((e) => e.type === 'notice').length }
    }
    expect(pick(broken)).toEqual(pick(plain))
    expect(pick(broken).status).toBe('error')
    for (const { h, s, run } of [plain, broken]) {
      run.emit(resultSuccess(s.id))
      await flush()
      await h.manager.markDone(s.id)
    }
    expect(state(broken.h, broken.s.id).status).toBe('done')
    expect(state(broken.h, broken.s.id).status).toBe(state(plain.h, plain.s.id).status)
    await broken.h.manager.quitAll()
    await plain.h.manager.quitAll()
  })

  it('29. without a usage dep nothing breaks', async () => {
    const { h, s, run } = await begin()
    run.emit(resultSuccess(s.id))
    await flush()
    await h.manager.markDone(s.id)
    expect(state(h, s.id).status).toBe('done')
  })
})

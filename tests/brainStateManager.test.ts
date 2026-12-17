import { describe, expect, it } from 'vitest'
import type { SessionSummary } from '../src/shared/contracts'
import { rateLimitEvent, resultError, resultSuccess, systemInit } from './fakes/fakeSdk'
import { createHarness, flush } from './fakes/sessionsHarness'

// Slice 169a (A1.4): publish() hands every summary to the state history.
describe('the manager feeds the state history', () => {
  it('a started session and one turn: observe saw working, then idle', async () => {
    const seen: SessionSummary[] = []
    const h = createHarness(undefined, undefined, { stateHistory: { observe: (s) => void seen.push(s) } })
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'hi' })
    const run = h.runs.at(-1)!
    run.emit(systemInit(s.id))
    run.emit(resultSuccess(s.id))
    await flush()
    const states = seen.filter((x) => x.id === s.id).map((x) => x.status)
    expect(states).toContain('working')
    expect(states.at(-1)).toBe('idle')
    expect(states.indexOf('working')).toBeLessThan(states.lastIndexOf('idle'))
  })

  it('a rejected rate limit: observe received a summary with usageLimit set', async () => {
    const seen: SessionSummary[] = []
    const h = createHarness(undefined, undefined, { stateHistory: { observe: (s) => void seen.push(s) } })
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'hi' })
    const run = h.runs.at(-1)!
    run.emit(systemInit(s.id))
    run.emit(rateLimitEvent(s.id, { status: 'rejected', rateLimitType: 'five_hour' }))
    run.emit(resultError(s.id, ['Usage limit reached']))
    await flush()
    expect(seen.some((x) => x.id === s.id && x.usageLimit != null)).toBe(true)
  })
})

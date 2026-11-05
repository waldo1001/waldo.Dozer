import { describe, expect, it } from 'vitest'
import type { ChatEvent } from '../src/shared/contracts'
import { rateLimitEvent, resultError, resultSuccess, systemInit } from './fakes/fakeSdk'
import { createHarness, flush } from './fakes/sessionsHarness'

const RESET = Date.parse('2026-11-05T15:00:00.000Z') / 1000
const notices = (events: ChatEvent[]) => events.flatMap((e) => (e.type === 'notice' ? [e] : []))

async function limited(h = createHarness()) {
  const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'work on it' })
  const run = h.runs.at(-1)!
  run.emit(systemInit(s.id))
  run.emit(rateLimitEvent(s.id, { status: 'rejected', resetsAt: RESET, rateLimitType: 'five_hour' }))
  run.emit(resultError(s.id, ['Usage limit reached']))
  await flush()
  return { h, s, run }
}

const get = (h: ReturnType<typeof createHarness>, id: string) => h.manager.list().find((x) => x.id === id)!

describe('a rejected rate_limit_event (B2, B3)', () => {
  it('sets usageLimit, ends in error and notes it once, with the limit and its reset', async () => {
    const { h, s } = await limited()
    const now = get(h, s.id)
    expect(now.status).toBe('error')
    expect(now.usageLimit).toMatchObject({ rateLimitType: 'five_hour', resetsAt: new Date(RESET * 1000).toISOString(), overageDisabledReason: null })
    const warnings = notices(h.events(s.id)).filter((n) => n.level === 'warning')
    expect(warnings).toHaveLength(1)
    expect(warnings[0]!.text.startsWith('Out of usage: 5-hour limit, resets')).toBe(true)
    expect(warnings[0]!.text.endsWith('Continue on another account from the session header, or send again after the reset.')).toBe(true)
    expect(h.repository.get(s.id)?.usageLimit?.rateLimitType).toBe('five_hour')
  })

  it('two rejected events in one turn give exactly one notice', async () => {
    const h = createHarness()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'work' })
    const run = h.runs[0]!
    run.emit(systemInit(s.id))
    run.emit(rateLimitEvent(s.id, { status: 'rejected', rateLimitType: 'five_hour' }))
    run.emit(rateLimitEvent(s.id, { status: 'rejected', rateLimitType: 'seven_day' }))
    await flush()
    expect(notices(h.events(s.id)).filter((n) => n.level === 'warning')).toHaveLength(1)
  })

  it('an event without a reset time says "send again later"', async () => {
    const h = createHarness()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'work' })
    h.runs[0]!.emit(rateLimitEvent(s.id, { status: 'rejected', rateLimitType: 'seven_day' }))
    await flush()
    expect(notices(h.events(s.id)).find((n) => n.level === 'warning')?.text).toBe('Out of usage: weekly limit. Continue on another account from the session header, or send again later.')
    expect(get(h, s.id).usageLimit?.resetsAt).toBeNull()
  })

  it('allowed and allowed_warning change nothing', async () => {
    const h = createHarness()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'work' })
    h.runs[0]!.emit(rateLimitEvent(s.id, { status: 'allowed_warning', resetsAt: RESET, rateLimitType: 'five_hour' }))
    h.runs[0]!.emit(rateLimitEvent(s.id, { status: 'allowed' }))
    await flush()
    expect(get(h, s.id).usageLimit ?? null).toBeNull()
    expect(notices(h.events(s.id)).filter((n) => n.level === 'warning')).toHaveLength(0)
  })
})

describe('clearing it (B4)', () => {
  it('a successful turn clears it', async () => {
    const h = createHarness()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'work' })
    h.runs[0]!.emit(rateLimitEvent(s.id, { status: 'rejected', rateLimitType: 'five_hour' }))
    h.runs[0]!.emit(resultSuccess(s.id))
    await flush()
    expect(get(h, s.id)).toMatchObject({ status: 'idle', usageLimit: null })
  })

  it('a failed turn keeps it; a new send clears it', async () => {
    const { h, s } = await limited()
    expect(get(h, s.id).usageLimit).not.toBeNull()
    await h.manager.send(s.id, 'try again')
    expect(get(h, s.id)).toMatchObject({ status: 'working', usageLimit: null })
  })

  it('markDone clears it', async () => {
    const { h, s } = await limited()
    await h.manager.markDone(s.id)
    expect(get(h, s.id)).toMatchObject({ status: 'done', usageLimit: null })
  })

  it('the next turn can be limited again and gets its own notice', async () => {
    const { h, s, run } = await limited()
    await h.manager.send(s.id, 'again')
    run.emit(rateLimitEvent(s.id, { status: 'rejected', rateLimitType: 'five_hour' }))
    await flush()
    expect(notices(h.events(s.id)).filter((n) => n.level === 'warning')).toHaveLength(2)
  })
})

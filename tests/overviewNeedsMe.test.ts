import { describe, expect, it } from 'vitest'
import { isUsageLimited, needsMeList } from '../src/main/overview/needsMe'
import { summary } from './overviewHelpers'

describe('needsMeList (decision 20)', () => {
  it('puts waiting sessions first, oldest first, then unread idle sessions, oldest first', () => {
    const list = needsMeList([
      summary({ id: 'unread-new', status: 'idle', unread: true, needsMeSince: '2026-11-05T12:05:00.000Z' }),
      summary({ id: 'wait-new', status: 'waiting', waitingKind: 'permission', needsMeSince: '2026-11-05T12:03:00.000Z' }),
      summary({ id: 'unread-old', status: 'idle', unread: true, needsMeSince: '2026-11-05T12:01:00.000Z' }),
      summary({ id: 'wait-old', status: 'waiting', waitingKind: 'question', needsMeSince: '2026-11-05T12:02:00.000Z' })
    ])
    expect(list.map((s) => s.id)).toEqual(['wait-old', 'wait-new', 'unread-old', 'unread-new'])
  })

  it('leaves out working, read idle, error, interrupted, done and sessions from outside Claunes', () => {
    const list = needsMeList([
      summary({ id: 'working', status: 'working' }),
      summary({ id: 'read', status: 'idle', unread: false }),
      summary({ id: 'error', status: 'error', unread: true }),
      summary({ id: 'interrupted', status: 'interrupted' }),
      summary({ id: 'done', status: 'done', unread: true }),
      summary({ id: 'external', status: 'waiting', origin: 'external', needsMeSince: '2026-11-05T12:00:00.000Z' }),
      summary({ id: 'ok', status: 'waiting', needsMeSince: '2026-11-05T12:00:00.000Z' })
    ])
    expect(list.map((s) => s.id)).toEqual(['ok'])
  })

  it('puts entries without a timestamp last within their group, ordered by id, and does not mutate the input', () => {
    const input = [
      summary({ id: 'b', status: 'waiting', needsMeSince: null }),
      summary({ id: 'a', status: 'waiting', needsMeSince: null }),
      summary({ id: 'c', status: 'waiting', needsMeSince: '2026-11-05T12:00:00.000Z' })
    ]
    const copy = JSON.stringify(input)
    expect(needsMeList(input).map((s) => s.id)).toEqual(['c', 'a', 'b'])
    expect(JSON.stringify(input)).toBe(copy)
  })
})

describe('usage-limited sessions (slice 22, B6)', () => {
  const limit = (at: string) => ({ at, resetsAt: null, rateLimitType: 'five_hour', overageDisabledReason: null })

  it('come after waiting ones and before unread finished ones, oldest rejection first', () => {
    const list = needsMeList([
      summary({ id: 'D', status: 'idle', unread: true, needsMeSince: '2026-11-05T08:00:00.000Z' }),
      summary({ id: 'B', status: 'error', usageLimit: limit('2026-11-05T10:00:00.000Z') }),
      summary({ id: 'C', status: 'interrupted', usageLimit: limit('2026-11-05T09:00:00.000Z') }),
      summary({ id: 'A', status: 'waiting', waitingKind: 'permission', needsMeSince: '2026-11-05T12:00:00.000Z' })
    ])
    expect(list.map((s) => s.id)).toEqual(['A', 'C', 'B', 'D'])
  })

  it('appear once even when they are also unread, and tie-break on id', () => {
    const list = needsMeList([
      summary({ id: 'z', status: 'idle', unread: true, needsMeSince: '2026-11-05T08:00:00.000Z', usageLimit: limit('2026-11-05T10:00:00.000Z') }),
      summary({ id: 'y', status: 'error', usageLimit: limit('2026-11-05T10:00:00.000Z') })
    ])
    expect(list.map((s) => s.id)).toEqual(['y', 'z'])
  })

  it('leave out a done session, a working one and one from outside Claunes', () => {
    const limited = limit('2026-11-05T10:00:00.000Z')
    expect(needsMeList([summary({ id: 'done', status: 'done', usageLimit: limited }), summary({ id: 'w', status: 'working', usageLimit: limited }), summary({ id: 'x', status: 'error', origin: 'external', usageLimit: limited })])).toEqual([])
  })

  it('isUsageLimited needs a limit and an idle, error or interrupted status', () => {
    const limited = limit('2026-11-05T10:00:00.000Z')
    expect(isUsageLimited(summary({ status: 'working', usageLimit: limited }))).toBe(false)
    expect(isUsageLimited(summary({ status: 'waiting', usageLimit: limited }))).toBe(false)
    expect(isUsageLimited(summary({ status: 'done', usageLimit: limited }))).toBe(false)
    expect(isUsageLimited(summary({ status: 'idle', usageLimit: null }))).toBe(false)
    expect(isUsageLimited(summary({ status: 'error' }))).toBe(false)
    for (const status of ['idle', 'error', 'interrupted'] as const) expect(isUsageLimited(summary({ status, usageLimit: limited }))).toBe(true)
  })
})

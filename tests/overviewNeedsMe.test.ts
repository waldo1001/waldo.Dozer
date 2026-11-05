import { describe, expect, it } from 'vitest'
import { needsMeList } from '../src/main/overview/needsMe'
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

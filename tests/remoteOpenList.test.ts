import { describe, expect, it } from 'vitest'
import { openSessions } from '../src/main/remote/openList'
import { MAX_OPEN_ROWS } from '../src/shared/remote'
import { summary } from './overviewHelpers'

describe('openSessions (127a, P2, P9)', () => {
  it('keeps only Claunes sessions that are not done: needs-me first in needsMeList order, then working, then the rest by newest activity', () => {
    const { sessions, more } = openSessions([
      summary({ id: 'import', origin: 'import', status: 'waiting', needsMeSince: '2026-11-05T09:00:00.000Z' }),
      summary({ id: 'done', status: 'done', endedAt: '2026-11-05T20:00:00.000Z' }),
      summary({ id: 'idle-old', status: 'idle', startedAt: '2026-11-05T10:00:00.000Z' }),
      summary({ id: 'idle-new', status: 'idle', startedAt: '2026-11-05T10:00:00.000Z', endedAt: '2026-11-05T15:00:00.000Z' }),
      summary({ id: 'working', status: 'working', startedAt: '2026-11-05T11:00:00.000Z' }),
      summary({ id: 'unread-idle', status: 'idle', unread: true, needsMeSince: '2026-11-05T12:05:00.000Z' }),
      summary({ id: 'wait-new', status: 'waiting', waitingKind: 'permission', needsMeSince: '2026-11-05T12:03:00.000Z' }),
      summary({ id: 'wait-old', status: 'waiting', waitingKind: 'question', needsMeSince: '2026-11-05T12:02:00.000Z' }),
      summary({ id: 'error', status: 'error', startedAt: '2026-11-05T12:00:00.000Z' })
    ])
    expect(sessions.map((s) => s.id)).toEqual(['wait-old', 'wait-new', 'unread-idle', 'working', 'idle-new', 'error', 'idle-old'])
    expect(more).toBe(0)
  })

  it('orders working sessions by newest activity too', () => {
    const { sessions } = openSessions([
      summary({ id: 'w-old', status: 'working', startedAt: '2026-11-05T10:00:00.000Z' }),
      summary({ id: 'w-new', status: 'working', startedAt: '2026-11-05T11:00:00.000Z' })
    ])
    expect(sessions.map((s) => s.id)).toEqual(['w-new', 'w-old'])
  })

  it('caps at 20 rows and counts what was cut: 25 open sessions give 20 and more 5', () => {
    expect(MAX_OPEN_ROWS).toBe(20)
    const many = Array.from({ length: 25 }, (_, i) => summary({ id: `s${String(i).padStart(2, '0')}`, status: 'idle', startedAt: `2026-11-05T10:${String(i).padStart(2, '0')}:00.000Z` }))
    const { sessions, more } = openSessions(many)
    expect(sessions).toHaveLength(20)
    expect(more).toBe(5)
    expect(sessions[0]!.id).toBe('s24') // the newest stay
    expect(sessions[19]!.id).toBe('s05')
  })

  it('does not count imported or done sessions in more, and does not mutate its input', () => {
    const input = [summary({ id: 'a' }), summary({ id: 'b', origin: 'import' }), summary({ id: 'c', status: 'done' })]
    const copy = JSON.stringify(input)
    expect(openSessions(input)).toEqual({ sessions: [input[0]], more: 0 })
    expect(JSON.stringify(input)).toBe(copy)
  })
})

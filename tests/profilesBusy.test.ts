import { describe, expect, it } from 'vitest'
import { busyForAccount, busyForProfile } from '../src/main/profiles/busy'
import type { SessionSummary } from '../src/shared/contracts'

const s = (over: Partial<SessionSummary>): SessionSummary => ({
  id: 's', profileId: 'p1', accountId: 'a1', projectPath: '/tmp/p', title: 't', titleSource: 'first_message', origin: 'claunes', status: 'idle', waitingKind: null, unread: false,
  needsMeSince: null, model: null, permissionMode: 'default', startedAt: '2026-11-05T10:00:00.000Z', endedAt: null, turns: 0, ...over
})

describe('busy state from session summaries', () => {
  it('an account is busy while a session of it works or waits, whatever the profile', () => {
    const list = [s({ status: 'working', profileId: 'p1' }), s({ id: 'x', status: 'idle', profileId: 'p2', accountId: 'a2' })]
    expect(busyForAccount(list, 'a1')).toBe(true)
    expect(busyForAccount(list, 'a2')).toBe(false)
    expect(busyForAccount([s({ status: 'waiting', waitingKind: 'permission' })], 'a1')).toBe(true)
  })

  it('finished, idle, error and interrupted sessions do not make it busy', () => {
    for (const status of ['idle', 'error', 'interrupted', 'done'] as const) {
      expect(busyForAccount([s({ status })], 'a1')).toBe(false)
      expect(busyForProfile([s({ status })], 'p1')).toBe(false)
    }
  })

  it('a profile is busy only for its own sessions; two profiles on one account are independent', () => {
    const list = [s({ status: 'working', profileId: 'p1' })]
    expect(busyForProfile(list, 'p1')).toBe(true)
    expect(busyForProfile(list, 'p2')).toBe(false)
    expect(busyForAccount(list, 'a1')).toBe(true)
  })

  it('a summary without an accountId (not yet set by the manager) counts through its profile when a resolver is given, else never', () => {
    const working = s({ status: 'working', accountId: undefined })
    expect(busyForAccount([working], 'a1')).toBe(false)
    expect(busyForAccount([s({ status: 'working', accountId: null })], 'a1')).toBe(false)
    expect(busyForAccount([working], 'a1', (profileId) => (profileId === 'p1' ? 'a1' : null))).toBe(true)
    expect(busyForAccount([working], 'a2', (profileId) => (profileId === 'p1' ? 'a1' : null))).toBe(false)
  })

  it('an explicit accountId on the summary wins over the profile resolver', () => {
    expect(busyForAccount([s({ status: 'working', accountId: 'a2' })], 'a1', () => 'a1')).toBe(false)
  })
})

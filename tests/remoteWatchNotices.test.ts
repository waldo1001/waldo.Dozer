import { describe, expect, it } from 'vitest'
import { badgeCount, planWatchNotice } from '../src/main/remote/remoteNotices'
import type { SessionSummary } from '../src/shared/contracts'
import { summary } from './overviewHelpers'

/** Slice 127b (decision 1494): a watched session that newly needs the user notifies on this Mac. */
const prefs = { enabled: true, waiting: true }
const host = { id: 'h1', name: 'Mini' }
const waiting = (over: Partial<SessionSummary> = {}): SessionSummary => summary({ id: 's1', title: 'Fix the build', status: 'waiting', waitingKind: 'permission', ...over })
const working = (): SessionSummary => summary({ id: 's1', title: 'Fix the build', status: 'working' })

describe('planWatchNotice (127b, P5)', () => {
  it('a session that turns needs-me while the window does not show that host gives one notice and the click event', () => {
    const plan = planWatchNotice(working(), waiting(), host, { prefs, shownHostId: null })
    expect(plan).toEqual({
      title: 'Claunes Agents',
      body: 'Fix the build on Mini needs you',
      click: { event: 'remote:open-session', payload: { hostId: 'h1', sessionId: 's1' } }
    })
    // another host is shown: this one is still background
    expect(planWatchNotice(working(), waiting(), host, { prefs, shownHostId: 'other' })).not.toBeNull()
  })

  it('a session that is new in the list and already needs the user notifies; one that already needed does not', () => {
    expect(planWatchNotice(undefined, waiting(), host, { prefs, shownHostId: null })).not.toBeNull()
    expect(planWatchNotice(waiting(), waiting({ title: 'Renamed' }), host, { prefs, shownHostId: null })).toBeNull()
  })

  it('an idle unread session needs the user too; a working one does not', () => {
    expect(planWatchNotice(working(), summary({ id: 's1', status: 'idle', unread: true }), host, { prefs, shownHostId: null })).not.toBeNull()
    expect(planWatchNotice(waiting(), working(), host, { prefs, shownHostId: null })).toBeNull()
  })

  it('none with notifications or the waiting kind off', () => {
    expect(planWatchNotice(working(), waiting(), host, { prefs: { enabled: false, waiting: true }, shownHostId: null })).toBeNull()
    expect(planWatchNotice(working(), waiting(), host, { prefs: { enabled: true, waiting: false }, shownHostId: null })).toBeNull()
  })

  it('none while the window shows that host (122f rules apply there)', () => {
    expect(planWatchNotice(working(), waiting(), host, { prefs, shownHostId: 'h1' })).toBeNull()
  })

  it('a session that is not a Claunes one never notifies; an untitled one is called "A session"', () => {
    expect(planWatchNotice(working(), waiting({ origin: 'import' }), host, { prefs, shownHostId: null })).toBeNull()
    expect(planWatchNotice(working(), waiting({ title: '' }), host, { prefs, shownHostId: null })?.body).toBe('A session on Mini needs you')
  })
})

describe('badgeCount with watched sessions (127b, P5)', () => {
  it('counts the watched waiting sessions beside this Mac and the shown host', () => {
    const local = [waiting({ id: 'a' })]
    const watched = [waiting({ id: 'w1' }), waiting({ id: 'w2' }), working()]
    expect(badgeCount(local, [], false, watched)).toBe(3)
    expect(badgeCount(local, [waiting({ id: 'h' })], true, watched)).toBe(4)
    expect(badgeCount(local, [], false)).toBe(1)
  })
})

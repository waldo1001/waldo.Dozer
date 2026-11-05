import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_NOTIFICATION_PREFS, loadNotificationPrefs, planNotification } from '../src/main/overview/notifications'
import { setVisibleSessions, viewedIdFor } from '../src/main/overview/viewed'
import { summary } from './overviewHelpers'

const prefs = DEFAULT_NOTIFICATION_PREFS

describe('planNotification (decision 23)', () => {
  it('waiting: a banner WITH sound, naming what is needed', () => {
    const plan = planNotification(summary({ status: 'working' }), summary({ status: 'waiting', waitingKind: 'permission' }), null, prefs)
    expect(plan).toMatchObject({ sessionId: 's1', silent: false, kind: 'waiting' })
    expect(plan?.body).toMatch(/permission/i)
    const question = planNotification(summary({ status: 'working' }), summary({ status: 'waiting', waitingKind: 'question' }), null, prefs)
    expect(question?.body).toMatch(/question/i)
  })

  it('finished and error: silent banners', () => {
    const finished = planNotification(summary({ status: 'working' }), summary({ status: 'idle', unread: true, turns: 1 }), null, prefs)
    expect(finished).toMatchObject({ silent: true, kind: 'finished' })
    const failed = planNotification(summary({ status: 'working' }), summary({ status: 'error' }), null, prefs)
    expect(failed).toMatchObject({ silent: true, kind: 'error' })
  })

  it('nothing for the session in view', () => {
    expect(planNotification(summary({ status: 'working' }), summary({ status: 'waiting', waitingKind: 'permission' }), 's1', prefs)).toBeNull()
    expect(planNotification(summary({ status: 'working' }), summary({ status: 'waiting', waitingKind: 'permission' }), 'other', prefs)).not.toBeNull()
  })

  it('nothing for either of two visible sessions (slice 21a), but a banner for a session that is not visible', () => {
    const working = summary({ status: 'working' })
    const waiting = summary({ status: 'waiting', waitingKind: 'permission' })
    setVisibleSessions(['s1', 's2'])
    expect(planNotification(working, waiting, viewedIdFor('s1'), prefs)).toBeNull()
    setVisibleSessions(['s2'])
    expect(planNotification(working, waiting, viewedIdFor('s1'), prefs)).not.toBeNull()
  })

  it('nothing for changes that are not a new need: still waiting, stopped by the user, new sessions, sessions from outside', () => {
    const waiting = summary({ status: 'waiting', waitingKind: 'permission' })
    expect(planNotification(waiting, { ...waiting, waitingKind: 'question' }, null, prefs)).toBeNull()
    expect(planNotification(summary({ status: 'working' }), summary({ status: 'idle', unread: false }), null, prefs)).toBeNull()
    expect(planNotification(undefined, summary({ status: 'working' }), null, prefs)).toBeNull()
    expect(planNotification(summary({ status: 'working', origin: 'external' }), summary({ status: 'waiting', origin: 'external' }), null, prefs)).toBeNull()
  })

  it('honours the preferences', () => {
    const w = [summary({ status: 'working' }), summary({ status: 'waiting', waitingKind: 'permission' })] as const
    expect(planNotification(w[0], w[1], null, { ...prefs, enabled: false })).toBeNull()
    expect(planNotification(w[0], w[1], null, { ...prefs, waiting: false })).toBeNull()
    expect(planNotification(summary({ status: 'working' }), summary({ status: 'idle', unread: true }), null, { ...prefs, finished: false })).toBeNull()
    expect(planNotification(summary({ status: 'working' }), summary({ status: 'error' }), null, { ...prefs, error: false })).toBeNull()
  })

  it('uses the title as the notification title', () => {
    expect(planNotification(summary({ status: 'working' }), summary({ status: 'error', title: 'Fix the build' }), null, prefs)?.title).toBe('Fix the build')
  })
})

describe('loadNotificationPrefs', () => {
  let dir: string | undefined
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true })
    dir = undefined
  })

  it('defaults to everything on when the file is missing or broken', () => {
    dir = mkdtempSync(join(tmpdir(), 'claunes-notif-'))
    expect(loadNotificationPrefs(join(dir, 'missing.json'))).toEqual(DEFAULT_NOTIFICATION_PREFS)
    writeFileSync(join(dir, 'bad.json'), '{nope')
    expect(loadNotificationPrefs(join(dir, 'bad.json'))).toEqual(DEFAULT_NOTIFICATION_PREFS)
  })

  it('reads known boolean switches and ignores everything else', () => {
    dir = mkdtempSync(join(tmpdir(), 'claunes-notif-'))
    writeFileSync(join(dir, 'n.json'), JSON.stringify({ finished: false, waiting: 'no', extra: 1 }))
    expect(loadNotificationPrefs(join(dir, 'n.json'))).toEqual({ ...DEFAULT_NOTIFICATION_PREFS, finished: false })
  })
})

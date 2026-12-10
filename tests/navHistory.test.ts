import { describe, expect, it } from 'vitest'
import type { Account, Profile, ScheduleView, SessionSummary, Space } from '../src/shared/contracts'
import {
  EMPTY_HISTORY,
  MENU_LIMIT,
  NAV_LIMIT,
  jump,
  menuEntries,
  placeExists,
  placeKey,
  placeLabel,
  placeOf,
  record,
  routeOfPlace,
  step,
  canStep,
  type NavHistory,
  type Place,
  type PlaceContext
} from '../src/renderer/src/navigation/history'

// Slice 158a, H1 to H12: the pure history of places.

function summary(over: Partial<SessionSummary> & { id: string }): SessionSummary {
  return {
    profileId: 'p1',
    accountId: 'a1',
    projectPath: '/a',
    title: 'Test-Title',
    titleSource: 'first_message',
    origin: 'claunes',
    status: 'idle',
    waitingKind: null,
    unread: false,
    needsMeSince: null,
    model: null,
    permissionMode: 'default',
    startedAt: '2026-12-10T10:00:00.000Z',
    endedAt: null,
    turns: 0,
    ...over
  } as SessionSummary
}
const space = (path: string, name: string): Space => ({ path, name, lastActivityAt: '', lastProfileId: null }) as unknown as Space

function ctx(over: Partial<PlaceContext> = {}): PlaceContext {
  return {
    summaries: [],
    listLoaded: true,
    spaces: [],
    spacesLoaded: true,
    chatFolder: '/home/chat-cwd',
    remoteGroups: null,
    profileById: () => undefined,
    accountById: () => undefined,
    schedules: [],
    schedulesLoaded: true,
    ...over
  }
}
const all = (): boolean => true
const sp = (path: string): Place => ({ kind: 'space', path })
const build = (...places: Place[]): NavHistory => places.reduce((h, p) => record(h, p), EMPTY_HISTORY)

describe('placeOf (H1 to H4)', () => {
  const s1 = summary({ id: 's1', projectPath: '/a' })
  const s2 = summary({ id: 's2', projectPath: '/a' })

  it('H1 a session that is a tab, and a space route, are the space place', () => {
    expect(placeOf({ kind: 'session', sessionId: 's1' }, [s1], [])).toEqual({ kind: 'space', path: '/a' })
    expect(placeOf({ kind: 'space', path: '/a' }, [s1], [])).toEqual({ kind: 'space', path: '/a' })
  })

  it('H2 two tabs of one space have one key (a tab switch is no step)', () => {
    const a = placeOf({ kind: 'session', sessionId: 's1' }, [s1, s2], [])!
    const b = placeOf({ kind: 'session', sessionId: 's2' }, [s1, s2], [])!
    expect(placeKey(a)).toBe(placeKey(b))
  })

  it('H3 an unknown session is no place; a session without a folder is a session place', () => {
    expect(placeOf({ kind: 'session', sessionId: 'nope' }, [s1], [])).toBeNull()
    const loose = summary({ id: 'x', projectPath: '' })
    expect(placeOf({ kind: 'session', sessionId: 'x' }, [loose], [])).toEqual({ kind: 'session', sessionId: 'x' })
  })

  it('H4 a screen is the route as is; an unknown kind is home; a remote session keeps its host', () => {
    expect(placeOf({ kind: 'settings' }, [], [])).toEqual({ kind: 'screen', route: { kind: 'settings' } })
    expect(placeOf({ kind: 'xyz' }, [], [])).toEqual({ kind: 'screen', route: { kind: 'home' } })
    expect(placeOf({ kind: 'remote-session', hostId: 'h1', sessionId: 'r1' }, [], [])).toEqual({ kind: 'remote-session', hostId: 'h1', sessionId: 'r1' })
  })

  it('placeKey is stable per kind', () => {
    expect(placeKey(sp('/a'))).toBe('space:/a')
    expect(placeKey({ kind: 'session', sessionId: 's' })).toBe('session:s')
    expect(placeKey({ kind: 'remote-session', hostId: null, sessionId: 'r' })).toBe('remote::r')
    expect(placeKey({ kind: 'screen', route: { kind: 'account', accountId: 'acc' } })).toBe('screen:account:acc')
    expect(placeKey({ kind: 'screen', route: { kind: 'home' } })).toBe('screen:home:')
  })
})

describe('record, step, menu (H5 to H9)', () => {
  it('H5 the same key twice returns the very same object', () => {
    const h = build(sp('/a'))
    expect(record(h, sp('/a'))).toBe(h)
  })

  it('H6 a new place after going back drops the forward places', () => {
    const h = build(sp('/a'), sp('/b'), sp('/c'))
    const back = step(h, -1, all)!
    expect(back.index).toBe(1)
    const next = record(back, sp('/d'))
    expect(next.entries).toEqual([sp('/a'), sp('/b'), sp('/d')])
    expect(next.index).toBe(2)
  })

  it('H7 55 distinct places keep the newest 50', () => {
    let h = EMPTY_HISTORY
    for (let i = 1; i <= 55; i++) h = record(h, sp(`/p${i}`))
    expect(NAV_LIMIT).toBe(50)
    expect(h.entries).toHaveLength(50)
    expect(h.entries[0]).toEqual(sp('/p6'))
    expect(h.index).toBe(49)
  })

  it('H8 a gone place is skipped; nothing left gives null', () => {
    const h = build(sp('/a'), sp('/b'), sp('/c'))
    const goneB = (p: Place): boolean => placeKey(p) !== 'space:/b'
    expect(step(h, -1, goneB)!.index).toBe(0)
    const goneAB = (p: Place): boolean => placeKey(p) === 'space:/c'
    expect(step(h, -1, goneAB)).toBeNull()
    expect(canStep(h, -1, goneAB)).toBe(false)
    expect(canStep(h, -1, all)).toBe(true)
    expect(canStep(h, 1, all)).toBe(false)
  })

  it('H9 the menu lists up to 15 existing places, nearest first', () => {
    let h = EMPTY_HISTORY
    for (let i = 0; i < 20; i++) h = record(h, sp(`/p${i}`))
    expect(MENU_LIMIT).toBe(15)
    expect(menuEntries(h, -1, all)).toEqual([18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4])
    expect(menuEntries(h, 1, all)).toEqual([])
    const back = jump(h, 5)
    expect(back.index).toBe(5)
    expect(menuEntries(back, 1, all).slice(0, 2)).toEqual([6, 7])
  })

  it('an empty history has nothing to step to', () => {
    expect(step(EMPTY_HISTORY, -1, all)).toBeNull()
    expect(EMPTY_HISTORY.index).toBe(-1)
  })
})

describe('labels, existence, routes (H10 to H12)', () => {
  const profile = { id: 'pr1', name: 'Test-Prof' } as Profile
  const account = { id: 'ac1', label: 'Test-Acct' } as Account
  const schedule = { id: 'sc1', name: 'Test-Sched' } as ScheduleView
  const c = ctx({
    summaries: [summary({ id: 's1', title: 'Test-One' })],
    spaces: [space('/work/alpha', 'alpha')],
    profileById: (id) => (id === 'pr1' ? profile : undefined),
    accountById: (id) => (id === 'ac1' ? account : undefined),
    schedules: [schedule],
    remoteGroups: [{ hostId: 'h1', name: 'Mac', state: 'open', more: 0, sessions: [summary({ id: 'r1', title: 'Test-Remote' })] }]
  })

  it('H10 labels', () => {
    expect(placeLabel(sp('/home/chat-cwd'), c)).toBe('Chats')
    expect(placeLabel(sp('/work/alpha'), c)).toBe('alpha')
    expect(placeLabel(sp('/work/unknown'), c)).toBe('unknown')
    expect(placeLabel({ kind: 'screen', route: { kind: 'brain' } }, c)).toBe('Agents')
    expect(placeLabel({ kind: 'screen', route: { kind: 'home' } }, c)).toBe('Home')
    expect(placeLabel({ kind: 'screen', route: { kind: 'settings' } }, c)).toBe('Settings')
    expect(placeLabel({ kind: 'screen', route: { kind: 'archive' } }, c)).toBe('Archive')
    expect(placeLabel({ kind: 'screen', route: { kind: 'fixture' } }, c)).toBe('Chat fixture')
    expect(placeLabel({ kind: 'screen', route: { kind: 'account', accountId: 'ac1' } }, c)).toBe('Test-Acct')
    expect(placeLabel({ kind: 'screen', route: { kind: 'profile', profileId: 'pr1' } }, c)).toBe('Test-Prof')
    expect(placeLabel({ kind: 'screen', route: { kind: 'schedule', scheduleId: 'sc1' } }, c)).toBe('Test-Sched')
    expect(placeLabel({ kind: 'screen', route: { kind: 'history', sessionId: 's1' } }, c)).toBe('Test-One')
    expect(placeLabel({ kind: 'session', sessionId: 's1' }, c)).toBe('Test-One')
    expect(placeLabel({ kind: 'session', sessionId: 'zzz' }, c)).toBe('Session')
    expect(placeLabel({ kind: 'remote-session', hostId: 'h1', sessionId: 'r1' }, c)).toBe('Test-Remote')
    expect(placeLabel({ kind: 'remote-session', hostId: 'h1', sessionId: 'zzz' }, c)).toBe('Session')
  })

  it('H11 existence', () => {
    expect(placeExists(sp('/work/gone'), c)).toBe(false)
    expect(placeExists(sp('/work/gone'), ctx({ ...c, spacesLoaded: false }))).toBe(true)
    expect(placeExists(sp('/work/alpha/'), c)).toBe(true)
    expect(placeExists(sp('/home/chat-cwd'), ctx({ spaces: [] }))).toBe(true)
    expect(placeExists({ kind: 'screen', route: { kind: 'profile', profileId: 'dead' } }, c)).toBe(false)
    expect(placeExists({ kind: 'screen', route: { kind: 'profile', profileId: 'pr1' } }, c)).toBe(true)
    expect(placeExists({ kind: 'screen', route: { kind: 'account', accountId: 'dead' } }, c)).toBe(false)
    expect(placeExists({ kind: 'screen', route: { kind: 'schedule', scheduleId: 'dead' } }, c)).toBe(false)
    expect(placeExists({ kind: 'screen', route: { kind: 'schedule', scheduleId: 'dead' } }, ctx({ schedulesLoaded: false }))).toBe(true)
    expect(placeExists({ kind: 'session', sessionId: 'zzz' }, c)).toBe(false)
    expect(placeExists({ kind: 'session', sessionId: 'zzz' }, ctx({ listLoaded: false }))).toBe(true)
    expect(placeExists({ kind: 'remote-session', hostId: null, sessionId: 'x' }, c)).toBe(true)
    expect(placeExists({ kind: 'screen', route: { kind: 'settings' } }, c)).toBe(true)
  })

  it('H12 routeOfPlace', () => {
    expect(routeOfPlace(sp('/a'))).toEqual({ kind: 'space', path: '/a' })
    expect(routeOfPlace({ kind: 'session', sessionId: 's' })).toEqual({ kind: 'session', sessionId: 's' })
    expect(routeOfPlace({ kind: 'remote-session', hostId: 'h', sessionId: 's' })).toEqual({ kind: 'remote-session', hostId: 'h', sessionId: 's' })
    expect(routeOfPlace({ kind: 'screen', route: { kind: 'settings' } })).toEqual({ kind: 'settings' })
  })
})

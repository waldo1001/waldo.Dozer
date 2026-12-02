import { describe, expect, it } from 'vitest'
import type { Space } from '../src/shared/contracts'
import type { RemoteOpenGroup } from '../src/shared/remote'
import { matchSpace, mergeRemote, mixRows, sortWithRemote, type RemoteRow } from '../src/renderer/src/remote/spaceMatch'
import { selectedRemoteOf } from '../src/renderer/src/remote/remoteSectionModel'
import { visibleSpaces } from '../src/renderer/src/spaces/model'
import { summary } from './overviewHelpers'

/** Slice 134b: which local space a remote chat belongs in, and how its row is mixed in. Pure. */

function space(name: string, over: Partial<Space> = {}): Space {
  return { path: `/l/${name}`, name, lastActivityAt: '2026-11-01T00:00:00.000Z', lastProfileId: null, defaultProfileId: null, active: [], done: [], historyCount: 0, hidden: false, ...over }
}
const group = (over: Partial<RemoteOpenGroup> = {}): RemoteOpenGroup => ({ hostId: 'h1', name: 'MacMini1', state: 'open', sessions: [], more: 0, ...over })

describe('slice 134b: matchSpace', () => {
  it('M1: the same origin matches whatever the folder names are', () => {
    expect(matchSpace([space('x', { originKey: 'g/a/x' })], '/r/other', 'g/a/x')).toBe('/l/x')
  })

  it('M2: different origins never match by name', () => {
    expect(matchSpace([space('x', { originKey: 'g/a/x' })], '/r/x', 'g/a/y')).toBeNull()
  })

  it('M3: a remote without origin matches one space of that name, whatever its origin', () => {
    expect(matchSpace([space('x', { originKey: 'g/a/x' })], '/r/x', null)).toBe('/l/x')
  })

  it('M4: an origin nobody has falls back to the name only for a space without origin', () => {
    expect(matchSpace([space('x', { originKey: null })], '/r/x', 'g/a/x')).toBe('/l/x')
    expect(matchSpace([space('x', { originKey: undefined })], '/r/x', 'g/a/x')).toBe('/l/x')
    expect(matchSpace([space('x', { originKey: 'g/b/x' })], '/r/x', 'g/a/x')).toBeNull()
  })

  it('M5: several spaces of the same origin: the one with the remote folder name wins, else none', () => {
    const spaces = [space('x', { originKey: 'g/a/x' }), space('x-review', { originKey: 'g/a/x' })]
    expect(matchSpace(spaces, '/r/x', 'g/a/x')).toBe('/l/x')
    expect(matchSpace(spaces, '/r/z', 'g/a/x')).toBeNull()
  })

  it('M6: two spaces of that name and no origin: no match', () => {
    expect(matchSpace([space('x', { path: '/a/x' }), space('x', { path: '/b/x' })], '/r/x', null)).toBeNull()
  })

  it('M7: a hidden space is no candidate', () => {
    expect(matchSpace([space('x', { hidden: true, originKey: 'g/a/x' })], '/r/x', 'g/a/x')).toBeNull()
    expect(matchSpace([space('x', { hidden: true })], '/r/x', null)).toBeNull()
  })
})

describe('slice 134b: mergeRemote', () => {
  it('M8: a Claude worktree session lands in the space of its repo', () => {
    const s = summary({ id: 'r1', projectPath: '/r/x/.claude/worktrees/w' })
    const { bySpace, leftovers } = mergeRemote([space('x')], [group({ sessions: [s] })], false)
    expect(bySpace.get('/l/x')).toEqual([{ hostId: 'h1', hostName: 'MacMini1', session: s }])
    expect(leftovers).toEqual([])
  })

  it('M9: while attached nothing merges and the groups stay as they are', () => {
    const groups = [group({ sessions: [summary({ id: 'r1', projectPath: '/r/x' })] })]
    const { bySpace, leftovers } = mergeRemote([space('x')], groups, true)
    expect(bySpace.size).toBe(0)
    expect(leftovers).toEqual(groups)
  })

  it('M10: a group whose chats all merged is dropped; cut rows keep it with only the more count', () => {
    const s = summary({ id: 'r1', projectPath: '/r/x' })
    expect(mergeRemote([space('x')], [group({ sessions: [s] })], false).leftovers).toEqual([])
    expect(mergeRemote([space('x')], [group({ sessions: [s], more: 5 })], false).leftovers).toEqual([group({ sessions: [], more: 5 })])
  })

  it('M10b: what did not match stays, in order; a group with nothing to merge is unchanged', () => {
    const a = summary({ id: 'a', projectPath: '/r/x' })
    const b = summary({ id: 'b', projectPath: '/r/elsewhere' })
    expect(mergeRemote([space('x')], [group({ sessions: [a, b] })], false).leftovers).toEqual([group({ sessions: [b] })])
    const empty = group({ sessions: [] })
    expect(mergeRemote([space('x')], [empty], false).leftovers).toEqual([empty])
  })

  it('M11: groups that are not open, and the This Mac group, pass through', () => {
    const s = summary({ id: 'r1', projectPath: '/r/x' })
    const groups = [group({ state: 'connecting', sessions: [s] }), group({ hostId: 'h2', state: 'unreachable', sessions: [s] }), group({ hostId: null, name: 'This Mac', sessions: [s] })]
    const { bySpace, leftovers } = mergeRemote([space('x')], groups, false)
    expect(bySpace.size).toBe(0)
    expect(leftovers).toEqual(groups)
  })

  it('M11b: the origin of the summary decides', () => {
    const s = summary({ id: 'r1', projectPath: '/r/zzz', originKey: 'g/a/x' })
    expect(mergeRemote([space('x', { originKey: 'g/a/x' })], [group({ sessions: [s] })], false).bySpace.get('/l/x')?.length).toBe(1)
  })
})

describe('slice 134b: mixRows', () => {
  const parent = summary({ id: 'P', startedAt: '2026-12-01T10:00:00.000Z' })
  const child = summary({ id: 'C', parentSessionId: 'P', startedAt: '2026-12-01T10:05:00.000Z' })
  const local = [
    { session: parent, depth: 0 },
    { session: child, depth: 1 }
  ]
  const remoteAt = (startedAt: string): RemoteRow => ({ hostId: 'h1', hostName: 'MacMini1', session: summary({ id: 'R', startedAt }) })
  const ids = (rows: ReturnType<typeof mixRows>): string[] => rows.map((r) => (r.kind === 'remote' ? r.row.session.id : r.session.id))

  it('M12: units go newest activity first; a tie puts local first; a child stays under its parent', () => {
    expect(ids(mixRows(local, [remoteAt('2026-12-01T10:30:00.000Z')]))).toEqual(['R', 'P', 'C'])
    expect(ids(mixRows(local, [remoteAt('2026-12-01T10:00:00.000Z')]))).toEqual(['P', 'C', 'R'])
  })

  it('M12b: without remote rows the local order is kept', () => {
    expect(mixRows(local, [])).toEqual([
      { kind: 'local', session: parent, depth: 0 },
      { kind: 'local', session: child, depth: 1 }
    ])
  })
})

describe('slice 134b: sortWithRemote', () => {
  it('M13: open on any Mac first, newest activity (remote included) first', () => {
    const a = space('a', { lastActivityAt: '2026-11-01T00:00:00.000Z' })
    const b = space('b', { active: [summary({ id: 'b1' })], lastActivityAt: '2026-12-01T11:00:00.000Z' })
    const c = space('c', { lastActivityAt: '2026-12-01T09:00:00.000Z' })
    const bySpace = new Map<string, RemoteRow[]>([[a.path, [{ hostId: 'h1', hostName: 'MacMini1', session: summary({ id: 'r', startedAt: '2026-12-01T12:00:00.000Z' }) }]]])
    expect(sortWithRemote([c, b, a], bySpace).map((s) => s.name)).toEqual(['a', 'b', 'c'])
  })
})

describe('slice 134b: visibleSpaces alsoOpen', () => {
  it('M14: a space open only on another Mac is in the short list', () => {
    const a = space('a')
    expect(visibleSpaces([a], { query: '', showAll: false, alsoOpen: new Set([a.path]) }).shown).toEqual([a])
    expect(visibleSpaces([a], { query: '', showAll: false }).shown).toEqual([])
  })
})

describe('slice 134b: selectedRemoteOf', () => {
  it('M15: the route remote-session gives the target, any other route none', () => {
    expect(selectedRemoteOf({ kind: 'remote-session', hostId: 'h', sessionId: 's' })).toEqual({ hostId: 'h', sessionId: 's' })
    expect(selectedRemoteOf({ kind: 'remote-session', sessionId: 's' })).toEqual({ hostId: null, sessionId: 's' })
    expect(selectedRemoteOf({ kind: 'session' })).toBeNull()
  })
})

describe('slice 135b: mergeRemote links', () => {
  const lk = (hostId: string, remotePath: string) => ({ spacePath: '/l/a', hostId, remotePath, updatedAt: 't' })
  it('K1: a remembered link wins when origin and name do not match; a hidden space is no candidate', () => {
    const s = summary({ id: 'r1', projectPath: '/r/z' })
    const groups = [group({ sessions: [s] })]
    const got = mergeRemote([space('a')], groups, false, [lk('h1', '/r/z')])
    expect(got.bySpace.get('/l/a')?.length).toBe(1)
    expect(got.leftovers).toEqual([])
    const hidden = mergeRemote([space('a', { hidden: true })], groups, false, [lk('h1', '/r/z')])
    expect(hidden.bySpace.size).toBe(0)
    expect(hidden.leftovers).toEqual(groups)
  })

  it('K1b: the link wins over a name match that points to another space', () => {
    const s = summary({ id: 'r1', projectPath: '/r/z' })
    const got = mergeRemote([space('a'), space('z')], [group({ sessions: [s] })], false, [lk('h1', '/r/z')])
    expect(got.bySpace.get('/l/a')?.length).toBe(1)
    expect(got.bySpace.has('/l/z')).toBe(false)
  })

  it('K2: a link of another host does not apply', () => {
    const s = summary({ id: 'r1', projectPath: '/r/z' })
    const got = mergeRemote([space('a')], [group({ sessions: [s] })], false, [lk('h2', '/r/z')])
    expect(got.bySpace.size).toBe(0)
  })
})

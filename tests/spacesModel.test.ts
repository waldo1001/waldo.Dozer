import { describe, expect, it } from 'vitest'
import { EMPTY_FORM, buildQuery } from '../src/renderer/src/archive/model'
import { archiveRouteOf, autoExpand, canExpand, defaultProfileItems, duplicateNames, filterSpaces, preselectProfileOf, historyMarker, pathHint, shouldOfferArchiveLink, splitSpaces, selectedSpacePath, toggleExpanded, visibleSpaces } from '../src/renderer/src/spaces/model'
import { filterSpacesBySession } from '../src/renderer/src/spaces/sessionFilter'
import type { Space } from '../src/shared/contracts'
import { summary } from './overviewHelpers'
import { makeAccount, makeProfile } from './fakes/sessionsHarness'

function space(name: string, over: Partial<Space> = {}): Space {
  return { path: `/w/${name}`, name, lastActivityAt: '2026-11-01T00:00:00.000Z', lastProfileId: null, defaultProfileId: null, active: [], done: [], historyCount: 0, hidden: false, ...over }
}

const many = Array.from({ length: 40 }, (_, i) => space(`proj-${String(i).padStart(2, '0')}`, i < 5 ? { active: [summary({ id: `s${i}` })] } : {}))

describe('visibleSpaces (slice 51: open spaces only)', () => {
  it('shows only spaces with an open session, in input order, and counts the rest', () => {
    const result = visibleSpaces(many, { query: '', showAll: false })
    expect(result.shown.map((s) => s.name)).toEqual(many.slice(0, 5).map((s) => s.name))
    expect(result.more).toBe(35)
    expect(result.collapsible).toBe(true)
  })

  it('keepPath keeps the space being looked at, after the open ones', () => {
    const result = visibleSpaces(many, { query: '', showAll: false, keepPath: many[20]!.path })
    expect(result.shown.map((s) => s.name)).toEqual([...many.slice(0, 5), many[20]!].map((s) => s.name))
    expect(result.more).toBe(34)
  })

  it('Show all lists everything; collapsible only when an inactive space exists', () => {
    const result = visibleSpaces(many, { query: '', showAll: true })
    expect(result.shown).toHaveLength(40)
    expect(result.more).toBe(0)
    expect(result.collapsible).toBe(true)
    const allActive = many.slice(0, 5)
    expect(visibleSpaces(allActive, { query: '', showAll: true }).collapsible).toBe(false)
  })

  it('no open space and no keepPath: nothing shown, everything under more', () => {
    const idle = many.slice(5)
    const result = visibleSpaces(idle, { query: '', showAll: false })
    expect(result.shown).toEqual([])
    expect(result.more).toBe(35)
  })

  it('a filter searches every space by name, case-insensitively, without the limit', () => {
    const result = visibleSpaces(many, { query: 'PROJ-3', showAll: false })
    expect(result.shown.map((s) => s.name)).toEqual(['proj-30', 'proj-31', 'proj-32', 'proj-33', 'proj-34', 'proj-35', 'proj-36', 'proj-37', 'proj-38', 'proj-39'])
    expect(result.more).toBe(0)
  })

  it('a hidden space with an open session is not listed', () => {
    const list = [space('a', { hidden: true, active: [summary()] }), space('b', { active: [summary({ id: 's2' })] })]
    expect(visibleSpaces(list, { query: '', showAll: false }).shown.map((s) => s.name)).toEqual(['b'])
  })

  it('never lists hidden spaces', () => {
    const list = [space('a'), space('b', { hidden: true }), space('c')]
    expect(visibleSpaces(list, { query: '', showAll: true }).shown.map((s) => s.name)).toEqual(['a', 'c'])
  })
})

describe('filterSpaces and splitSpaces', () => {
  it('matches the folder name only, ignoring surrounding spaces', () => {
    const list = [space('waldo.Jarvis'), space('other', { path: '/Users/waldo/other' })]
    expect(filterSpaces(list, '  jarvis ').map((s) => s.name)).toEqual(['waldo.Jarvis'])
    expect(filterSpaces(list, 'waldo').map((s) => s.name)).toEqual(['waldo.Jarvis'])
    expect(filterSpaces(list, '').map((s) => s.name)).toEqual(['waldo.Jarvis', 'other'])
  })

  it('separates hidden spaces, keeping the order', () => {
    const { visible, hidden } = splitSpaces([space('a'), space('b', { hidden: true }), space('c', { hidden: true })])
    expect(visible.map((s) => s.name)).toEqual(['a'])
    expect(hidden.map((s) => s.name)).toEqual(['b', 'c'])
  })
})

describe('small helpers', () => {
  it('pathHint shows the parent folder with the home directory shortened', () => {
    expect(pathHint('/Users/waldo/SourceCode/Community/waldo.Jarvis')).toBe('~/SourceCode/Community')
    expect(pathHint('/opt/work/x')).toBe('/opt/work')
    expect(pathHint('/x')).toBe('/')
  })

  it('history sessions carry a marker, Claunes sessions do not', () => {
    expect(historyMarker(summary({ origin: 'claunes' }))).toBeNull()
    expect(historyMarker(summary({ origin: 'import' }))).toBe('history')
    expect(historyMarker(summary({ origin: 'external' }))).toBe('history')
  })

  it('offers the Archive link only when the done list was cut', () => {
    expect(shouldOfferArchiveLink(space('a', { done: [summary()], historyCount: 1 }))).toBe(false)
    expect(shouldOfferArchiveLink(space('a', { done: [summary()], historyCount: 80 }))).toBe(true)
  })
})

describe('the archive link of a space', () => {
  it('lists a folder without text and with a generous limit; a text search keeps the default', () => {
    expect(buildQuery({ ...EMPTY_FORM, projectPath: '/w/a' })).toEqual({ text: '', projectPath: '/w/a', limit: 500 })
    expect(buildQuery({ ...EMPTY_FORM, text: 'bug', projectPath: '/w/a' })).toEqual({ text: 'bug', projectPath: '/w/a' })
  })
})

describe('the default profile of a space (decision 88)', () => {
  it('preselectProfileOf: the pin, else last used, else null', () => {
    expect(preselectProfileOf(space('x', { defaultProfileId: 'p2', lastProfileId: 'p1' }))).toBe('p2')
    expect(preselectProfileOf(space('x', { defaultProfileId: null, lastProfileId: 'p1' }))).toBe('p1')
    expect(preselectProfileOf(space('x'))).toBeNull()
  })

  it('without startable profiles only the automatic item exists', () => {
    expect(defaultProfileItems(space('x'), [], [], {})).toEqual([{ id: null, label: 'Last used (automatic)', checked: true }])
  })

  it('lists the startable profiles and checks the pinned one', () => {
    const accounts = [makeAccount({ id: 'a1', label: 'Test-Acc' })]
    const profiles = [makeProfile({ id: 'p1', name: 'Test-A', accountId: 'a1' }), makeProfile({ id: 'p2', name: 'Test-B', accountId: 'a1' })]
    expect(defaultProfileItems(space('x', { defaultProfileId: 'p2' }), profiles, accounts, {})).toEqual([
      { id: null, label: 'Last used (automatic)', checked: false },
      { id: 'p1', label: 'Test-A · Test-Acc', checked: false },
      { id: 'p2', label: 'Test-B · Test-Acc', checked: true }
    ])
  })

  it('a pin that is not startable checks nothing', () => {
    const accounts = [makeAccount({ id: 'a1', label: 'Test-Acc' })]
    const profiles = [makeProfile({ id: 'p1', name: 'Test-A', accountId: 'a1' })]
    const items = defaultProfileItems(space('x', { defaultProfileId: 'p9' }), profiles, accounts, {})
    expect(items[0]!.checked).toBe(false)
    expect(items.some((i) => i.checked)).toBe(false)
  })
})

describe('collapsible spaces (decision 103)', () => {
  const doneSpaces = [space('a'), space('b', { done: [summary({ id: 'd1', status: 'done' })] })]

  it('splitSpaces keeps a hidden space with an open session in hidden', () => {
    const { visible, hidden } = splitSpaces([space('a', { hidden: true, active: [summary()] }), space('b')])
    expect(hidden.map((s) => s.name)).toEqual(['a'])
    expect(visible.map((s) => s.name)).toEqual(['b'])
  })

  it('duplicateNames', () => {
    expect(duplicateNames([space('App', { path: '/x/App' }), space('App', { path: '/y/App' }), space('b')])).toEqual(new Set(['App']))
    expect(duplicateNames([space('a'), space('b')])).toEqual(new Set())
    expect(duplicateNames([space('App', { path: '/x/App' }), space('App', { path: '/y/App', hidden: true })])).toEqual(new Set(['App']))
    expect(duplicateNames([space('App', { path: '/x/App' }), space('app', { path: '/y/app' })])).toEqual(new Set())
  })

  it('canExpand', () => {
    expect(canExpand(space('a', { historyCount: 1 }))).toBe(true)
    expect(canExpand(space('a'))).toBe(false)
  })

  it('a filtered space has nothing to expand (slice 23)', () => {
    const result = filterSpacesBySession([space('a', { active: [summary({ profileId: 'p1' })], done: [summary({ id: 'd1', status: 'done' })], historyCount: 1 })], { kind: 'profile', profileId: 'p1' }, [])
    expect(result).toHaveLength(1)
    expect(canExpand(result[0]!)).toBe(false)
  })

  it('toggleExpanded adds then removes and never mutates', () => {
    const s = new Set(['/w/a'])
    expect(toggleExpanded(s, '/w/b')).toEqual(new Set(['/w/a', '/w/b']))
    expect(s.size).toBe(1)
    expect(toggleExpanded(new Set(['/w/a']), '/w/a')).toEqual(new Set())
  })

  it('autoExpand expands the space of a selected Done session once', () => {
    const next = autoExpand({ expanded: new Set(), lastAuto: null }, doneSpaces, 'd1')
    expect(next.expanded).toEqual(new Set(['/w/b']))
    expect(next.lastAuto).toBe('d1')
  })

  it('the same id does not re-expand after a collapse', () => {
    const st = { expanded: new Set<string>(), lastAuto: 'd1' }
    expect(autoExpand(st, doneSpaces, 'd1')).toBe(st)
  })

  it('a live session or no selection changes nothing', () => {
    const st = { expanded: new Set<string>(), lastAuto: null }
    expect(autoExpand(st, [space('a', { active: [summary({ id: 'l1' })] })], 'l1')).toBe(st)
    expect(autoExpand(st, doneSpaces, null)).toBe(st)
  })

  it('spaces that arrive later still expand', () => {
    const st = { expanded: new Set<string>(), lastAuto: null }
    expect(autoExpand(st, [], 'd1')).toBe(st)
    expect(autoExpand(st, doneSpaces, 'd1').expanded).toEqual(new Set(['/w/b']))
  })
})

describe('archiveRouteOf (slice 30)', () => {
  it('T29 carries the worktree paths of the space', () => {
    expect(archiveRouteOf(space('a', { worktreePaths: ['/w/a/.claude/worktrees/x'] }))).toEqual({ kind: 'archive', projectPath: '/w/a', alsoProjectPaths: ['/w/a/.claude/worktrees/x'] })
    expect(archiveRouteOf(space('a'))).toEqual({ kind: 'archive', projectPath: '/w/a', alsoProjectPaths: [] })
  })

  it('T30 filterSpacesBySession keeps worktreePaths and hides the link', () => {
    const s = space('a', { worktreePaths: ['/w/a/.claude/worktrees/x'], historyCount: 3, active: [summary({ id: 'l', profileId: 'p1' })] })
    const [filtered] = filterSpacesBySession([s], { kind: 'profile', profileId: 'p1' }, [])
    expect(filtered?.worktreePaths).toEqual(['/w/a/.claude/worktrees/x'])
    expect(filtered?.historyCount).toBe(0)
    expect(shouldOfferArchiveLink(filtered!)).toBe(false)
  })
})

describe('selectedSpacePath (slice 51)', () => {
  const list = [space('y', { path: '/y', done: [summary({ id: 'd1', status: 'done' })] }), space('z', { path: '/z', active: [summary({ id: 'a1' })] })]

  it('a space route names its path', () => {
    expect(selectedSpacePath(list, { kind: 'space', path: '/x' }, null)).toBe('/x')
  })

  it('a Done session or an open session names its owner space', () => {
    expect(selectedSpacePath(list, { kind: 'history', sessionId: 'd1' }, 'd1')).toBe('/y')
    expect(selectedSpacePath(list, { kind: 'session' }, 'a1')).toBe('/z')
  })

  it('nothing selected or an unknown id is null', () => {
    expect(selectedSpacePath(list, { kind: 'home' }, null)).toBeNull()
    expect(selectedSpacePath(list, { kind: 'home' }, 'nope')).toBeNull()
  })
})

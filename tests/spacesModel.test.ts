import { describe, expect, it } from 'vitest'
import { EMPTY_FORM, buildQuery } from '../src/renderer/src/archive/model'
import { SPACES_SHOWN, defaultProfileItems, filterSpaces, preselectProfileOf, historyMarker, pathHint, shouldOfferArchiveLink, splitSpaces, visibleSpaces } from '../src/renderer/src/spaces/model'
import type { Space } from '../src/shared/contracts'
import { summary } from './overviewHelpers'
import { makeAccount, makeProfile } from './fakes/sessionsHarness'

function space(name: string, over: Partial<Space> = {}): Space {
  return { path: `/w/${name}`, name, lastActivityAt: '2026-11-01T00:00:00.000Z', lastProfileId: null, defaultProfileId: null, active: [], done: [], historyCount: 0, hidden: false, ...over }
}

const many = Array.from({ length: 40 }, (_, i) => space(`proj-${String(i).padStart(2, '0')}`))

describe('visibleSpaces', () => {
  it('shows the 15 most recent (the list is already ordered) and counts the rest', () => {
    const result = visibleSpaces(many, { query: '', showAll: false })
    expect(SPACES_SHOWN).toBe(15)
    expect(result.shown.map((s) => s.name)).toEqual(many.slice(0, 15).map((s) => s.name))
    expect(result.more).toBe(25)
  })

  it('Show all lifts the limit', () => {
    const result = visibleSpaces(many, { query: '', showAll: true })
    expect(result.shown).toHaveLength(40)
    expect(result.more).toBe(0)
  })

  it('a filter searches every space by name, case-insensitively, without the limit', () => {
    const result = visibleSpaces(many, { query: 'PROJ-3', showAll: false })
    expect(result.shown.map((s) => s.name)).toEqual(['proj-30', 'proj-31', 'proj-32', 'proj-33', 'proj-34', 'proj-35', 'proj-36', 'proj-37', 'proj-38', 'proj-39'])
    expect(result.more).toBe(0)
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

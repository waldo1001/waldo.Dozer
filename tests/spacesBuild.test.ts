import { describe, expect, it } from 'vitest'
import { HISTORY_LIMIT, buildSpaces, type SpaceProject } from '../src/main/spaces/buildSpaces'
import { summary } from './overviewHelpers'

const live = (id: string): { id: string; deletedAt: null } => ({ id, deletedAt: null })
const gone = (id: string): { id: string; deletedAt: string } => ({ id, deletedAt: '2026-11-01T00:00:00.000Z' })
const project = (path: string, over: Partial<SpaceProject> = {}): SpaceProject => ({ path, lastUsedAt: '2026-11-05T09:00:00.000Z', lastProfileId: null, hiddenAt: null, defaultProfileId: null, ...over })

describe('buildSpaces: grouping', () => {
  it('makes one space per distinct project path across every origin, named after the folder', () => {
    const spaces = buildSpaces(
      [
        summary({ id: 'a', projectPath: '/w/alpha' }),
        summary({ id: 'b', projectPath: '/w/alpha', status: 'working' }),
        summary({ id: 'c', projectPath: '/w/beta', origin: 'import', status: 'done', profileId: '' }),
        summary({ id: 'd', projectPath: '/w/gamma', origin: 'external', status: 'done', profileId: 'acc' })
      ],
      [],
      [live('p1')]
    )
    expect(spaces.map((s) => [s.path, s.name]).sort()).toEqual([['/w/alpha', 'alpha'], ['/w/beta', 'beta'], ['/w/gamma', 'gamma']])
  })

  it('adds spaces that only exist in the projects table, and ignores sessions without a folder', () => {
    const spaces = buildSpaces([summary({ id: 'x', projectPath: '' }), summary({ id: 'y', projectPath: '/w/alpha' })], [project('/w/lonely')], [])
    expect(spaces.map((s) => s.path).sort()).toEqual(['/w/alpha', '/w/lonely'])
    const lonely = spaces.find((s) => s.path === '/w/lonely')!
    expect(lonely.active).toEqual([])
    expect(lonely.done).toEqual([])
    expect(lonely.historyCount).toBe(0)
    expect(lonely.lastActivityAt).toBe('2026-11-05T09:00:00.000Z')
  })

  it('a trailing slash and the root path do not produce an empty name', () => {
    const spaces = buildSpaces([summary({ id: 'a', projectPath: '/w/alpha/' })], [], [])
    expect(spaces[0]!.name).toBe('alpha')
  })
})

describe('buildSpaces: ordering by last activity', () => {
  it('sorts spaces by the newest session start OR end, newest first', () => {
    const spaces = buildSpaces(
      [
        summary({ id: 'a', projectPath: '/w/old', startedAt: '2026-11-01T10:00:00.000Z', endedAt: '2026-11-01T11:00:00.000Z' }),
        summary({ id: 'b', projectPath: '/w/ended-late', startedAt: '2026-11-01T09:00:00.000Z', endedAt: '2026-11-04T12:00:00.000Z', status: 'done' }),
        summary({ id: 'c', projectPath: '/w/started-late', startedAt: '2026-11-03T08:00:00.000Z' })
      ],
      [],
      []
    )
    expect(spaces.map((s) => s.name)).toEqual(['ended-late', 'started-late', 'old'])
    expect(spaces[0]!.lastActivityAt).toBe('2026-11-04T12:00:00.000Z')
  })

  it('keeps the order stable for equal activity (by name)', () => {
    const at = '2026-11-02T10:00:00.000Z'
    const spaces = buildSpaces([summary({ id: 'a', projectPath: '/w/zeta', startedAt: at }), summary({ id: 'b', projectPath: '/w/alpha', startedAt: at })], [], [])
    expect(spaces.map((s) => s.name)).toEqual(['alpha', 'zeta'])
  })

  it('orders active sessions by their own activity, newest first', () => {
    const spaces = buildSpaces(
      [
        summary({ id: 'old', projectPath: '/w/a', startedAt: '2026-11-01T10:00:00.000Z' }),
        summary({ id: 'new', projectPath: '/w/a', startedAt: '2026-11-03T10:00:00.000Z' })
      ],
      [],
      []
    )
    expect(spaces[0]!.active.map((s) => s.id)).toEqual(['new', 'old'])
  })
})

describe('buildSpaces: the Done group (decision 78)', () => {
  it('keeps live Claunes sessions active and puts done ones, imports and external sessions into done, newest first', () => {
    const spaces = buildSpaces(
      [
        summary({ id: 'live', projectPath: '/w/a', status: 'idle', startedAt: '2026-11-05T10:00:00.000Z' }),
        summary({ id: 'finished', projectPath: '/w/a', status: 'done', startedAt: '2026-11-02T10:00:00.000Z', endedAt: '2026-11-04T10:00:00.000Z' }),
        summary({ id: 'imported', projectPath: '/w/a', origin: 'import', status: 'done', profileId: '', startedAt: '2026-10-01T10:00:00.000Z', endedAt: '2026-10-01T11:00:00.000Z' }),
        summary({ id: 'outside', projectPath: '/w/a', origin: 'external', status: 'done', startedAt: '2026-11-03T10:00:00.000Z', endedAt: null })
      ],
      [],
      [live('p1')]
    )
    const a = spaces[0]!
    expect(a.active.map((s) => s.id)).toEqual(['live'])
    expect(a.done.map((s) => s.id)).toEqual(['finished', 'outside', 'imported'])
    expect(a.historyCount).toBe(3)
  })

  it('an imported session never counts as active, whatever its status says', () => {
    const spaces = buildSpaces([summary({ id: 'i', projectPath: '/w/a', origin: 'import', status: 'idle' })], [], [])
    expect(spaces[0]!.active).toEqual([])
    expect(spaces[0]!.done.map((s) => s.id)).toEqual(['i'])
  })

  it('a history-only folder is still a space', () => {
    const spaces = buildSpaces([summary({ id: 'i', projectPath: '/w/old', origin: 'import', status: 'done', profileId: '' })], [], [])
    expect(spaces).toHaveLength(1)
    expect(spaces[0]!.active).toEqual([])
    expect(spaces[0]!.historyCount).toBe(1)
  })

  it('bounds the done list at 50 but still reports the total', () => {
    const many = Array.from({ length: HISTORY_LIMIT + 7 }, (_, i) =>
      summary({ id: `h${String(i).padStart(3, '0')}`, projectPath: '/w/big', origin: 'import', status: 'done', profileId: '', startedAt: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString() })
    )
    const [space] = buildSpaces(many, [], [])
    expect(HISTORY_LIMIT).toBe(50)
    expect(space!.done).toHaveLength(50)
    expect(space!.historyCount).toBe(57)
    expect(space!.done[0]!.id).toBe('h056') // the newest survive the cut
  })
})

describe('buildSpaces: the remembered profile', () => {
  it('uses the stored profile when it is live', () => {
    const spaces = buildSpaces([summary({ id: 'a', projectPath: '/w/a', profileId: 'p1' })], [project('/w/a', { lastProfileId: 'p2' })], [live('p1'), live('p2')])
    expect(spaces[0]!.lastProfileId).toBe('p2')
  })

  it("falls back to the newest Claunes session's profile when none is stored", () => {
    const spaces = buildSpaces(
      [
        summary({ id: 'a', projectPath: '/w/a', profileId: 'p1', startedAt: '2026-11-01T10:00:00.000Z' }),
        summary({ id: 'b', projectPath: '/w/a', profileId: 'p2', startedAt: '2026-11-03T10:00:00.000Z' }),
        summary({ id: 'i', projectPath: '/w/a', origin: 'import', status: 'done', profileId: 'some-account', startedAt: '2026-11-04T10:00:00.000Z' })
      ],
      [project('/w/a')],
      [live('p1'), live('p2')]
    )
    expect(spaces[0]!.lastProfileId).toBe('p2')
  })

  it('is null when the folder has only history, or when the remembered profile is deleted or unknown', () => {
    const history = buildSpaces([summary({ id: 'i', projectPath: '/w/h', origin: 'import', status: 'done', profileId: '' })], [], [live('p1')])
    expect(history[0]!.lastProfileId).toBeNull()
    const deletedStored = buildSpaces([summary({ id: 'a', projectPath: '/w/a', profileId: 'p1' })], [project('/w/a', { lastProfileId: 'p9' })], [live('p1'), gone('p9')])
    expect(deletedStored[0]!.lastProfileId).toBeNull()
    const deletedFallback = buildSpaces([summary({ id: 'a', projectPath: '/w/a', profileId: 'p9' })], [], [gone('p9')])
    expect(deletedFallback[0]!.lastProfileId).toBeNull()
    const unknown = buildSpaces([summary({ id: 'a', projectPath: '/w/a', profileId: 'nope' })], [], [live('p1')])
    expect(unknown[0]!.lastProfileId).toBeNull()
  })
})

describe('buildSpaces: hidden', () => {
  it('flags a space hidden when its project row says so, and keeps it in the list', () => {
    const spaces = buildSpaces([summary({ id: 'a', projectPath: '/w/a' }), summary({ id: 'b', projectPath: '/w/b' })], [project('/w/a', { hiddenAt: '2026-11-05T12:00:00.000Z' })], [])
    expect(spaces.find((s) => s.path === '/w/a')!.hidden).toBe(true)
    expect(spaces.find((s) => s.path === '/w/b')!.hidden).toBe(false)
  })

  it("a stored last use of '' (a hide-only row) is not activity", () => {
    const spaces = buildSpaces([summary({ id: 'a', projectPath: '/w/a', startedAt: '2026-11-01T10:00:00.000Z' })], [project('/w/a', { lastUsedAt: '', hiddenAt: 'x' })], [])
    expect(spaces[0]!.lastActivityAt).toBe('2026-11-01T10:00:00.000Z')
  })
})

describe('buildSpaces: the pinned profile (decision 88)', () => {
  it('a live pin is kept next to the last used profile', () => {
    const [space] = buildSpaces([summary({ id: 'a', projectPath: '/w/a', profileId: 'p1' })], [project('/w/a', { defaultProfileId: 'p2', lastProfileId: 'p3' })], [live('p1'), live('p2'), live('p3')])
    expect(space).toMatchObject({ defaultProfileId: 'p2', lastProfileId: 'p3' })
  })

  it('a deleted or unknown pin reads as null and the last used fallback still works', () => {
    const [deleted] = buildSpaces([summary({ id: 'a', projectPath: '/w/a', profileId: 'p1' })], [project('/w/a', { defaultProfileId: 'p2' })], [live('p1'), gone('p2')])
    expect(deleted).toMatchObject({ defaultProfileId: null, lastProfileId: 'p1' })
    const [unknown] = buildSpaces([summary({ id: 'a', projectPath: '/w/a', profileId: 'p1' })], [project('/w/a', { defaultProfileId: 'nope' })], [live('p1')])
    expect(unknown!.defaultProfileId).toBeNull()
  })

  it('no row or no pin is null', () => {
    expect(buildSpaces([summary({ id: 'a', projectPath: '/w/a' })], [], [live('p1')])[0]!.defaultProfileId).toBeNull()
    expect(buildSpaces([summary({ id: 'a', projectPath: '/w/a' })], [project('/w/a')], [live('p1')])[0]!.defaultProfileId).toBeNull()
  })

  it('a history-only space can be pinned', () => {
    const spaces = buildSpaces([], [project('/w/h', { lastUsedAt: '', defaultProfileId: 'p1' })], [live('p1')])
    expect(spaces).toHaveLength(1)
    expect(spaces[0]).toMatchObject({ defaultProfileId: 'p1', lastProfileId: null, lastActivityAt: '' })
  })
})

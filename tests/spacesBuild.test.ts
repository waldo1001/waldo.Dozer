import { describe, expect, it, vi } from 'vitest'
import { HISTORY_LIMIT, buildSpaces, compareSpaces, type SpaceProject } from '../src/main/spaces/buildSpaces'
import { classifyFolder } from '../src/main/spaces/folderClass'
import { splitSpaces } from '../src/renderer/src/spaces/model'
import { summary } from './overviewHelpers'

const live = (id: string): { id: string; deletedAt: null } => ({ id, deletedAt: null })
const gone = (id: string): { id: string; deletedAt: string } => ({ id, deletedAt: '2026-11-01T00:00:00.000Z' })
const project = (path: string, over: Partial<SpaceProject> = {}): SpaceProject => ({ path, lastUsedAt: '2026-11-05T09:00:00.000Z', lastProfileId: null, hiddenAt: null, defaultProfileId: null, removedAt: null, ...over })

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

  it('a Windows project path is named after its folder and keeps its stored path (slice 129)', () => {
    const spaces = buildSpaces([summary({ id: 'a', projectPath: 'C:\\_Work\\iFacto\\AL\\CodeReviewBrain' })], [], [])
    expect(spaces[0]!.name).toBe('CodeReviewBrain')
    expect(spaces[0]!.path).toBe('C:\\_Work\\iFacto\\AL\\CodeReviewBrain')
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
        summary({ id: 'b', projectPath: '/w/ended-late', startedAt: '2026-11-01T09:00:00.000Z', endedAt: '2026-11-04T12:00:00.000Z' }),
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

describe('buildSpaces: open spaces first (decision 102)', () => {
  const names = (spaces: { name: string }[]): string[] => spaces.map((s) => s.name)
  const openQuiet = (openOver: Parameters<typeof summary>[0] = {}) =>
    buildSpaces(
      [
        summary({ id: 'o', projectPath: '/w/open', startedAt: '2026-11-01T10:00:00.000Z', ...openOver }),
        summary({ id: 'q', projectPath: '/w/quiet', status: 'done', startedAt: '2026-11-01T10:00:00.000Z', endedAt: '2026-11-05T18:00:00.000Z' })
      ],
      [],
      []
    )

  it('open before newer-but-done', () => {
    const spaces = openQuiet()
    expect(names(spaces)).toEqual(['open', 'quiet'])
    expect(spaces[1]!.lastActivityAt).toBe('2026-11-05T18:00:00.000Z')
  })

  it('an external session never lifts a space above an open one (DevOps Templates)', () => {
    const spaces = buildSpaces(
      [
        summary({ id: 'x', projectPath: '/w/ext', origin: 'external', status: 'done', profileId: 'acc', startedAt: '2026-11-03T22:44:00.000Z', endedAt: '2026-11-05T18:25:01.000Z' }),
        summary({ id: 'j', projectPath: '/w/live', startedAt: '2026-11-05T18:21:25.000Z' })
      ],
      [],
      []
    )
    expect(names(spaces)).toEqual(['live', 'ext'])
    expect(spaces[1]!.active).toEqual([])
  })

  it('inside each group newest activity then name', () => {
    const spaces = buildSpaces(
      [
        summary({ id: 'sx', projectPath: '/w/x', startedAt: '2026-11-02T10:00:00.000Z' }),
        summary({ id: 'sy', projectPath: '/w/y', startedAt: '2026-11-04T10:00:00.000Z' }),
        summary({ id: 'sm', projectPath: '/w/m', status: 'done', endedAt: '2026-11-05T10:00:00.000Z' }),
        summary({ id: 'sn', projectPath: '/w/n', status: 'done', startedAt: '2026-11-02T10:00:00.000Z', endedAt: '2026-11-03T10:00:00.000Z' }),
        summary({ id: 'sb', projectPath: '/w/b2', status: 'done', startedAt: '2026-11-01T00:00:00.000Z', endedAt: '2026-11-01T00:00:00.000Z' }),
        summary({ id: 'sa', projectPath: '/w/a2', status: 'done', startedAt: '2026-11-01T00:00:00.000Z', endedAt: '2026-11-01T00:00:00.000Z' })
      ],
      [],
      []
    )
    expect(names(spaces)).toEqual(['y', 'x', 'm', 'n', 'a2', 'b2'])
  })

  it('a space drops when its last open session is done', () => {
    expect(names(openQuiet({ status: 'done' }))).toEqual(['quiet', 'open'])
  })

  it.each(['interrupted', 'error'] as const)('a %s session keeps a space open', (status) => {
    const spaces = buildSpaces(
      [
        summary({ id: 'i', projectPath: '/w/i', status, startedAt: '2026-11-01T10:00:00.000Z' }),
        summary({ id: 'd', projectPath: '/w/d', status: 'done', endedAt: '2026-11-05T10:00:00.000Z' })
      ],
      [],
      []
    )
    expect(names(spaces)).toEqual(['i', 'd'])
  })

  it('a hidden space is sorted like any other and still flagged', () => {
    const spaces = buildSpaces(
      [
        summary({ id: 'h', projectPath: '/w/h', startedAt: '2026-11-01T10:00:00.000Z' }),
        summary({ id: 'd', projectPath: '/w/d', status: 'done', endedAt: '2026-11-05T10:00:00.000Z' })
      ],
      [project('/w/h', { hiddenAt: '2026-11-02T00:00:00.000Z' })],
      []
    )
    expect(names(spaces)).toEqual(['h', 'd'])
    expect(spaces[0]!.hidden).toBe(true)
  })

  it('compareSpaces is the exported rule', () => {
    const open = { path: '/w/open', name: 'open', lastActivityAt: '2026-11-01T00:00:00.000Z', active: [summary()] }
    const quiet = { path: '/w/quiet', name: 'quiet', lastActivityAt: '2026-11-05T00:00:00.000Z', active: [] }
    expect([quiet, open].sort(compareSpaces).map((s) => s.name)).toEqual(['open', 'quiet'])
    const b = { path: '/w/b', name: 'b', lastActivityAt: '2026-11-01T00:00:00.000Z', active: [summary()] }
    const a = { path: '/w/a', name: 'a', lastActivityAt: '2026-11-01T00:00:00.000Z', active: [summary()] }
    expect([b, a].sort(compareSpaces).map((s) => s.name)).toEqual(['a', 'b'])
  })

  it('equal name and equal activity fall back to the path, whatever the input order', () => {
    const y = { path: '/y/App', name: 'App', lastActivityAt: '2026-11-01T00:00:00.000Z', active: [] }
    const x = { path: '/x/App', name: 'App', lastActivityAt: '2026-11-01T00:00:00.000Z', active: [] }
    expect([y, x].sort(compareSpaces).map((s) => s.path)).toEqual(['/x/App', '/y/App'])
  })
})

describe('buildSpaces: spaces are repos (slice 30)', () => {
  const cls = (repos: string[]) => (p: string) => classifyFolder(p, { hasGitDir: (x) => repos.includes(x), tempRoots: ['/private/tmp', '/tmp'] })
  const imp = (id: string, projectPath: string, startedAt = '2026-11-01T10:00:00.000Z') => summary({ id, projectPath, origin: 'import', status: 'done', profileId: '', startedAt })
  const paths = (spaces: { path: string }[]): string[] => spaces.map((s) => s.path).sort()

  it('T8 only qualifying folders are spaces', () => {
    const spaces = buildSpaces(
      [
        imp('1', '/private/tmp/c/clones/run99-v7a1'),
        imp('2', '/Users/w/R/.cache/repos/x'),
        imp('3', '/Users/w/repo'),
        imp('4', '/Users/w/Temp/waldoAI'),
        imp('5', '/Users/w/WhereIsWaldo'),
        imp('6', '/Users/w/repo/App'),
        imp('7', '/Users/w/Temp/iFactoAI'),
        summary({ id: '8', projectPath: '/Users/w/Temp/iFactoAI', status: 'done' })
      ],
      [],
      [],
      { classify: cls(['/private/tmp/c/clones/run99-v7a1', '/Users/w/R/.cache/repos/x', '/Users/w/repo']) }
    )
    expect(paths(spaces)).toEqual(['/Users/w/Temp/iFactoAI', '/Users/w/repo'])
  })

  it('T9 an external session in a repo counts, in temp it does not', () => {
    const ext = (id: string, projectPath: string) => summary({ id, projectPath, origin: 'external', status: 'done', profileId: '' })
    const spaces = buildSpaces([ext('a', '/Users/w/repo'), ext('b', '/tmp/x')], [], [], { classify: cls(['/Users/w/repo', '/tmp/x']) })
    expect(paths(spaces)).toEqual(['/Users/w/repo'])
  })

  it('T10 a row written by recordStart makes a space, a hide-only or pin-only row does not', () => {
    const spaces = buildSpaces([], [project('/w/started'), project('/w/hideonly', { lastUsedAt: '', hiddenAt: 'x' }), project('/w/pinonly', { lastUsedAt: '', defaultProfileId: 'p1' })], [live('p1')], { classify: cls([]) })
    expect(paths(spaces)).toEqual(['/w/started'])
  })

  it('T11 a live session in an excluded folder keeps a space', () => {
    const spaces = buildSpaces([summary({ id: 'l', projectPath: '/tmp/x' })], [], [], { classify: cls([]) })
    expect(spaces).toHaveLength(1)
    expect(spaces[0]!.active.map((s) => s.id)).toEqual(['l'])
  })

  it('T12 a done Claunes session keeps a space, with its import neighbours', () => {
    const spaces = buildSpaces([summary({ id: 'c', projectPath: '/tmp/x', status: 'done' }), imp('i', '/tmp/x')], [], [], { classify: cls([]) })
    expect(spaces).toHaveLength(1)
    expect(spaces[0]!.historyCount).toBe(2)
  })

  it('T13 a live Claunes session in a Claude worktree has its own space (P1)', () => {
    const wt = '/w/repo/.claude/worktrees/x'
    const spaces = buildSpaces([summary({ id: 'l', projectPath: wt }), imp('i', '/w/repo')], [], [], { classify: cls(['/w/repo']) })
    expect(paths(spaces)).toEqual(['/w/repo', wt].sort())
    expect(spaces.find((s) => s.path === wt)!.active.map((s) => s.id)).toEqual(['l'])
    expect(spaces.find((s) => s.path === '/w/repo')!.worktreePaths).toEqual([])
  })

  it('T14 worktree sessions roll up into the parent', () => {
    const spaces = buildSpaces(
      [imp('a', '/w/repo', '2026-11-01T10:00:00.000Z'), imp('b', '/w/repo/.claude/worktrees/x', '2026-11-03T10:00:00.000Z'), imp('c', '/w/repo/.claude/worktrees/y', '2026-11-02T10:00:00.000Z')],
      [],
      [],
      { classify: cls(['/w/repo']) }
    )
    expect(spaces).toHaveLength(1)
    const [space] = spaces
    expect(space!.path).toBe('/w/repo')
    expect(space!.done.map((s) => s.id)).toEqual(['b', 'c', 'a'])
    expect(space!.historyCount).toBe(3)
    expect(space!.worktreePaths).toEqual(['/w/repo/.claude/worktrees/x', '/w/repo/.claude/worktrees/y'])
    expect(space!.lastActivityAt).toBe('2026-11-03T10:00:00.000Z')
    expect(space!.name).toBe('repo')
  })

  it('T15 rollup works for a gone worktree and needs a real parent', () => {
    const sessions = [imp('i', '/w/gone/.claude/worktrees/x')]
    expect(buildSpaces(sessions, [], [], { classify: cls([]) })).toEqual([])
    const spaces = buildSpaces(sessions, [], [], { classify: cls(['/w/gone']) })
    expect(spaces).toHaveLength(1)
    expect(spaces[0]!.active).toEqual([])
    expect(spaces[0]!.historyCount).toBe(1)
  })

  it('T16 a parent in temp or .cache takes no rollup', () => {
    const spaces = buildSpaces([imp('a', '/tmp/r/.claude/worktrees/x'), imp('b', '/w/.cache/r/.claude/worktrees/x')], [], [], { classify: cls(['/tmp/r', '/w/.cache/r']) })
    expect(spaces).toEqual([])
  })

  it('T17 a rule-2 parent takes the rollup (P4)', () => {
    const spaces = buildSpaces([summary({ id: 's', projectPath: '/tmp/r', status: 'done' }), imp('i', '/tmp/r/.claude/worktrees/x')], [], [], { classify: cls([]) })
    expect(spaces).toHaveLength(1)
    expect(spaces[0]!.path).toBe('/tmp/r')
    expect(spaces[0]!.historyCount).toBe(2)
    expect(spaces[0]!.worktreePaths).toHaveLength(1)
  })

  it('T18 no chaining', () => {
    const spaces = buildSpaces([imp('i', '/w/a/.claude/worktrees/b/.claude/worktrees/c')], [], [], { classify: cls(['/w/a', '/w/a/.claude/worktrees/b']) })
    expect(spaces).toEqual([])
  })

  it('T19 the 50 cut and the total span the rollup', () => {
    const at = (i: number): string => new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString()
    const sessions = [
      ...Array.from({ length: 30 }, (_, i) => imp(`r${i}`, '/w/repo', at(i))),
      ...Array.from({ length: 30 }, (_, i) => imp(`w${i}`, '/w/repo/.claude/worktrees/x', at(30 + i)))
    ]
    const [space] = buildSpaces(sessions, [], [], { classify: cls(['/w/repo']) })
    expect(space!.done).toHaveLength(50)
    expect(space!.historyCount).toBe(60)
    expect(space!.done[0]!.id).toBe('w29')
  })

  it('T20 a hidden row of a folder that does not qualify is gone', () => {
    const spaces = buildSpaces(
      [imp('a', '/tmp/x'), imp('b', '/w/repo')],
      [project('/tmp/x', { lastUsedAt: '', hiddenAt: 'x' }), project('/w/repo/.claude/worktrees/y', { lastUsedAt: '', hiddenAt: 'x' })],
      [],
      { classify: cls(['/w/repo']) }
    )
    expect(splitSpaces(spaces).hidden).toEqual([])
    expect(spaces.find((s) => s.path === '/w/repo')!.worktreePaths).toEqual([])
  })

  it('T21 a hidden repo stays hidden, with its rollups', () => {
    const sessions = [imp('a', '/w/repo'), imp('b', '/w/repo/.claude/worktrees/x')]
    const [hidden] = buildSpaces(sessions, [project('/w/repo', { lastUsedAt: '', hiddenAt: 'x' })], [], { classify: cls(['/w/repo']) })
    expect(hidden!.hidden).toBe(true)
    expect(hidden!.historyCount).toBe(2)
    const [shown] = buildSpaces(sessions, [project('/w/repo/.claude/worktrees/x', { lastUsedAt: '', hiddenAt: 'x' })], [], { classify: cls(['/w/repo']) })
    expect(shown!.hidden).toBe(false)
  })

  it('T22 classify runs at most once per path', () => {
    const classify = vi.fn(cls(['/w/repo']))
    buildSpaces([imp('a', '/w/repo/.claude/worktrees/x'), imp('b', '/w/repo/.claude/worktrees/y')], [], [], { classify })
    expect(classify).toHaveBeenCalledTimes(3)
  })

  it('T23 without classify every path stays', () => {
    const spaces = buildSpaces([imp('a', '/private/tmp/x'), imp('b', '/w/repo/.claude/worktrees/y')], [], [])
    expect(paths(spaces)).toEqual(['/private/tmp/x', '/w/repo/.claude/worktrees/y'])
  })
})

describe('buildSpaces: the chat folder (slice 45a, B9)', () => {
  const isChat = (path: string): boolean => path === '/home/chat-cwd'

  it('makes no space for the chat folder: not from its sessions and not from a projects row', () => {
    const spaces = buildSpaces(
      [summary({ id: 'c1', projectPath: '/home/chat-cwd', profileId: '' }), summary({ id: 'a', projectPath: '/w/alpha' })],
      [project('/home/chat-cwd'), project('/w/alpha')],
      [live('p1')],
      { isChat }
    )
    expect(spaces.map((s) => s.path)).toEqual(['/w/alpha'])
    expect(spaces[0]!.active.map((s) => s.id)).toEqual(['a'])
  })

  it('a trailing slash on the folder does not let it through, and without isChat nothing changes', () => {
    const sessions = [summary({ id: 'c1', projectPath: '/home/chat-cwd/', profileId: '' })]
    expect(buildSpaces(sessions, [], [], { isChat }).map((s) => s.path)).toEqual([])
    expect(buildSpaces(sessions, [], []).map((s) => s.path)).toEqual(['/home/chat-cwd'])
  })
})

describe('buildSpaces: removed spaces (slice 90)', () => {
  it('a repo-root space whose project row has removedAt is not listed', () => {
    const spaces = buildSpaces([], [project('/w/repo', { removedAt: '2026-11-20T10:00:00.000Z' }), project('/w/other')], [])
    expect(spaces.map((s) => s.path)).toEqual(['/w/other'])
  })

  it('a removed space with a Done Claunes session (rule 2) is still not listed', () => {
    const spaces = buildSpaces([summary({ id: 'a', projectPath: '/w/repo', status: 'done' })], [project('/w/repo', { removedAt: '2026-11-20T10:00:00.000Z' })], [live('p1')])
    expect(spaces).toEqual([])
  })

  it('a removed parent is not brought back by a rolled-up worktree', () => {
    const spaces = buildSpaces(
      [summary({ id: 'w', projectPath: '/w/repo/.claude/worktrees/x', origin: 'external', status: 'done' })],
      [project('/w/repo', { removedAt: '2026-11-20T10:00:00.000Z' })],
      [],
      { classify: (path) => (path.includes('/.claude/worktrees/') ? { kind: 'worktree', parent: '/w/repo' } : { kind: 'repo' }) }
    )
    expect(spaces.find((s) => s.path === '/w/repo')).toBeUndefined()
  })
})

describe('buildSpaces: nested sessions of a scheduled run (slice 167a, B6.1)', () => {
  it('a session whose parent is a run is in no space: not active, not in history, not counted', () => {
    const spaces = buildSpaces(
      [
        summary({ id: 'run', projectPath: '/w/alpha', scheduleId: 'sch1', status: 'idle' }),
        summary({ id: 'kid', projectPath: '/w/alpha', parentSessionId: 'run', status: 'working' }),
        summary({ id: 'kid-done', projectPath: '/w/alpha', parentSessionId: 'run', status: 'done', endedAt: '2026-11-05T11:00:00.000Z' })
      ],
      [project('/w/alpha')],
      [live('p1')]
    )
    const alpha = spaces.find((s) => s.path === '/w/alpha')!
    expect(alpha.active).toEqual([])
    expect(alpha.done).toEqual([])
    expect(alpha.historyCount).toBe(0)
  })

  it('a child of a project session still is', () => {
    const spaces = buildSpaces(
      [summary({ id: 'main', projectPath: '/w/alpha', status: 'working' }), summary({ id: 'kid', projectPath: '/w/alpha', parentSessionId: 'main', status: 'working' })],
      [],
      [live('p1')]
    )
    expect(spaces.find((s) => s.path === '/w/alpha')!.active.map((s) => s.id).sort()).toEqual(['kid', 'main'])
  })
})

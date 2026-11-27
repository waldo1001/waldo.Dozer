import { describe, expect, it } from 'vitest'
import { buildTree, projectName, statusBadge } from '../src/renderer/src/overview/sessionTree'
import { summary } from './overviewHelpers'
import { makeProfile } from './fakes/sessionsHarness'

const profiles = [makeProfile({ id: 'p1', name: 'Test-D' }), makeProfile({ id: 'p2', name: 'Test-I' })]

describe('buildTree', () => {
  it('groups Profile -> Project -> Session, newest session first, in profile order', () => {
    const tree = buildTree(
      [
        summary({ id: 'a', profileId: 'p1', projectPath: '/w/alpha', startedAt: '2026-11-05T10:00:00.000Z' }),
        summary({ id: 'b', profileId: 'p1', projectPath: '/w/alpha', startedAt: '2026-11-05T11:00:00.000Z' }),
        summary({ id: 'c', profileId: 'p1', projectPath: '/w/beta', startedAt: '2026-11-05T09:00:00.000Z' }),
        summary({ id: 'd', profileId: 'p2', projectPath: '/w/alpha', startedAt: '2026-11-05T09:00:00.000Z' })
      ],
      profiles
    )
    expect(tree.map((p) => p.profile.name)).toEqual(['Test-D', 'Test-I'])
    expect(tree[0]!.projects.map((p) => [p.name, p.sessions.map((s) => s.id)])).toEqual([
      ['alpha', ['b', 'a']],
      ['beta', ['c']]
    ])
    expect(tree[1]!.projects[0]!.sessions.map((s) => s.id)).toEqual(['d'])
  })

  it('hides done sessions and projects that end up empty, and sessions from outside Claunes (decisions 27, 28)', () => {
    const tree = buildTree(
      [
        summary({ id: 'a', status: 'done', projectPath: '/w/alpha' }),
        summary({ id: 'b', status: 'idle', projectPath: '/w/beta' }),
        summary({ id: 'x', origin: 'external', projectPath: '/w/gamma' }),
        summary({ id: 'i', origin: 'import', projectPath: '/w/delta' })
      ],
      profiles
    )
    expect(tree[0]!.projects.map((p) => p.name)).toEqual(['beta'])
  })

  it('keeps profiles without sessions, and shows a session of a vanished profile under a placeholder', () => {
    const tree = buildTree([summary({ id: 'g', profileId: 'gone' })], profiles)
    expect(tree.map((p) => p.profile.id)).toEqual(['p1', 'p2', 'gone'])
    expect(tree[0]!.projects).toEqual([])
    expect(tree[2]!.profile.name).toMatch(/unknown/i)
  })
})

describe('statusBadge and projectName', () => {
  it('maps each status to its badge (behaviour 1)', () => {
    expect(['working', 'waiting', 'idle', 'error', 'interrupted', 'done'].map((s) => statusBadge(s as never))).toEqual(['🟢', '🟠', '⚪', '🔴', '⏸', '✅'])
    expect(statusBadge('idle', false)).toBe('⚪')
    expect(statusBadge('idle')).toBe('⚪')
  })
  it('a running task turns an idle session green, over blue (slice 98, P3 and P5)', () => {
    expect(statusBadge('idle', true, 1)).toBe('🟢')
    expect(statusBadge('idle', true, 0)).toBe('🔵')
    expect(statusBadge('error', false, 3)).toBe('🔴')
    expect(statusBadge('waiting', false, 1)).toBe('🟠')
  })
  it('uses the folder name of a path', () => {
    expect(projectName('/Users/waldo/SourceCode/x/')).toBe('x')
    expect(projectName('/')).toBe('/')
    expect(projectName('C:\\Work\\iFacto\\x\\', true)).toBe('x')
    expect(projectName('C:\\', true)).toBe('C:')
    expect(projectName('/Users/me/a\\b', false)).toBe('a\\b') // the Mac keeps a backslash as part of the name
  })
})

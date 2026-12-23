import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isOperatorHomePath, makeHome } from '../src/main/operators/home'
import { paths } from '../src/main/platform/paths'
import { buildSpaces, type SpaceProject } from '../src/main/spaces/buildSpaces'
import type { FolderClass } from '../src/main/spaces/folderClass'
import type { Operator, SessionSummary } from '../src/shared/contracts'

// Slice 210a (B4): an operator's folder is not a space.

const session = (id: string, projectPath: string): SessionSummary =>
  ({ id, profileId: 'p1', projectPath, title: id, titleSource: 'manual', origin: 'dozer', status: 'idle', waitingKind: null, unread: false, needsMeSince: null, model: null, permissionMode: 'default', startedAt: '2026-12-23T09:00:00.000Z', endedAt: null, turns: 1 }) as SessionSummary
const project = (path: string): SpaceProject => ({ path, lastUsedAt: '2026-12-23T09:00:00.000Z', lastProfileId: 'p1', hiddenAt: null, defaultProfileId: null, removedAt: null })
const profiles = [{ id: 'p1', deletedAt: null }]
const names = (spaces: { path: string }[]): string[] => spaces.map((s) => s.path)

describe('buildSpaces with isOperatorHome', () => {
  const isOperatorHome = (path: string): boolean => path === '/a/op'
  it('skips a session in the operator folder: one space, the other folder', () => {
    const spaces = buildSpaces([session('s1', '/a/op'), session('s2', '/a/proj')], [], profiles, { isOperatorHome })
    expect(names(spaces)).toEqual(['/a/proj'])
  })
  it('skips a projects row of the operator folder', () => {
    expect(buildSpaces([], [project('/a/op')], profiles, { isOperatorHome })).toEqual([])
  })
  it('does not let a worktree of the operator folder bring the parent back', () => {
    const classify = (path: string): FolderClass => (path === '/a/op/.claude/worktrees/w' ? { kind: 'worktree', parent: '/a/op' } : { kind: 'repo' })
    const wt = { ...session('s1', '/a/op/.claude/worktrees/w'), origin: 'external' as const }
    expect(names(buildSpaces([wt], [], profiles, { isOperatorHome, classify }))).toEqual([])
  })
  it('without the option the same input gives two spaces', () => {
    expect(names(buildSpaces([session('s1', '/a/op'), session('s2', '/a/proj')], [], profiles)).sort()).toEqual(['/a/op', '/a/proj'])
  })
  it('without the option a worktree brings its parent back as a space', () => {
    const classify = (path: string): FolderClass => (path === '/a/op/.claude/worktrees/w' ? { kind: 'worktree', parent: '/a/op' } : { kind: 'repo' })
    const wt = { ...session('s1', '/a/op/.claude/worktrees/w'), origin: 'external' as const }
    expect(names(buildSpaces([wt], [], profiles, { classify }))).toEqual(['/a/op'])
  })
})

describe('isOperatorHomePath (B4.3)', () => {
  const op = (over: Partial<Operator>): Pick<Operator, 'homePath' | 'removedAt'> => ({ homePath: '/x', removedAt: null, ...over })
  const dir = '/dozer/operators'
  it('is true for a live operator folder and its worktree', () => {
    expect(isOperatorHomePath([op({ homePath: '/a/op' })], '/a/op/', dir)).toBe(true)
    expect(isOperatorHomePath([op({ homePath: '/a/op' })], '/a/op/.claude/worktrees/w', dir)).toBe(true)
  })
  it('is true for the operators folder of Dozer and anything inside it, also of a removed operator', () => {
    const removed = op({ homePath: '/dozer/operators/o1', removedAt: '2026-12-24T00:00:00.000Z' })
    expect(isOperatorHomePath([removed], '/dozer/operators/o1', dir)).toBe(true)
    expect(isOperatorHomePath([], '/dozer/operators', dir)).toBe(true)
    expect(isOperatorHomePath([], '/dozer/operators/zz/sub', dir)).toBe(true)
  })
  it('is false for an existing folder of a removed operator and for a sibling of the operators folder', () => {
    expect(isOperatorHomePath([op({ homePath: '/a/op', removedAt: '2026-12-24T00:00:00.000Z' })], '/a/op', dir)).toBe(false)
    expect(isOperatorHomePath([], '/dozer/operators-other', dir)).toBe(false)
  })
})

describe('isOperatorHomePath through a linked DOZER_HOME (B4.3)', () => {
  // POSIX symlinks: Windows needs a privilege to make one.
  it.skipIf(process.platform === 'win32')('a removed Dozer operator folder is still no space when DOZER_HOME is reached through a link', () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-operators-spaces-')))
    try {
      mkdirSync(join(root, 'real-home'))
      symlinkSync(join(root, 'real-home'), join(root, 'linked-home'))
      const env = { DOZER_HOME: join(root, 'linked-home') }
      const homePath = makeHome('o1', env) // the real path, as the service stores it
      expect(homePath).toBe(join(root, 'real-home', 'operators', 'o1'))
      const removed = { homePath, removedAt: '2026-12-24T00:00:00.000Z' }
      expect(isOperatorHomePath([removed], homePath, paths.operatorsDir(env))).toBe(true)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { claudeWorktreeParent, classifyFolder, defaultTempRoots, hasGitDirectory, isTempOrCache } from '../src/main/spaces/folderClass'

const roots = ['/private/tmp', '/tmp', '/private/var/folders', '/var/folders']
const mkDeps = (has = true): { hasGitDir: ReturnType<typeof vi.fn<(p: string) => boolean>>; tempRoots: string[] } => ({ hasGitDir: vi.fn<(p: string) => boolean>(() => has), tempRoots: roots })

describe('classifyFolder: lexical rules (decision 112, slice 30)', () => {
  it('T1 a temp clone with a real .git directory is not a repo', () => {
    for (const p of ['/private/tmp/claude-501/directions-rec/clones/run99-v7a1', '/tmp/x', '/private/var/folders/ab/T/x', '/var/folders/ab/T/x']) {
      const deps = mkDeps()
      expect(classifyFolder(p, deps)).toEqual({ kind: 'other' })
      expect(deps.hasGitDir).not.toHaveBeenCalled()
    }
  })

  it('T2 a sibling of a temp root is not temp', () => {
    expect(classifyFolder('/tmpfiles/x', mkDeps())).toEqual({ kind: 'repo' })
    expect(isTempOrCache('/private/tmp', roots)).toBe(true)
  })

  it('T3 a .cache segment excludes', () => {
    const deps = mkDeps()
    expect(classifyFolder('/Users/w/AICodeReview/Replay/.cache/repos/x', deps)).toEqual({ kind: 'other' })
    expect(deps.hasGitDir).not.toHaveBeenCalled()
    expect(classifyFolder('/Users/w/.cachefoo/x', mkDeps())).toEqual({ kind: 'repo' })
    expect(classifyFolder('/Users/w/cache/x', mkDeps())).toEqual({ kind: 'repo' })
  })

  it('T4 a Claude worktree classifies lexically', () => {
    const deps = mkDeps(false)
    expect(classifyFolder('/Users/w/repo/.claude/worktrees/x', deps)).toEqual({ kind: 'worktree', parent: '/Users/w/repo' })
    expect(deps.hasGitDir).not.toHaveBeenCalled()
    expect(classifyFolder('/private/tmp/r/.claude/worktrees/x', mkDeps(false))).toEqual({ kind: 'worktree', parent: '/private/tmp/r' })
  })

  it('T5 claudeWorktreeParent matches exactly one segment after worktrees', () => {
    expect(claudeWorktreeParent('/r/.claude/worktrees/x/App')).toBeNull()
    expect(claudeWorktreeParent('/r/.claude/worktrees')).toBeNull()
    expect(claudeWorktreeParent('/.claude/worktrees/x')).toBeNull()
    expect(claudeWorktreeParent('/a/.claude/worktrees/b/.claude/worktrees/c')).toBe('/a/.claude/worktrees/b')
  })
})

describe('classifyFolder: the real filesystem', () => {
  const base = mkdtempSync(join(tmpdir(), 'claunes-s30-'))
  afterAll(() => rmSync(base, { recursive: true, force: true }))
  const deps = { hasGitDir: hasGitDirectory, tempRoots: ['/nowhere'] }

  it('T6 a .git directory is a repo, a .git file or a plain folder or a gone one is not', () => {
    mkdirSync(join(base, 'repo', '.git'), { recursive: true })
    mkdirSync(join(base, 'wt'), { recursive: true })
    writeFileSync(join(base, 'wt', '.git'), 'gitdir: /x\n')
    mkdirSync(join(base, 'plain'), { recursive: true })
    expect(hasGitDirectory(join(base, 'repo'))).toBe(true)
    expect(classifyFolder(join(base, 'repo'), deps)).toEqual({ kind: 'repo' })
    expect(hasGitDirectory(join(base, 'wt'))).toBe(false)
    expect(classifyFolder(join(base, 'wt'), deps)).toEqual({ kind: 'other' })
    expect(hasGitDirectory(join(base, 'plain'))).toBe(false)
    expect(hasGitDirectory(join(base, 'gone'))).toBe(false)
  })
})

describe('defaultTempRoots', () => {
  it('T7 adds os.tmpdir() without duplicates and ignores a broken TMPDIR', () => {
    expect(defaultTempRoots('/var/folders/ab/T/', '/Users/w')).toEqual(['/private/tmp', '/tmp', '/private/var/folders', '/var/folders', '/var/folders/ab/T'])
    const four = ['/private/tmp', '/tmp', '/private/var/folders', '/var/folders']
    expect(defaultTempRoots('/tmp', '/Users/w')).toEqual(four)
    expect(defaultTempRoots('/', '/Users/w')).toEqual(four)
    expect(defaultTempRoots('', '/Users/w')).toEqual(four)
    expect(defaultTempRoots('/Users/w', '/Users/w')).toEqual(four)
  })
})

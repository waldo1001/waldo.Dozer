import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { rmGitTree } from './fakes/rmGitTree'

vi.mock('electron', () => ({ ipcMain: { handle: () => undefined }, BrowserWindow: { getAllWindows: () => [] } }))
vi.mock('../src/main/spaces/instance', () => ({ spacesService: () => ({ list: () => [] }) }))
import { spaceChanges } from '../src/main/git/changes'
import { runGit } from '../src/main/git/run'
import { gitHandlers } from '../src/main/ipc/git'
import { gitDirOf } from '../src/main/spaces/branch'

const dirs: string[] = []
function temp(): string {
  const d = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-gitchanges-')))
  dirs.push(d)
  return d
}
afterAll(() => {
  for (const d of dirs) rmGitTree(d)
})

const ID = ['-c', 'user.name=T', '-c', 'user.email=t@example.invalid']
function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', [...ID, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}
function repo(): string {
  const d = temp()
  git(d, 'init', '-q', '-b', 'main')
  writeFileSync(join(d, 'a.ts'), 'a\n')
  writeFileSync(join(d, 'b.ts'), 'b\n')
  git(d, 'add', '.')
  git(d, 'commit', '-qm', 'one')
  return d
}
function commit(d: string, file: string, text: string): void {
  writeFileSync(join(d, file), text)
  git(d, 'add', file)
  git(d, 'commit', '-qm', `edit ${file}`)
}
// The tests pass the PATH explicitly: they never start the login shell.
const run: typeof runGit = (cwd, args, opts) => runGit(cwd, args, opts, { path: process.env['PATH'] })
const deps = (log = vi.fn()): { run: typeof runGit; log: typeof log } => ({ run, log })

describe('spaceChanges', () => {
  it('C1 a clean repo without a remote', async () => {
    expect(await spaceChanges(repo(), deps())).toEqual({ changed: 0, ahead: 0, state: null })
  })

  it('C2 modified, staged new, untracked count; ignored does not', async () => {
    const d = repo()
    writeFileSync(join(d, '.gitignore'), 'ignored.log\n')
    git(d, 'add', '.gitignore')
    git(d, 'commit', '-qm', 'ignore')
    writeFileSync(join(d, 'a.ts'), 'changed\n')
    writeFileSync(join(d, 'staged.ts'), 's\n')
    git(d, 'add', 'staged.ts')
    writeFileSync(join(d, 'untracked.ts'), 'u\n')
    writeFileSync(join(d, 'ignored.log'), 'i\n')
    expect((await spaceChanges(d, deps()))?.changed).toBe(3)
  })

  it('C3 a rename counts once', async () => {
    const d = repo()
    git(d, 'mv', 'a.ts', 'c.ts')
    expect((await spaceChanges(d, deps()))?.changed).toBe(1)
  })

  it('C4 ahead counts commits on no remote branch', async () => {
    const origin = repo()
    const clone = join(temp(), 'clone')
    git(origin, 'clone', '-q', origin, clone)
    commit(clone, 'a.ts', 'two\n')
    commit(clone, 'b.ts', 'three\n')
    expect((await spaceChanges(clone, deps()))?.ahead).toBe(2)
    git(clone, 'checkout', '-q', '-b', 'feat')
    commit(clone, 'new.ts', 'four\n')
    expect((await spaceChanges(clone, deps()))?.ahead).toBe(3)
  })

  it('C5 an unborn repo', async () => {
    const d = temp()
    git(d, 'init', '-q', '-b', 'main')
    writeFileSync(join(d, 'x.ts'), 'x\n')
    expect(await spaceChanges(d, deps())).toEqual({ changed: 1, ahead: 0, state: null })
  })

  it('C6 merge and rebase states', async () => {
    const d = repo()
    git(d, 'checkout', '-q', '-b', 'other')
    commit(d, 'a.ts', 'other\n')
    git(d, 'checkout', '-q', 'main')
    commit(d, 'a.ts', 'main\n')
    expect(() => git(d, 'merge', 'other')).toThrow()
    const merging = await spaceChanges(d, deps())
    expect(merging?.state).toBe('merging')
    expect(merging?.changed).toBeGreaterThanOrEqual(1)
    git(d, 'merge', '--abort')
    mkdirSync(join(d, '.git', 'rebase-merge'))
    expect((await spaceChanges(d, deps()))?.state).toBe('rebasing')
  })

  it('C7 a configured fsmonitor does not run', async () => {
    const d = repo()
    const marker = join(temp(), 'marker')
    const hook = join(temp(), 'fsmonitor.sh')
    writeFileSync(hook, `#!/bin/sh\ntouch '${marker}'\n`)
    chmodSync(hook, 0o755)
    git(d, 'config', 'core.fsmonitor', hook)
    expect(await spaceChanges(d, deps())).not.toBeNull()
    expect(existsSync(marker)).toBe(false)
  })

  it('C8 a folder that is not a repo gives null and one warn line per reason', async () => {
    const d = temp()
    const log = vi.fn()
    expect(await spaceChanges(d, deps(log))).toBeNull()
    expect(await spaceChanges(d, deps(log))).toBeNull()
    const warns = log.mock.calls.filter((call) => call[0] === 'warn' && call[2] === 'git failed')
    expect(warns).toHaveLength(1)
    expect(JSON.stringify(log.mock.calls)).not.toContain(d)
  })
})

describe('gitDirOf', () => {
  it('C9 directory, pointer file, symlink, none', () => {
    const dir = temp()
    mkdirSync(join(dir, '.git'))
    expect(gitDirOf(dir)).toBe(join(dir, '.git'))

    const pointer = temp()
    writeFileSync(join(pointer, '.git'), 'gitdir: ../real/.git/worktrees/w\n')
    expect(gitDirOf(pointer)).toBe(join(pointer, '..', 'real', '.git', 'worktrees', 'w'))

    const abs = temp()
    writeFileSync(join(abs, '.git'), 'gitdir: /somewhere/else/.git\n')
    expect(gitDirOf(abs)).toBe('/somewhere/else/.git')

    const link = temp()
    const target = temp()
    symlinkSync(target, join(link, '.git'))
    expect(gitDirOf(link)).toBeNull()

    expect(gitDirOf(temp())).toBeNull()
  })
})

describe('ipc/git.ts guard', () => {
  it('C10 a path that is not a listed space throws and runs nothing', async () => {
    const changes = vi.fn(async () => ({ changed: 1, ahead: 0, state: null }))
    const handlers = gitHandlers({ spaces: () => [{ path: '/a' }], changes })
    await expect(handlers.changes('/not/a/space')).rejects.toThrow('Not a space: the path is not in the Spaces list')
    await expect(handlers.changes(42 as unknown as string)).rejects.toThrow('Not a space: the path is not in the Spaces list')
    expect(changes).not.toHaveBeenCalled()
    await expect(handlers.changes('/a')).resolves.toEqual({ changed: 1, ahead: 0, state: null })
    expect(changes).toHaveBeenCalledWith('/a')
  })
})

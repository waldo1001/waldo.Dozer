import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { rmGitTree } from './fakes/rmGitTree'
import { spaceGitCheck } from '../src/main/spaces/gitCheck'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'claunes-gitcheck-'))
})
afterEach(() => rmGitTree(dir))

const git = (cwd: string, ...args: string[]): void => {
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, stdio: 'ignore' })
}

describe('spaceGitCheck', () => {
  it('a folder without .git is none, and no git process is needed', async () => {
    mkdirSync(join(dir, 'plain'))
    expect(await spaceGitCheck(join(dir, 'plain'), { git: join(dir, 'does-not-exist') })).toEqual({ kind: 'none' })
  })

  it('one untracked file and one commit not on any remote give changes 1, unpushed 1', async () => {
    const repo = join(dir, 'repo')
    mkdirSync(repo)
    git(repo, 'init', '-q')
    writeFileSync(join(repo, 'a.txt'), 'a')
    git(repo, 'add', 'a.txt')
    git(repo, 'commit', '-q', '-m', 'first')
    writeFileSync(join(repo, 'b.txt'), 'b')
    expect(await spaceGitCheck(repo)).toEqual({ kind: 'ok', changes: 1, unpushed: 1 })
  })

  it('a clean repo whose commits are all on a remote branch gives 0 and 0', async () => {
    const origin = join(dir, 'origin.git')
    mkdirSync(origin)
    git(origin, 'init', '-q', '--bare')
    const repo = join(dir, 'repo')
    mkdirSync(repo)
    git(repo, 'init', '-q')
    writeFileSync(join(repo, 'a.txt'), 'a')
    git(repo, 'add', 'a.txt')
    git(repo, 'commit', '-q', '-m', 'first')
    git(repo, 'remote', 'add', 'origin', origin)
    git(repo, 'push', '-q', 'origin', 'HEAD')
    git(repo, 'fetch', '-q', 'origin')
    expect(await spaceGitCheck(repo)).toEqual({ kind: 'ok', changes: 0, unpushed: 0 })
  })

  it('a git that exits 1 gives failed', async () => {
    const repo = join(dir, 'repo')
    mkdirSync(join(repo, '.git'), { recursive: true })
    const fake = join(dir, 'fake-git')
    writeFileSync(fake, '#!/bin/sh\nexit 1\n')
    chmodSync(fake, 0o755)
    expect(await spaceGitCheck(repo, { git: fake })).toEqual({ kind: 'failed' })
  })

  it('an output that is not an integer gives failed', async () => {
    const repo = join(dir, 'repo')
    mkdirSync(join(repo, '.git'), { recursive: true })
    const fake = join(dir, 'fake-git')
    writeFileSync(fake, '#!/bin/sh\necho banana\n')
    chmodSync(fake, 0o755)
    expect(await spaceGitCheck(repo, { git: fake })).toEqual({ kind: 'failed' })
  })

  it('a missing git gives failed', async () => {
    const repo = join(dir, 'repo')
    mkdirSync(join(repo, '.git'), { recursive: true })
    expect(await spaceGitCheck(repo, { git: join(dir, 'nope') })).toEqual({ kind: 'failed' })
  })
})

import { spawnSync } from 'node:child_process'
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { rmGitTree } from './fakes/rmGitTree'

// Every command here runs against a scratch bare origin and scratch clones (--repo), never the real origin.
// Slice 181: claims and releases are lines of claims.md on origin/slice-claims; origin/main is never written.
const SCRIPT = resolve(__dirname, '../scripts/slice-queue.mjs')
const FIXTURE = resolve(__dirname, 'fixtures/slices/basic')

let root = ''
let origin = ''
const clones: Record<string, string> = {}

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`)
  return r.stdout
}

function run(...args: string[]): { code: number | null; out: string; err: string } {
  // ELECTRON_RUN_AS_NODE: the test runner is Electron's Node; the script needs plain Node semantics only.
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } })
  return { code: r.status, out: r.stdout, err: r.stderr }
}

function clone(name: string): string {
  const dir = join(root, name)
  git(root, 'clone', '-q', origin, dir)
  git(dir, 'config', 'user.name', name)
  git(dir, 'config', 'user.email', `${name}@example.test`)
  clones[name] = dir
  return dir
}

const claimsOnOrigin = () => {
  git(clones.A!, 'fetch', '-q', 'origin')
  return git(clones.A!, 'show', 'origin/slice-claims:claims.md')
}
// The state cell of a part's line in claims.md ('' when the part has no line).
const cellOf = (id: string): string => {
  const line = claimsOnOrigin().split('\n').find((l) => l.startsWith(`| ${id} |`)) ?? ''
  return (line.split('|')[2] ?? '').trim()
}
const mainSha = () => {
  git(clones.A!, 'fetch', '-q', 'origin')
  return git(clones.A!, 'rev-parse', 'origin/main').trim()
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'claunes-cq-cli-'))
  origin = join(root, 'origin.git')
  git(root, 'init', '-q', '--bare', '-b', 'main', origin)
  const seed = join(root, 'seed')
  mkdirSync(seed)
  git(seed, 'init', '-q', '-b', 'main')
  git(seed, 'config', 'user.name', 'seed')
  git(seed, 'config', 'user.email', 'seed@example.test')
  cpSync(FIXTURE, join(seed, 'docs/slices'), { recursive: true })
  // A single-part slice whose spec lists part 34a but whose STATUS row is the slice row 34 (rowOfPart fallback)
  writeFileSync(join(seed, 'docs/slices/34-delta.md'), '---\nslice: 34\ntitle: Delta\nparts: 34a\nowns.34a: src/delta/**\n---\n\n# Slice 34: Delta\n')
  const statusFile = join(seed, 'docs/slices/STATUS.md')
  writeFileSync(statusFile, `${readFileSync(statusFile, 'utf8').trimEnd()}\n| 34 Delta | todo | single part, named 34a |\n`)
  git(seed, 'add', '.')
  git(seed, 'commit', '-q', '-m', 'initial')
  git(seed, 'remote', 'add', 'origin', origin)
  git(seed, 'push', '-q', 'origin', 'main')
  clone('A')
  clone('B')
  clone('C')
  expect(run('claims-init', '--repo', clones.A!).code).toBe(0)
})
afterAll(() => rmGitTree(root))

const CLAIM_A = 'in progress (since 2026-12-01, a@A, branch feat/a)'

describe('slice-queue claim and release against a scratch origin', () => {
  it('T14: claim without --branch is a usage error', () => {
    const r = run('claim', '30a', '--repo', clones.A!)
    expect(r.code).toBe(64)
  })

  it('T8: claim pushes one claims.md-only commit to origin/slice-claims and none to origin/main', () => {
    const main = mainSha()
    const r = run('claim', '30a', '--branch', 'feat/a', '--who', 'a@A', '--today', '2026-12-01', '--repo', clones.A!)
    expect(r.err).toBe('')
    expect(r.code).toBe(0)
    expect(r.out).toBe(`claimed 30a: ${CLAIM_A}\n`)
    expect(cellOf('30a')).toBe(CLAIM_A)
    expect(git(clones.A!, 'log', '-1', '--format=%s', 'origin/slice-claims').trim()).toBe('Claim 30a: a@A')
    expect(git(clones.A!, 'show', '--name-only', '--format=', 'origin/slice-claims').trim()).toBe('claims.md')
    expect(mainSha()).toBe(main)
  })

  it('T9: a second clone finds the part taken', () => {
    const r = run('claim', '30a', '--branch', 'feat/b', '--who', 'b@B', '--today', '2026-12-02', '--repo', clones.B!)
    expect(r.code).toBe(3)
    expect(r.out.startsWith('taken 30a: in progress (since 2026-12-01')).toBe(true)
  })

  it('T10: after 2 days the claim is stale and the second clone takes it over', () => {
    const r = run('claim', '30a', '--branch', 'feat/b', '--who', 'b@B', '--today', '2026-12-03', '--repo', clones.B!)
    expect(r.code).toBe(0)
    expect(cellOf('30a')).toBe('in progress (since 2026-12-03, b@B, branch feat/b)')
  })

  it('T11: the decision reads the fetched origin/main, not a local main that is behind', () => {
    const c = clones.C!
    git(c, 'pull', '-q', '--ff-only', 'origin', 'main')
    const file = join(c, 'docs/slices/STATUS.md')
    writeFileSync(file, readFileSync(file, 'utf8').replace('| 32 Gamma | todo |', '| 32 Gamma | done (x) |'))
    git(c, 'add', '.')
    git(c, 'commit', '-q', '-m', 'land 32')
    git(c, 'push', '-q', 'origin', 'HEAD:main')
    const r = run('claim', '32', '--branch', 'feat/a', '--who', 'a@A', '--today', '2026-12-01', '--repo', clones.A!)
    expect(r.err).toBe('')
    expect(r.code).toBe(3)
    expect(r.out).toBe('taken 32: done (x)\n')
  })

  it('T12: release is for the owner, --blocked parks the row, another who gets exit 3', () => {
    const notOwner = run('release', '30a', '--who', 'a@A', '--repo', clones.A!)
    expect(notOwner.code).toBe(3)
    expect(notOwner.out).toBe('claimed by b@B\n')
    const r = run('release', '30a', '--who', 'b@B', '--blocked', 'needs waldo', '--repo', clones.B!)
    expect(r.err).toBe('')
    expect(r.code).toBe(0)
    expect(r.out).toBe('released 30a: blocked (needs waldo)\n')
    expect(cellOf('30a')).toBe('blocked (needs waldo)')
    expect(git(clones.B!, 'log', '-1', '--format=%s', 'origin/slice-claims').trim()).toBe('Release 30a: blocked (needs waldo)')
    const again = run('release', '30a', '--who', 'b@B', '--repo', clones.B!)
    expect(again.code).toBe(3)
    expect(again.out).toBe('not claimed 30a: blocked (needs waldo)\n')
  })

  it('release --force overrides the owner check', () => {
    expect(run('claim', '30b', '--branch', 'feat/x', '--who', 'x@X', '--repo', clones.A!, '--today', '2026-12-01').code).toBe(0)
    const r = run('release', '30b', '--who', 'a@A', '--force', '--repo', clones.A!)
    expect(r.code).toBe(0)
    expect(r.out).toBe('released 30b: todo\n')
  })

  it('an unknown id exits 1 with unknown part', () => {
    const r = run('claim', '77', '--branch', 'feat/a', '--who', 'a@A', '--repo', clones.A!)
    expect(r.code).toBe(1)
    expect(r.err).toContain('unknown part 77')
  })

  it('a same-day re-claim by the same who and branch exits 0 without a second commit', () => {
    const args = ['claim', '31', '--branch', 'feat/r', '--who', 'r@R', '--today', '2026-12-01', '--repo', clones.A!]
    const line = 'in progress (since 2026-12-01, r@R, branch feat/r)'
    for (let i = 0; i < 2; i++) {
      const r = run(...args)
      expect(r.err).toBe('')
      expect(r.code).toBe(0)
      expect(r.out).toBe(`claimed 31: ${line}\n`)
    }
    git(clones.A!, 'fetch', '-q', 'origin')
    const log = git(clones.A!, 'log', '--format=%s', 'origin/slice-claims').split('\n')
    expect(log.filter((l) => l === 'Claim 31: r@R')).toHaveLength(1)
  })

  it('a part id resolves to the slice row of a single-part slice, from the specs on origin/main', () => {
    const r = run('claim', '34a', '--branch', 'feat/d', '--who', 'd@D', '--today', '2026-12-01', '--repo', clones.A!)
    expect(r.err).toBe('')
    expect(r.code).toBe(0)
    expect(r.out).toBe('claimed 34a: in progress (since 2026-12-01, d@D, branch feat/d)\n')
    expect(cellOf('34')).toBe('in progress (since 2026-12-01, d@D, branch feat/d)')
    const rel = run('release', '34a', '--who', 'd@D', '--repo', clones.A!)
    expect(rel.out).toBe('released 34a: todo\n')
    expect(cellOf('34')).toBe('')
  })

  it('refuses a who or branch that would break the claim line, before any fetch', () => {
    const bad = join(root, 'not-a-repo')
    for (const who of ['a,b@A', 'a)b@A', 'a|b@A', 'a\nb@A']) {
      const r = run('claim', '30b', '--branch', 'feat/a', '--who', who, '--repo', bad)
      expect(r.code).toBe(64)
      expect(r.err).toContain(`invalid --who: ${who}`)
    }
    for (const b of ['feat/a b', 'feat)a', 'feat|a']) {
      const r = run('claim', '30b', '--branch', b, '--who', 'a@A', '--repo', bad)
      expect(r.code).toBe(64)
      expect(r.err).toContain(`invalid --branch: ${b}`)
    }
    expect(run('release', '30b', '--who', 'a,b@A', '--repo', bad).code).toBe(64)
  })

  it('refuses a who taken from git user.name when it would break the claim line', () => {
    const d = clone('D')
    git(d, 'config', 'user.name', 'Doe, John')
    const r = run('claim', '30b', '--branch', 'feat/a', '--repo', d)
    expect(r.code).toBe(64)
    expect(r.err).toContain('invalid --who: Doe, John@')
  })

  it('refuses a pipe or newline in --blocked', () => {
    for (const why of ['a|b', 'a\nb']) {
      const r = run('release', '30b', '--who', 'a@A', '--blocked', why, '--repo', clones.A!)
      expect(r.code).toBe(64)
      expect(r.err).toContain(`invalid --blocked: ${why}`)
    }
  })

  // A pre-receive hook is a POSIX shell script: skipped on Windows.
  it.skipIf(process.platform === 'win32')('a push that keeps failing exits 1 with the last git error and makes no worktree', () => {
    const origin2 = join(root, 'origin2.git')
    git(root, 'clone', '-q', '--bare', origin, origin2) // carries slice-claims
    const hook = join(origin2, 'hooks/pre-receive')
    writeFileSync(hook, '#!/bin/sh\necho nope-from-hook >&2\nexit 1\n')
    chmodSync(hook, 0o755)
    const e = join(root, 'E')
    git(root, 'clone', '-q', origin2, e)
    const r = run('claim', '30b', '--branch', 'feat/e', '--who', 'e@E', '--repo', e)
    expect(r.code).toBe(1)
    expect(r.err).toContain('push rejected 3 times')
    expect(r.err).toContain('nope-from-hook')
    expect(git(e, 'worktree', 'list')).not.toContain('claunes-claim-')
  })

  it('T13: no claunes-claim- worktree remains in any clone', () => {
    for (const dir of Object.values(clones)) expect(git(dir, 'worktree', 'list')).not.toContain('claunes-claim-')
  })

  it('next --today lists stale claims with a text line', () => {
    const d = mkdtempSync(join(tmpdir(), 'claunes-cq-next-'))
    cpSync(FIXTURE, d, { recursive: true })
    const file = join(d, 'STATUS.md')
    const text = readFileSync(file, 'utf8').replace('| 30a Alpha one | todo |', `| 30a Alpha one | ${CLAIM_A} |`)
    writeFileSync(file, text)
    const r = run('next', '--dir', d, '--today', '2026-12-03', '--json')
    rmGitTree(d)
    expect(JSON.parse(r.out).stale).toEqual([{ id: '30a', who: 'a@A', since: '2026-12-01' }])
  })
})

import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// Every command here runs against a scratch bare origin and scratch clones (--repo), never the real origin.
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

const statusOnOrigin = () => {
  git(clones.A!, 'fetch', '-q', 'origin')
  return git(clones.A!, 'show', 'origin/main:docs/slices/STATUS.md')
}
const cellOf = (id: string): string => {
  const line = statusOnOrigin().split('\n').find((l) => l.startsWith(`| ${id} `)) ?? ''
  return (line.split('|')[2] ?? '').trim()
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
  git(seed, 'add', '.')
  git(seed, 'commit', '-q', '-m', 'initial')
  git(seed, 'remote', 'add', 'origin', origin)
  git(seed, 'push', '-q', 'origin', 'main')
  clone('A')
  clone('B')
  clone('C')
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

const CLAIM_A = 'in progress (since 2026-12-01, a@A, branch feat/a)'

describe('slice-queue claim and release against a scratch origin', () => {
  it('T14: claim without --branch is a usage error', () => {
    const r = run('claim', '30a', '--repo', clones.A!)
    expect(r.code).toBe(64)
  })

  it('T8: claim pushes one STATUS-only commit to origin/main', () => {
    const r = run('claim', '30a', '--branch', 'feat/a', '--who', 'a@A', '--today', '2026-12-01', '--repo', clones.A!)
    expect(r.err).toBe('')
    expect(r.code).toBe(0)
    expect(r.out).toBe(`claimed 30a: ${CLAIM_A}\n`)
    expect(cellOf('30a Alpha one')).toBe(CLAIM_A)
    expect(git(clones.A!, 'log', '-1', '--format=%s', 'origin/main').trim()).toBe('Claim 30a: a@A')
    expect(git(clones.A!, 'show', '--name-only', '--format=', 'origin/main').trim()).toBe('docs/slices/STATUS.md')
  })

  it('T9: a second clone finds the part taken', () => {
    const r = run('claim', '30a', '--branch', 'feat/b', '--who', 'b@B', '--today', '2026-12-02', '--repo', clones.B!)
    expect(r.code).toBe(3)
    expect(r.out.startsWith('taken 30a: in progress (since 2026-12-01')).toBe(true)
  })

  it('T10: after 2 days the claim is stale and the second clone takes it over', () => {
    const r = run('claim', '30a', '--branch', 'feat/b', '--who', 'b@B', '--today', '2026-12-03', '--repo', clones.B!)
    expect(r.code).toBe(0)
    expect(cellOf('30a Alpha one')).toBe('in progress (since 2026-12-03, b@B, branch feat/b)')
  })

  it('T11: the claim bases on the fetched origin/main, not on a local main that is behind', () => {
    const c = clones.C!
    git(c, 'pull', '-q', '--ff-only', 'origin', 'main')
    writeFileSync(join(c, 'unrelated.txt'), 'x\n')
    git(c, 'add', '.')
    git(c, 'commit', '-q', '-m', 'unrelated')
    git(c, 'push', '-q', 'origin', 'HEAD:main')
    const r = run('claim', '32', '--branch', 'feat/a', '--who', 'a@A', '--today', '2026-12-01', '--repo', clones.A!)
    expect(r.err).toBe('')
    expect(r.code).toBe(0)
    const log = git(clones.A!, 'log', '--format=%s', 'origin/main')
    expect(log).toContain('unrelated')
    expect(log).toContain('Claim 32: a@A')
    expect(git(clones.A!, 'show', 'origin/main:unrelated.txt')).toBe('x\n')
  })

  it('T12: release is for the owner, --blocked parks the row, another who gets exit 3', () => {
    const notOwner = run('release', '30a', '--who', 'a@A', '--repo', clones.A!)
    expect(notOwner.code).toBe(3)
    expect(notOwner.out).toBe('claimed by b@B\n')
    const r = run('release', '30a', '--who', 'b@B', '--blocked', 'needs waldo', '--repo', clones.B!)
    expect(r.err).toBe('')
    expect(r.code).toBe(0)
    expect(r.out).toBe('released 30a: blocked (needs waldo)\n')
    expect(cellOf('30a Alpha one')).toBe('blocked (needs waldo)')
    expect(git(clones.B!, 'log', '-1', '--format=%s', 'origin/main').trim()).toBe('Release 30a: blocked (needs waldo)')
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

  it('T13: no claunes-claim- worktree remains in any clone', () => {
    for (const dir of Object.values(clones)) expect(git(dir, 'worktree', 'list')).not.toContain('claunes-claim-')
  })

  it('next --today lists stale claims with a text line', () => {
    const d = mkdtempSync(join(tmpdir(), 'claunes-cq-next-'))
    cpSync(FIXTURE, d, { recursive: true })
    const file = join(d, 'STATUS.md')
    const text = spawnSync('cat', [file], { encoding: 'utf8' }).stdout.replace('| 30a Alpha one | todo |', `| 30a Alpha one | ${CLAIM_A} |`)
    writeFileSync(file, text)
    const r = run('next', '--dir', d, '--today', '2026-12-03', '--json')
    rmSync(d, { recursive: true, force: true })
    expect(JSON.parse(r.out).stale).toEqual([{ id: '30a', who: 'a@A', since: '2026-12-01' }])
  })
})

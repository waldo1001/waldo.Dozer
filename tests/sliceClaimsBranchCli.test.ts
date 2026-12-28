import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { renderClaims } from '../scripts/lib/sliceQueue.mjs'
import { rmGitTree } from './fakes/rmGitTree'
import { tagLikeBranch } from './fakes/tagLikeBranch'

// Slice 181a. Every command here runs against a scratch bare origin and scratch clones (--repo), never the real origin.
// `next` and `validate` read origin/slice-claims of the repo the script sits in, so the seed carries a copy of the script.
const SCRIPT = resolve(__dirname, '../scripts/slice-queue.mjs')
const LIB = resolve(__dirname, '../scripts/lib/sliceQueue.mjs')
const FIXTURE = resolve(__dirname, 'fixtures/slices/basic')
const NODE_ENV = { ...process.env, ELECTRON_RUN_AS_NODE: '1' }

const roots: string[] = []
afterAll(() => {
  for (const r of roots.splice(0)) rmGitTree(r)
})

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`)
  return r.stdout
}

type Out = { code: number | null; out: string; err: string }
function runScript(script: string, ...args: string[]): Out {
  const r = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env: NODE_ENV })
  return { code: r.status, out: r.stdout, err: r.stderr }
}
const run = (...args: string[]): Out => runScript(SCRIPT, ...args)

function runAsync(...args: string[]): Promise<Out> {
  return new Promise((done) => {
    const p = spawn(process.execPath, [SCRIPT, ...args], { env: NODE_ENV })
    let out = ''
    let err = ''
    p.stdout.on('data', (b) => (out += String(b)))
    p.stderr.on('data', (b) => (err += String(b)))
    p.on('close', (code) => done({ code, out, err }))
  })
}

interface World {
  root: string
  origin: string
  clone: (name: string) => string
}

/** A bare origin whose main holds the basic fixture, a part 35a, three blocked rows (33 of the fixture, 151b, 158b), and a copy of the script. */
function world(): World {
  const root = mkdtempSync(join(tmpdir(), 'dozer-claims-cli-'))
  roots.push(root)
  const origin = join(root, 'origin.git')
  git(root, 'init', '-q', '--bare', '-b', 'main', origin)
  const seed = join(root, 'seed')
  mkdirSync(seed)
  git(seed, 'init', '-q', '-b', 'main')
  git(seed, 'config', 'user.name', 'seed')
  git(seed, 'config', 'user.email', 'seed@example.test')
  cpSync(FIXTURE, join(seed, 'docs/slices'), { recursive: true })
  writeFileSync(join(seed, 'docs/slices/35-eps.md'), '---\nslice: 35\ntitle: Eps\nparts: 35a\nowns.35a: src/eps/**\n---\n\n# Slice 35: Eps\n')
  const statusFile = join(seed, 'docs/slices/STATUS.md')
  writeFileSync(
    statusFile,
    `${readFileSync(statusFile, 'utf8').trimEnd()}\n| 35a Eps | todo | claim me |\n| 151b Held | blocked (M1: needs, a login) | old |\n| 158b Held | blocked (y) | old |\n`
  )
  mkdirSync(join(seed, 'scripts/lib'), { recursive: true })
  cpSync(SCRIPT, join(seed, 'scripts/slice-queue.mjs'))
  cpSync(LIB, join(seed, 'scripts/lib/sliceQueue.mjs'))
  git(seed, 'add', '.')
  git(seed, 'commit', '-q', '-m', 'initial')
  git(seed, 'remote', 'add', 'origin', origin)
  git(seed, 'push', '-q', 'origin', 'main')
  return {
    root,
    origin,
    clone: (name) => {
      const dir = join(root, name)
      git(root, 'clone', '-q', origin, dir)
      git(dir, 'config', 'user.name', name)
      git(dir, 'config', 'user.email', `${name}@example.test`)
      return dir
    }
  }
}

const claimsOn = (clone: string): string => {
  git(clone, 'fetch', '-q', 'origin')
  return git(clone, 'show', 'origin/slice-claims:claims.md')
}
const mainSha = (clone: string): string => {
  git(clone, 'fetch', '-q', 'origin')
  return git(clone, 'rev-parse', 'origin/main').trim()
}

const LINE = 'in progress (since 2026-12-16, a@h, branch feat/loop-35a)'
const claimArgs = (clone: string, who = 'a@h') => ['claim', '35a', '--branch', 'feat/loop-35a', '--who', who, '--today', '2026-12-16', '--repo', clone]

describe('claims-init and the guard before it', () => {
  let w: World
  let a: string
  beforeAll(() => {
    w = world()
    a = w.clone('A')
  })

  it('claim, release and unblock refuse while origin/slice-claims is missing', () => {
    for (const args of [claimArgs(a), ['release', '35a', '--who', 'a@h', '--repo', a], ['unblock', '35a', '--who', 'a@h', '--repo', a]]) {
      const r = run(...args)
      expect(r.code).toBe(1)
      expect(r.err).toContain('claims: origin/slice-claims not found; run node scripts/slice-queue.mjs claims-init')
    }
  })

  it('next without --dir and without the branch exits 1 with the rule 5 message', () => {
    const r = runScript(join(a, 'scripts/slice-queue.mjs'), 'next', '--json')
    expect(r.code).toBe(1)
    expect(r.err).toContain('claims: origin/slice-claims not found; run git fetch origin, or pass --claims <file>')
  })

  it('claims-init builds the branch from the blocked rows, with no parent, and leaves main alone', () => {
    const before = mainSha(a)
    const r = run('claims-init', '--repo', a)
    expect(r.err).toBe('')
    expect(r.code).toBe(0)
    expect(r.out).toBe('claims-init: 3 lines (33, 151b, 158b)\n')
    expect(claimsOn(a)).toBe(
      renderClaims([
        { id: '33', raw: 'blocked (not approved yet)' },
        { id: '151b', raw: 'blocked (M1: needs, a login)' },
        { id: '158b', raw: 'blocked (y)' }
      ])
    )
    expect(mainSha(a)).toBe(before)
    expect(git(a, 'rev-list', '--parents', '-n', '1', 'origin/slice-claims').trim().split(' ')).toHaveLength(1)
    expect(git(a, 'show', '--name-only', '--format=', 'origin/slice-claims').trim()).toBe('claims.md')
  })

  it('a second claims-init exits 1', () => {
    const r = run('claims-init', '--repo', a)
    expect(r.code).toBe(1)
    expect(r.err).toContain('claims: origin/slice-claims exists')
  })
})

describe('claim, release, unblock on the claims branch', () => {
  let w: World
  let a: string
  let b: string
  beforeAll(() => {
    w = world()
    a = w.clone('A')
    b = w.clone('B')
    expect(run('claims-init', '--repo', a).code).toBe(0)
  })

  it('claim writes the line to origin/slice-claims and leaves origin/main alone; a second who is told taken', () => {
    const before = mainSha(a)
    const r = run(...claimArgs(a))
    expect(r.err).toBe('')
    expect(r.code).toBe(0)
    expect(r.out).toBe(`claimed 35a: ${LINE}\n`)
    expect(claimsOn(a)).toContain(`| 35a | ${LINE} |`)
    expect(git(a, 'log', '-1', '--format=%s', 'origin/slice-claims').trim()).toBe('Claim 35a: a@h')
    expect(mainSha(a)).toBe(before)
    const second = run(...claimArgs(b, 'b@h'))
    expect(second.code).toBe(3)
    expect(second.out).toBe(`taken 35a: ${LINE}\n`)
  })

  it('unblock on an in-progress claim exits 3 not blocked', () => {
    const r = run('unblock', '35a', '--who', 'b@h', '--repo', b)
    expect(r.code).toBe(3)
    expect(r.out).toBe(`not blocked 35a: ${LINE}\n`)
  })

  it('release --blocked parks the part, another claim is refused, unblock by anyone frees it, then a claim works', () => {
    const rel = run('release', '35a', '--who', 'a@h', '--blocked', 'needs M1', '--repo', a)
    expect(rel.err).toBe('')
    expect(rel.code).toBe(0)
    expect(rel.out).toBe('released 35a: blocked (needs M1)\n')
    expect(claimsOn(a)).toContain('| 35a | blocked (needs M1) |')
    const refused = run(...claimArgs(b, 'b@h'))
    expect(refused.code).toBe(3)
    expect(refused.out).toBe('taken 35a: blocked (needs M1)\n')
    const un = run('unblock', '35a', '--who', 'b@h', '--repo', b)
    expect(un.err).toBe('')
    expect(un.code).toBe(0)
    expect(un.out).toBe('unblocked 35a\n')
    expect(git(b, 'log', '-1', '--format=%s', 'origin/slice-claims').trim()).toBe('Unblock 35a: b@h')
    expect(claimsOn(b)).not.toContain('35a')
    expect(run(...claimArgs(b, 'b@h')).code).toBe(0)
  })

  it('release without --blocked removes the line; another owner needs --force; unknown part exits 1', () => {
    const notOwner = run('release', '35a', '--who', 'a@h', '--repo', a)
    expect(notOwner.code).toBe(3)
    expect(notOwner.out).toBe('claimed by b@h\n')
    const rel = run('release', '35a', '--who', 'b@h', '--repo', b)
    expect(rel.code).toBe(0)
    expect(rel.out).toBe('released 35a: todo\n')
    expect(claimsOn(b)).not.toContain('35a')
    const none = run('release', '35a', '--who', 'b@h', '--repo', b)
    expect(none.code).toBe(3)
    expect(none.out).toBe('not claimed 35a: todo\n')
    const unknown = run('claim', '77', '--branch', 'feat/x', '--who', 'a@h', '--repo', a)
    expect(unknown.code).toBe(1)
    expect(unknown.err).toContain('unknown part 77')
  })

  it('a same-day re-claim by the same who and branch exits 0 without a second commit', () => {
    const count = () => {
      git(a, 'fetch', '-q', 'origin')
      return git(a, 'log', '--format=%s', 'origin/slice-claims').split('\n').filter((l) => l === 'Claim 35a: a@h').length
    }
    const before = count()
    for (let i = 0; i < 2; i++) expect(run(...claimArgs(a)).code).toBe(0)
    expect(count()).toBe(before + 1)
    expect(run('release', '35a', '--who', 'a@h', '--repo', a).code).toBe(0)
  })

  it('race: two clones claim the same part at once, one wins and one is told taken', async () => {
    const results = await Promise.all([run2(a, 'a@h'), run2(b, 'b@h')])
    expect(results.map((r) => r.code).sort()).toEqual([0, 3])
    const lines = claimsOn(a).split('\n').filter((l) => l.startsWith('| 35a '))
    expect(lines).toHaveLength(1)
  }, 30_000)

  function run2(clone: string, who: string): Promise<Out> {
    return runAsync('claim', '35a', '--branch', `feat/${who}`, '--who', who, '--today', '2026-12-16', '--repo', clone)
  }

  // A pre-receive hook is a POSIX shell script: skipped on Windows.
  it.skipIf(process.platform === 'win32')('a push that never succeeds exits 1 after 3 tries with the git error, and makes no worktree', () => {
    const w2 = world()
    const e = w2.clone('E')
    expect(run('claims-init', '--repo', e).code).toBe(0)
    const hook = join(w2.origin, 'hooks/pre-receive')
    writeFileSync(hook, '#!/bin/sh\necho nope-from-hook >&2\nexit 1\n')
    chmodSync(hook, 0o755)
    const r = run('claim', '30b', '--branch', 'feat/e', '--who', 'e@E', '--repo', e)
    expect(r.code).toBe(1)
    expect(r.err).toContain('push rejected 3 times')
    expect(r.err).toContain('nope-from-hook')
    expect(git(e, 'worktree', 'list')).not.toContain('dozer-claim-')
  })
})

describe('a hand-made claims.md with a duplicate part', () => {
  it('claim exits 1 with duplicate part <id> on stderr and pushes nothing', () => {
    const w = world()
    const a = w.clone('A')
    expect(run('claims-init', '--repo', a).code).toBe(0)
    git(a, 'checkout', '-q', '-b', 'edit', 'origin/slice-claims')
    const file = join(a, 'claims.md')
    writeFileSync(file, `${readFileSync(file, 'utf8')}| 35a | blocked (x) |\n| 35a | blocked (y) |\n`)
    git(a, 'add', 'claims.md')
    git(a, 'commit', '-q', '-m', 'hand-made duplicate')
    git(a, 'push', '-q', 'origin', 'HEAD:refs/heads/slice-claims')
    const before = git(a, 'rev-parse', 'origin/slice-claims').trim()
    const r = run('claim', '30a', '--branch', 'feat/loop-30a', '--who', 'a@h', '--repo', a)
    expect(r.code).toBe(1)
    expect(r.err).toBe('duplicate part 35a\n')
    git(a, 'fetch', '-q', 'origin')
    expect(git(a, 'rev-parse', 'origin/slice-claims').trim()).toBe(before)
  })
})

describe('next and validate read the claims', () => {
  let w: World
  let a: string
  beforeAll(() => {
    w = world()
    a = w.clone('A')
    expect(run('claims-init', '--repo', a).code).toBe(0)
    expect(run(...claimArgs(a)).code).toBe(0)
  })

  it('next --json in the clone (no --dir) honours origin/slice-claims', () => {
    git(a, 'fetch', '-q', 'origin')
    const r = runScript(join(a, 'scripts/slice-queue.mjs'), 'next', '--parallel', '4', '--json', '--today', '2026-12-16')
    expect(r.err).toBe('')
    const json = JSON.parse(r.out)
    expect(json.start).not.toContain('35a')
    expect(json.start).toContain('30a')
  })

  // Decision 2694: git takes a short name for a tag of that name before it looks at a branch.
  it('next reads the branch slice-claims, not a tag named origin/slice-claims', () => {
    const c = world().clone('C')
    expect(run('claims-init', '--repo', c).code).toBe(0)
    expect(run(...claimArgs(c)).code).toBe(0)
    tagLikeBranch(c, 'origin/slice-claims', git(c, 'rev-list', '--max-parents=0', 'refs/remotes/origin/slice-claims').trim())
    const r = runScript(join(c, 'scripts/slice-queue.mjs'), 'next', '--parallel', '4', '--json', '--today', '2026-12-16')
    expect(r.err).toBe('')
    expect(JSON.parse(r.out).start).toContain('30a')
    expect(JSON.parse(r.out).start).not.toContain('35a')
  })

  it.each(['main', 'origin/main'])('reserve sees the specs on the branch %s, not those of a tag of that name', (name) => {
    const v = world()
    const c = v.clone('C')
    const old = git(c, 'rev-parse', 'HEAD').trim()
    writeFileSync(join(c, 'docs/slices/160-zeta.md'), '# Slice 160\n')
    git(c, 'add', '.')
    git(c, 'commit', '-q', '-m', 'spec 160')
    // The spec is on that one branch only: not in the folder, and not on the other branch.
    if (name === 'origin/main') git(c, 'push', '-q', 'origin', 'HEAD:refs/heads/main')
    git(c, 'checkout', '-q', '--detach', old)
    if (name === 'origin/main') git(c, 'branch', '-q', '-f', 'main', old)
    tagLikeBranch(c, name, old)
    const r = runScript(join(c, 'scripts/slice-queue.mjs'), 'reserve', 'Next one')
    expect(r.err).toBe('')
    expect(r.out).toBe('161\n')
  })

  it('--dir honours a claims.md in the folder, and behaves as before without one', () => {
    const dir = join(w.root, 'slices-copy')
    cpSync(join(a, 'docs/slices'), dir, { recursive: true })
    const without = run('next', '--parallel', '4', '--json', '--dir', dir)
    expect(JSON.parse(without.out).start).toContain('35a')
    writeFileSync(join(dir, 'claims.md'), renderClaims([{ id: '35a', raw: LINE }]))
    const withClaims = run('next', '--parallel', '4', '--json', '--dir', dir, '--today', '2026-12-16')
    expect(JSON.parse(withClaims.out).start).not.toContain('35a')
  })

  it('--claims <file> uses that file, a missing file exits 1', () => {
    const file = join(w.root, 'c.md')
    writeFileSync(file, renderClaims([{ id: '35a', raw: LINE }]))
    const r = run('next', '--parallel', '4', '--json', '--dir', join(a, 'docs/slices'), '--claims', file, '--today', '2026-12-16')
    expect(JSON.parse(r.out).start).not.toContain('35a')
    const missing = join(w.root, 'nope.md')
    const bad = run('next', '--json', '--claims', missing)
    expect(bad.code).toBe(1)
    expect(bad.err).toContain(`claims: cannot read ${missing}`)
  })

  it('validate --dir reports a claims line for an id without a STATUS row', () => {
    const dir = join(w.root, 'slices-copy2')
    cpSync(join(a, 'docs/slices'), dir, { recursive: true })
    writeFileSync(join(dir, 'claims.md'), renderClaims([{ id: '77z', raw: 'blocked (x)' }]))
    const r = run('validate', '--dir', dir)
    expect(r.code).toBe(1)
    expect(r.out).toContain('claims.md: part 77z has no STATUS row')
  })
})

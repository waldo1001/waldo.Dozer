import { execFileSync, spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  FIX_ATTEMPTS,
  FIX_RUN_CAP,
  approveRefusal,
  fixIssueRefusal,
  nextAttempt,
  orderItems,
  parseDiffEntries,
  parseFixNote,
  parseState,
  patchRefusal,
  selectItems,
  selectRechecks,
  type FixState,
  type WatchState
} from '../scripts/lib/githubWatch.mjs'
import { rmGitTree } from './fakes/rmGitTree'
import { tagLikeBranch, tagMainWhereItWas } from './fakes/tagLikeBranch'

// Slice 202b: fixing by itself (decisions 2248-2271, rules 1 to 14 of part 202b). The pure rules run everywhere; the CLI tests use a temp git repo with a
// bare temp origin and a fake gh that logs its calls and answers from a routes file, as tests/githubWatchActions.test.ts does, and are skipped on
// Windows. The tests that push (`fix start` installs and `fix diff` adds files inside the macOS sandbox) run on macOS only.

const SCRIPT = resolve(__dirname, '../scripts/github-watch.mjs')
const HEAD = 'a'.repeat(40)
const OTHER = 'b'.repeat(40)
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmGitTree(d)
})

describe('nextAttempt (test 13)', () => {
  it('counts 1, 2, 3 on one head and then gives null; an unknown head starts again; the pushed head counts on', () => {
    expect(FIX_ATTEMPTS).toBe(3)
    expect(FIX_RUN_CAP).toBe(2)
    const one = nextAttempt(undefined, HEAD) as FixState
    expect(one).toEqual({ attempts: 1, startHead: HEAD })
    const two = nextAttempt(one, HEAD) as FixState
    expect(two).toEqual({ attempts: 2, startHead: HEAD })
    const three = nextAttempt(two, HEAD) as FixState
    expect(three).toEqual({ attempts: 3, startHead: HEAD })
    expect(nextAttempt(three, HEAD)).toBeNull()
    // the author pushed: the count starts again
    expect(nextAttempt(three, OTHER)).toEqual({ attempts: 1, startHead: OTHER })
    // our own push: the head is `pushedHead`, so the count goes on
    expect(nextAttempt({ attempts: 1, startHead: HEAD, pushedHead: OTHER }, OTHER)).toEqual({ attempts: 2, startHead: OTHER, pushedHead: OTHER })
    expect(nextAttempt({ attempts: 3, startHead: HEAD, pushedHead: OTHER }, OTHER)).toBeNull()
    // `fix reset` sets attempts to 0: the next one is 1 again
    expect(nextAttempt({ attempts: 0, startHead: HEAD }, HEAD)).toEqual({ attempts: 1, startHead: HEAD })
  })

  it('refuses another attempt on the head the reviewer blocked; a new head from the author clears it (rule 5.5)', () => {
    expect(nextAttempt({ attempts: 1, startHead: HEAD, blockedHead: HEAD }, HEAD)).toBeNull()
    expect(nextAttempt({ attempts: 1, startHead: HEAD, pushedHead: OTHER, blockedHead: OTHER }, OTHER)).toBeNull()
    expect(nextAttempt({ attempts: 2, startHead: HEAD, blockedHead: HEAD }, OTHER)).toEqual({ attempts: 1, startHead: OTHER })
  })
})

describe('patchRefusal (test 14)', () => {
  const e = (path: string, added = 1, deleted = 0, oldMode = '100644', newMode = '100644') => ({ path, oldMode, newMode, added, deleted })
  const ok = [e('src/main/a.ts'), e('tests/a.test.ts')]

  it('is null for one src and one tests file, and 400 lines in tests are fine', () => {
    expect(patchRefusal(ok)).toBeNull()
    expect(patchRefusal([e('src/a.ts', 150, 0), e('tests/a.test.ts', 400, 0)])).toBeNull()
    expect(patchRefusal([e('src/a.ts'), e('tests/a.test.ts'), e('docs/user/x.md'), e('CHANGELOG.md')])).toBeNull()
    expect(patchRefusal([e('src/new.ts', 3, 0, '000000', '100644'), e('src/old.ts', 0, 3, '100644', '000000'), e('tests/a.test.ts')])).toBeNull()
  })

  it('counts only the files under src/ against the limit of 5 (tests, guide and changelog do not count; P6, decision 2253)', () => {
    expect(patchRefusal([e('src/a.ts'), e('src/b.ts'), e('src/c.ts'), e('tests/a.test.ts'), e('docs/user/x.md'), e('CHANGELOG.md')])).toBeNull()
    expect(patchRefusal([...Array.from({ length: 5 }, (_, i) => e(`src/f${i}.ts`)), e('tests/a.test.ts'), e('tests/b.test.ts'), e('docs/user/x.md'), e('CHANGELOG.md')])).toBeNull()
    expect(patchRefusal([...Array.from({ length: 6 }, (_, i) => e(`src/f${i}.ts`)), e('tests/a.test.ts')])).toMatch(/more than 5 files under src/)
  })

  it('gives a reason for each way a patch is not allowed', () => {
    expect(patchRefusal([]), 'empty').toMatch(/empty/)
    expect(patchRefusal(Array.from({ length: 6 }, (_, i) => e(`src/f${i}.ts`)).concat(e('tests/a.test.ts'))), '6 src files').toMatch(/more than 5 files under src/)
    expect(patchRefusal([e('src/a.ts', 100, 51), e('tests/a.test.ts')]), '151 src lines').toMatch(/more than 150 lines/)
    for (const path of ['.github/x.yml', 'scripts/x.mjs', 'package.json', 'docs/slices/1.md', 'DECISIONS.md', 'tests/argvSecrets.test.ts', 'tests/watch-a.test.ts', 'docs/x.md', 'srcx/a.ts', 'src/../.github/x.yml']) {
      expect(patchRefusal([...ok, e(path)]), path).toMatch(/not allowed/)
    }
    expect(patchRefusal([e('src/a.ts', 1, 0, '100644', '120000'), e('tests/a.test.ts')]), 'symlink').toMatch(/mode/)
    expect(patchRefusal([e('src/a.ts', 1, 0, '100644', '100755'), e('tests/a.test.ts')]), 'mode change').toMatch(/mode/)
    expect(patchRefusal([e('src/a.ts', 1, 0, '000000', '160000'), e('tests/a.test.ts')]), 'submodule').toMatch(/mode/)
    expect(patchRefusal([{ path: 'src/a.png', oldMode: '000000', newMode: '100644', added: null, deleted: null }, e('tests/a.test.ts')]), 'binary under src').toMatch(/binary/)
    expect(patchRefusal([e('src/a.ts')]), 'no test').toMatch(/no test/)
  })
})

describe('parseFixNote (test 15)', () => {
  const note = 'title: Fix the thing\nproblem: it breaks\nchange: one line\ntest: tests/a.test.ts\n'
  it('accepts the four lines and nothing else', () => {
    expect(parseFixNote(note)).toEqual({ title: 'Fix the thing', problem: 'it breaks', change: 'one line', test: 'tests/a.test.ts' })
    expect(parseFixNote(note.trimEnd())).toEqual({ title: 'Fix the thing', problem: 'it breaks', change: 'one line', test: 'tests/a.test.ts' })
    expect(() => parseFixNote('title: a\nproblem: b\nchange: c\n')).toThrow(/test/)
    expect(() => parseFixNote(note + 'more: x\n')).toThrow(/exactly/)
    expect(() => parseFixNote(note.replace('title: Fix the thing', 'title: ' + 'x'.repeat(201)))).toThrow(/1 to 200/)
    expect(() => parseFixNote(note.replace('it breaks', 'ask @waldo1001'))).toThrow(/@/)
    expect(() => parseFixNote(note.replace('title: Fix the thing', 'title: '))).toThrow(/1 to 200/)
    expect(() => parseFixNote('problem: b\ntitle: a\nchange: c\ntest: d\n')).toThrow(/title/)
  })
})

describe('parseDiffEntries', () => {
  it('reads `git diff --raw -z` and `--numstat -z` into one entry per path, a binary file with null counts', () => {
    const raw = [':100644 100644 aaa bbb M', 'src/a.ts', ':000000 100644 000 ccc A', 'tests/b.test.ts', ':100644 000000 ddd 000 D', 'src/gone.ts', ''].join('\0')
    const num = ['3\t1\tsrc/a.ts', '10\t0\ttests/b.test.ts', '0\t2\tsrc/gone.ts', ''].join('\0')
    expect(parseDiffEntries(raw, num)).toEqual([
      { path: 'src/a.ts', oldMode: '100644', newMode: '100644', added: 3, deleted: 1 },
      { path: 'tests/b.test.ts', oldMode: '000000', newMode: '100644', added: 10, deleted: 0 },
      { path: 'src/gone.ts', oldMode: '100644', newMode: '000000', added: 0, deleted: 2 }
    ])
    expect(parseDiffEntries(':000000 100644 000 ccc A\0src/p.png\0', '-\t-\tsrc/p.png\0')).toEqual([{ path: 'src/p.png', oldMode: '000000', newMode: '100644', added: null, deleted: null }])
    expect(parseDiffEntries('', '')).toEqual([])
  })
})

describe('the state with the keys of 202b', () => {
  it('parseState keeps a good fix and fixFor, drops malformed ones, and fixRuns like stubRuns', () => {
    const s: WatchState = parseState(
      JSON.stringify({
        version: 1,
        watermark: null,
        fixRuns: { '2026-12-21T10:00:00.000Z': 2, bad: 'x', neg: -1 },
        items: {
          'pr-1': { verdict: 'FIX', fix: { attempts: 2, startHead: HEAD, pushedHead: OTHER }, fixFor: 'issue-7' },
          'pr-2': { fix: { attempts: 'x', startHead: HEAD }, fixFor: '../x' },
          'pr-3': { fix: { attempts: 4, startHead: HEAD } },
          'pr-4': { fix: { attempts: 1, startHead: 'zzz' } },
          'pr-5': { fix: 'x', fixFor: 'pr-9' }
        }
      })
    )
    expect(s.fixRuns).toEqual({ '2026-12-21T10:00:00.000Z': 2 })
    expect(s.items['pr-1']).toEqual({ verdict: 'FIX', fix: { attempts: 2, startHead: HEAD, pushedHead: OTHER }, fixFor: 'issue-7' })
    expect(s.items['pr-2']).toEqual({})
    expect(s.items['pr-3']).toEqual({})
    expect(s.items['pr-4']).toEqual({})
    expect(s.items['pr-5']).toEqual({})
    expect(parseState(JSON.stringify({ version: 1, items: {} })).fixRuns).toEqual({})
  })
})

describe('selectItems and selectRechecks with fix PRs (test 21)', () => {
  const self = 'waldo1001'
  const row = (number: number, login: string, updatedAt: string) => ({ number, title: 't', url: 'u', author: { login }, updatedAt, isDraft: false })
  const state = (items: WatchState['items']): WatchState => ({ version: 1, watermark: '2026-12-20T00:00:00.000Z', items, stubRuns: {}, fixRuns: {}, list: [] })

  it('an own PR with fixFor is an item, one without is skipped', () => {
    const s = state({ 'pr-5': { verdict: 'WAIT CI', fixFor: 'issue-7' } })
    const got = selectItems({ issues: [], prs: [row(5, self, '2026-12-21T10:00:00Z'), row(6, self, '2026-12-21T11:00:00Z')], state: s, self })
    expect(got.items.map((i) => i.name)).toEqual(['pr-5'])
    expect(got.skipped.map((i) => i.name)).toEqual(['pr-6'])
    const re = selectRechecks({
      rows: [
        { ...row(5, self, '2026-12-21T10:00:00Z'), kind: 'pr', state: 'OPEN' },
        { ...row(6, self, '2026-12-21T10:00:00Z'), kind: 'pr', state: 'OPEN' }
      ],
      state: state({ 'pr-5': { verdict: 'FIXING', fixFor: 'issue-7', seenUpdatedAt: '2026-12-21T10:00:00Z' }, 'pr-6': { verdict: 'FIXING', seenUpdatedAt: '2026-12-21T10:00:00Z' } }),
      self
    })
    expect(re.items.map((i) => [i.name, i.reason])).toEqual([['pr-5', 'fix again']])
    expect(re.skipped.map((i) => i.name)).toEqual(['pr-6'])
  })

  it('FIXING comes back with the reason fix again, also without a seenUpdatedAt', () => {
    const rows = [
      { ...row(5, 'PunkyGP', '2026-12-21T10:00:00Z'), kind: 'pr' as const, state: 'OPEN' },
      { ...row(8, 'PunkyGP', '2026-12-21T10:00:00Z'), kind: 'pr' as const, state: 'OPEN' }
    ]
    const re = selectRechecks({ rows, state: state({ 'pr-5': { verdict: 'FIXING', seenUpdatedAt: '2026-12-21T10:00:00Z' }, 'pr-8': { verdict: 'FIXING' } }), self })
    expect(re.items.map((i) => [i.name, i.reason])).toEqual([
      ['pr-5', 'fix again'],
      ['pr-8', 'fix again']
    ])
    const sel = selectItems({ issues: [], prs: [row(5, 'PunkyGP', '2026-12-21T10:00:00Z')], state: state({ 'pr-5': { verdict: 'FIXING', seenUpdatedAt: '2026-12-21T09:00:00Z' } }), self })
    expect(sel.items[0]?.reason).toBe('fix again')
  })

  it('orderItems puts fix again and checks finished first, then oldest first', () => {
    const it = (name: string, reason: string, updatedAt: string) => ({ name, reason, updatedAt }) as never
    const got = orderItems([it('a', 'new', '2026-12-21T01:00:00Z'), it('b', 'checks finished', '2026-12-21T05:00:00Z'), it('c', 'fix again', '2026-12-21T06:00:00Z'), it('d', 'updated', '2026-12-21T00:00:00Z')])
    expect((got as unknown as { name: string }[]).map((i) => i.name)).toEqual(['b', 'c', 'd', 'a'])
  })
})

// Slice 251c (rule 10, decisions 2739, 2740): Neo answers an issue with a `waits: ...` label, and fixes it under `waits: pr`.
describe('an issue with a waits: label is not the watch\'s', () => {
  const self = 'waldo1001'
  const state = (items: WatchState['items'] = {}): WatchState => ({ version: 1, watermark: '2026-12-20T00:00:00.000Z', items, stubRuns: {}, fixRuns: {}, list: [] })
  const row = (number: number, labels?: string[], updatedAt = '2026-12-21T10:00:00Z') => ({
    number,
    title: 't',
    url: 'u',
    author: { login: 'Delbast' },
    updatedAt,
    ...(labels ? { labels: labels.map((name) => ({ name })) } : {})
  })

  it('selectItems skips it with its label, after the watermark, and keeps every other issue and every PR', () => {
    const got = selectItems({
      issues: [row(1, ['bug', 'waits: reporter']), row(2, ['waits: pr']), row(3, ['waits: release']), row(4, ['waits: owner', 'waits: pr']), row(5, ['bug', 'waiting']), row(6), row(7, []), row(8, ['waits: pr'], '2026-12-19T10:00:00Z')],
      prs: [{ ...row(9, ['waits: owner']), isDraft: false }],
      state: state(),
      self
    })
    expect(got.items.map((i) => i.name)).toEqual(['issue-5', 'issue-6', 'issue-7', 'pr-9'])
    expect(got.skipped).toEqual([
      { name: 'issue-1', why: 'Neo has it (label waits: reporter)' },
      { name: 'issue-2', why: 'Neo has it (label waits: pr)' },
      { name: 'issue-3', why: 'Neo has it (label waits: release)' },
      { name: 'issue-4', why: 'Neo has it (label waits: owner)' },
      { name: 'issue-8', why: 'not updated since the watermark' }
    ])
  })

  it('selectRechecks skips it too, instead of a retry or a fix again, after the check for closed', () => {
    const rows = [
      { ...row(2, ['waits: pr']), kind: 'issue' as const, state: 'OPEN' },
      { ...row(3, ['waits: owner']), kind: 'issue' as const, state: 'OPEN' },
      { ...row(4, ['waits: release']), kind: 'issue' as const, state: 'CLOSED' },
      { ...row(5, ['bug']), kind: 'issue' as const, state: 'OPEN' },
      { ...row(6, ['waits: owner']), kind: 'pr' as const, state: 'OPEN' }
    ]
    const got = selectRechecks({ rows, state: state({ 'issue-2': { verdict: 'CONFIRMED' }, 'issue-3': { verdict: 'FIXING' } }), self })
    expect(got.items.map((i) => [i.name, i.reason])).toEqual([
      ['issue-5', 'retry'],
      ['pr-6', 'retry']
    ])
    expect(got.skipped).toEqual([
      { name: 'issue-2', why: 'Neo has it (label waits: pr)' },
      { name: 'issue-3', why: 'Neo has it (label waits: owner)' },
      { name: 'issue-4', why: 'closed' }
    ])
  })

  it('fixIssueRefusal refuses waits: pr after the trust and before the verdict', () => {
    const open = (labels: string[]) => ({ state: 'OPEN', author: 'Delbast', labels })
    const waits = { code: 13, reason: 'an open pull request covers it (label waits: pr)' }
    expect(fixIssueRefusal(open(['bug', 'waits: pr']), { verdict: 'CONFIRMED' }, true)).toEqual(waits)
    expect(fixIssueRefusal(open(['waits: pr']), { verdict: 'TRACED' }, true)).toEqual(waits)
    expect(fixIssueRefusal(open(['waits: pr']), { verdict: 'CONFIRMED' }, false)?.code).toBe(9)
    expect(fixIssueRefusal({ ...open(['waits: pr']), state: 'CLOSED' }, {}, true)?.reason).toBe('the issue is not open (CLOSED)')
    expect(fixIssueRefusal(open([]), { verdict: 'CONFIRMED' }, true)).toBeNull()
    expect(fixIssueRefusal(open(['bug', 'waits: release']), { verdict: 'CONFIRMED' }, true)).toBeNull()
  })
})

describe('approveRefusal (test 24)', () => {
  const pr = { state: 'OPEN', baseRefName: 'main', isCrossRepository: false, headRefOid: HEAD }
  const entry = { verdict: 'LAND', judgedHead: HEAD }

  it('is null for an open PR on main from this repo judged LAND on its head', () => {
    expect(approveRefusal(pr, entry)).toBeNull()
  })

  it('gives each reason literally, in the order of the rule', () => {
    expect(approveRefusal({ ...pr, state: 'MERGED' }, entry)).toBe('the PR is not open (MERGED)')
    expect(approveRefusal({ ...pr, baseRefName: 'spec-1' }, entry)).toBe('the base is spec-1, not main')
    expect(approveRefusal({ ...pr, isCrossRepository: true }, entry)).toBe('the PR comes from another repository')
    expect(approveRefusal(pr, { ...entry, verdict: 'READY' })).toBe('the verdict is READY, not LAND')
    expect(approveRefusal(pr, { judgedHead: HEAD })).toBe('the verdict is none, not LAND')
    expect(approveRefusal(pr, { verdict: 'LAND' })).toBe(`pushed after the verdict: judged no commit, head ${HEAD}`)
    expect(approveRefusal(pr, { verdict: 'LAND', judgedHead: OTHER })).toBe(`pushed after the verdict: judged ${OTHER}, head ${HEAD}`)
    // the order: state first, then base, cross-repository, verdict, the head
    expect(approveRefusal({ ...pr, state: 'CLOSED', baseRefName: 'x' }, {})).toBe('the PR is not open (CLOSED)')
    expect(approveRefusal({ ...pr, baseRefName: 'x', isCrossRepository: true }, {})).toBe('the base is x, not main')
  })
})

// ---------------------------------------------------------------- the CLI

const GIT_ENV = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t', GIT_CONFIG_NOSYSTEM: '1' }

function g(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } })
}

// The fake answers from FAKE/routes.json: the first route whose `match` starts the call's arguments (joined by a space) wins. A `--body-file` is
// copied to FAKE/body-<group>-<verb>.md before the answer, so a test can read what would have been posted.
const FAKE_GH = `import { appendFileSync, copyFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
const a = process.argv.slice(2)
const dir = process.env.FAKE
const line = a.join(' ')
appendFileSync(join(dir, 'calls.log'), line + '\\n')
const i = a.indexOf('--body-file')
if (i !== -1) copyFileSync(a[i + 1], join(dir, 'body-' + a[0] + '-' + a[1] + '.md'))
const routes = JSON.parse(readFileSync(join(dir, 'routes.json'), 'utf8'))
const r = routes.find((x) => line.startsWith(x.match))
if (!r) { process.stderr.write('unexpected gh ' + line + '\\n'); process.exit(9) }
if (r.err) process.stderr.write(r.err + '\\n')
process.stdout.write(r.out ?? '')
process.exit(r.code ?? 0)
`

const canSandbox = process.platform === 'darwin' && spawnSync('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)', '/usr/bin/true']).status === 0
const LOCK = JSON.stringify({ name: 'fx', version: '1.0.0', lockfileVersion: 3, requires: true, packages: { '': { name: 'fx', version: '1.0.0' } } })

interface Fx {
  top: string
  origin: string
  root: string
  fake: string
  main: string
  pr: string
}

/** main (M), a PR branch `fix/x` one commit ahead (P, also `refs/pull/5/head`), and a fake gh. */
function fixture(): Fx {
  const top = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-watch-')))
  dirs.push(top)
  const origin = join(top, 'origin.git')
  const root = join(top, 'repo')
  const fake = join(top, 'fake')
  mkdirSync(fake)
  g(top, 'init', '--quiet', '--bare', '-b', 'main', origin)
  g(top, 'init', '--quiet', '-b', 'main', root)
  for (const d of ['src', 'tests', 'scripts']) mkdirSync(join(root, d))
  writeFileSync(join(root, 'src/a.ts'), 'main\n')
  writeFileSync(join(root, 'tests/a.test.ts'), 'test a\n')
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'fx', version: '1.0.0', scripts: { test: 'node -e 0', typecheck: 'node -e 0' } }))
  writeFileSync(join(root, 'package-lock.json'), LOCK)
  writeFileSync(join(root, 'scripts/github-watch.mjs'), "process.stdout.write('the checkout copy ran\\n')\n")
  // The watch folder holds checkouts: a later `git add -A` in the fixture must never commit a repository.
  writeFileSync(join(root, '.gitignore'), '.dozer-watch/\n')
  g(root, 'add', '.')
  g(root, 'commit', '--quiet', '-m', 'base')
  g(root, 'remote', 'add', 'origin', origin)
  g(root, 'push', '--quiet', 'origin', 'main')
  const main = g(root, 'rev-parse', 'HEAD').trim()
  g(root, 'checkout', '--quiet', '-b', 'fix/x')
  writeFileSync(join(root, 'src/a.ts'), 'pr\n')
  g(root, 'commit', '--quiet', '-am', 'pr work')
  const pr = g(root, 'rev-parse', 'HEAD').trim()
  g(root, 'push', '--quiet', 'origin', 'fix/x', `${pr}:refs/pull/5/head`)
  g(root, 'checkout', '--quiet', 'main')
  g(root, 'fetch', '--quiet', 'origin')
  writeFileSync(join(fake, 'gh.mjs'), FAKE_GH)
  writeFileSync(join(fake, 'routes.json'), '[]')
  return { top, origin, root, fake, main, pr }
}

type Route = { match: string; out?: string; code?: number; err?: string }
const routes = (fx: Fx, list: Route[]) => writeFileSync(join(fx.fake, 'routes.json'), JSON.stringify(list))

function cli(fx: Fx, args: string[], env: Record<string, string> = {}) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...GIT_ENV, ELECTRON_RUN_AS_NODE: '1', DOZER_WATCH_ROOT: fx.root, DOZER_WATCH_GH: join(fx.fake, 'gh.mjs'), DOZER_WATCH_SCRATCH: join(fx.top, 'scratch'), FAKE: fx.fake, ...env }
  })
  return { code: r.status, out: r.stdout, err: r.stderr }
}

const calls = (fx: Fx) => (existsSync(join(fx.fake, 'calls.log')) ? readFileSync(join(fx.fake, 'calls.log'), 'utf8').trim().split('\n').filter(Boolean) : [])
const writes = (fx: Fx) => calls(fx).filter((c) => /-X POST|rerun|merge|comment|create/.test(c))
const ledger = (fx: Fx, name: string) => JSON.parse(cli(fx, ['ledger', 'get', name]).out)
const state = (fx: Fx) => JSON.parse(readFileSync(join(fx.root, '.dozer-watch/state.json'), 'utf8'))
const seed = (fx: Fx, items: Record<string, unknown>, extra: Record<string, unknown> = {}) => {
  mkdirSync(join(fx.root, '.dozer-watch'), { recursive: true })
  writeFileSync(join(fx.root, '.dozer-watch/state.json'), JSON.stringify({ version: 1, watermark: null, items, ...extra }))
}
const refs = (fx: Fx) => g(fx.origin, 'for-each-ref', '--format=%(refname) %(objectname)')
const checkouts = (fx: Fx) => (existsSync(join(fx.root, '.dozer-watch/wt')) ? readdirSync(join(fx.root, '.dozer-watch/wt')) : [])

const URL_PR = 'https://github.com/waldo1001/x/pull/5'
const prView = (fx: Fx, over: Record<string, unknown> = {}) =>
  JSON.stringify({ state: 'OPEN', author: { login: 'PunkyGP' }, isCrossRepository: false, headRefName: 'fix/x', baseRefName: 'main', headRefOid: fx.pr, url: URL_PR, updatedAt: '2026-12-21T10:00:00Z', ...over })

/** The routes of a PR by PunkyGP, a collaborator, whom nobody approved. */
function prRoutes(fx: Fx, over: { pr?: Record<string, unknown>; permission?: string; reviews?: unknown[]; more?: Route[] } = {}): Route[] {
  return [
    ...(over.more ?? []),
    { match: 'pr view 5 --json updatedAt', out: '2026-12-21T10:30:00Z\n' },
    { match: 'pr view 5', out: prView(fx, over.pr) },
    { match: 'api repos/{owner}/{repo}/collaborators/PunkyGP/permission', out: (over.permission ?? 'write') + '\n' },
    { match: 'api user --jq .login', out: 'waldo1001\n' },
    { match: 'api repos/{owner}/{repo}/pulls/5/reviews --paginate', out: JSON.stringify(over.reviews ?? []) },
    { match: 'pr comment 5', out: '' }
  ]
}

// A real fix start runs a clone and npm ci in the sandbox: 12 s on Apple Silicon, up to 45 s on hosted Intel (slice 204), so those tests get 120 s.
describe.skipIf(process.platform === 'win32')('fix start (test 16)', () => {
  const RUN = '2026-12-21T10:00:00.000Z'
  const refuse = (fx: Fx, code: number, args = ['fix', 'start', 'pr-5', '--run', RUN]) => {
    const before = refs(fx)
    const r = cli(fx, args)
    expect(r.code, r.err).toBe(code)
    expect(checkouts(fx)).toEqual([])
    expect(refs(fx)).toBe(before)
    expect(writes(fx)).toEqual([])
    return r
  }

  it('refuses an author without write access with 9', () => {
    const fx = fixture()
    seed(fx, { 'pr-5': { verdict: 'FIX' } })
    routes(fx, prRoutes(fx, { permission: 'read' }))
    refuse(fx, 9)
    expect(state(fx).items['pr-5'].fix).toBeUndefined()
  })

  it('refuses a fork, agents/claude-*, a base other than main, an approved PR, an unfit verdict and a closed PR with 13', () => {
    const fx = fixture()
    seed(fx, { 'pr-5': { verdict: 'FIX' } })
    routes(fx, prRoutes(fx, { pr: { isCrossRepository: true } }))
    expect(refuse(fx, 13).err).toMatch(/another repository/)
    routes(fx, prRoutes(fx, { pr: { headRefName: 'agents/claude-1', author: { login: 'app/github-actions' } } }))
    seed(fx, { 'pr-5': { verdict: 'BREAKS x' } })
    expect(refuse(fx, 13).err).toMatch(/Claude/)
    seed(fx, { 'pr-5': { verdict: 'FIX' } })
    routes(fx, prRoutes(fx, { pr: { baseRefName: 'spec-199' } }))
    expect(refuse(fx, 13).err).toMatch(/not main/)
    routes(fx, prRoutes(fx, { reviews: [{ user: { login: 'waldo1001' }, state: 'APPROVED', commit_id: fx.pr, submitted_at: '2026-12-21T09:00:00Z' }] }))
    expect(refuse(fx, 13).err).toMatch(/approved/)
    routes(fx, prRoutes(fx))
    seed(fx, { 'pr-5': { verdict: 'LAND' } })
    expect(refuse(fx, 13).err).toMatch(/verdict/)
    seed(fx, {})
    expect(refuse(fx, 13).err).toMatch(/verdict/)
    seed(fx, { 'pr-5': { verdict: 'FIX' } })
    routes(fx, prRoutes(fx, { pr: { state: 'CLOSED' } }))
    expect(refuse(fx, 13).err).toMatch(/not open/)
  })

  it('an approval of an older commit, or a comment of waldo, does not stop a fix', () => {
    const fx = fixture()
    seed(fx, { 'pr-5': { verdict: 'FIX' } })
    const older = { user: { login: 'waldo1001' }, state: 'APPROVED', commit_id: OTHER, submitted_at: '2026-12-21T09:00:00Z' }
    routes(fx, prRoutes(fx, { reviews: [older] }))
    expect(cli(fx, ['wt', 'add', 'pr-5', '--no-install']).code).toBe(0)
    expect(cli(fx, ['wt', 'rm', 'pr-5']).code).toBe(0)
    const approved = { ...older, commit_id: fx.pr }
    routes(fx, prRoutes(fx, { reviews: [approved, { ...approved, state: 'COMMENTED', submitted_at: '2026-12-21T09:30:00Z' }] }))
    expect(cli(fx, ['wt', 'add', 'pr-5', '--no-install']).code).toBe(13)
    expect(checkouts(fx)).toEqual([])
  })

  it.skipIf(!canSandbox)('counts attempts: two starts per run, the third is 10; the fourth attempt of an item is 11; each refusal makes no checkout', () => {
    const fx = fixture()
    seed(fx, { 'pr-5': { verdict: 'FIX' } })
    routes(fx, prRoutes(fx))
    const first = cli(fx, ['fix', 'start', 'pr-5', '--run', RUN])
    expect(first.code, first.err).toBe(0)
    expect(JSON.parse(first.out)).toEqual({ attempt: 1, of: 3, dir: join(fx.root, '.dozer-watch/wt/pr-5') })
    expect(readFileSync(join(fx.root, '.dozer-watch/wt/pr-5/src/a.ts'), 'utf8')).toBe('pr\n')
    expect(state(fx).items['pr-5'].fix).toEqual({ attempts: 1, startHead: fx.pr })
    expect(state(fx).fixRuns).toEqual({ [RUN]: 1 })
    const second = cli(fx, ['fix', 'start', 'pr-5', '--run', RUN])
    expect(second.code, second.err).toBe(0)
    expect(JSON.parse(second.out).attempt).toBe(2)
    // the third start of the same run
    expect(cli(fx, ['wt', 'rm', 'pr-5']).code).toBe(0)
    expect(cli(fx, ['fix', 'start', 'pr-5', '--run', RUN]).code).toBe(10)
    expect(checkouts(fx)).toEqual([])
    expect(state(fx).items['pr-5'].fix.attempts).toBe(2)
    // another run: attempt 3, then the fourth is 11
    expect(cli(fx, ['fix', 'start', 'pr-5', '--run', '2026-12-21T11:00:00.000Z']).code).toBe(0)
    expect(cli(fx, ['wt', 'rm', 'pr-5']).code).toBe(0)
    const fourth = cli(fx, ['fix', 'start', 'pr-5', '--run', '2026-12-21T12:00:00.000Z'])
    expect(fourth.code).toBe(11)
    expect(checkouts(fx)).toEqual([])
    // the author pushes: the count starts again; `fix reset` does too
    expect(cli(fx, ['fix', 'reset', 'pr-5']).code).toBe(0)
    expect(state(fx).items['pr-5'].fix.attempts).toBe(0)
    expect(cli(fx, ['fix', 'start', 'pr-5', '--run', '2026-12-21T12:00:00.000Z']).code).toBe(0)
    expect(state(fx).items['pr-5'].fix.attempts).toBe(1)
    expect(cli(fx, ['wt', 'rm', 'pr-5']).code).toBe(0)
  }, 120_000)

  it('fix block records the head the reviewer blocked: fix start refuses it with 11, no checkout; fix reset clears it (rule 5.5)', () => {
    const fx = fixture()
    seed(fx, { 'pr-5': { verdict: 'FIX', fix: { attempts: 1, startHead: fx.pr } } })
    routes(fx, prRoutes(fx))
    const blocked = cli(fx, ['fix', 'block', 'pr-5'])
    expect(blocked.code, blocked.err).toBe(0)
    expect(JSON.parse(blocked.out)).toEqual({ attempts: 1, startHead: fx.pr, blockedHead: fx.pr })
    const r = cli(fx, ['fix', 'start', 'pr-5', '--run', RUN])
    expect(r.code, r.err).toBe(11)
    expect(r.err).toMatch(/blocked/)
    expect(checkouts(fx)).toEqual([])
    expect(state(fx).items['pr-5'].fix.attempts).toBe(1)
    expect(state(fx).fixRuns ?? {}).toEqual({})
    expect(cli(fx, ['fix', 'reset', 'pr-5']).code).toBe(0)
    expect(state(fx).items['pr-5'].fix).toEqual({ attempts: 0, startHead: fx.pr })
    // nothing to block before a fix started, and no stub or flake name
    seed(fx, { 'pr-5': { verdict: 'FIX' } })
    expect(cli(fx, ['fix', 'block', 'pr-5']).code).toBe(13)
    expect(cli(fx, ['fix', 'block', 'stub-5']).code).toBe(1)
  })

  it('fix start needs --run, a pr or issue name, and refuses a stub or a flake name', () => {
    const fx = fixture()
    expect(cli(fx, ['fix', 'start', 'pr-5']).code).toBe(1)
    expect(cli(fx, ['fix', 'start', 'stub-5', '--run', RUN]).code).toBe(1)
    expect(cli(fx, ['fix', 'start', '../x', '--run', RUN]).code).toBe(1)
    expect(cli(fx, ['fix', 'nope', 'pr-5']).code).toBe(1)
  })
})

describe.skipIf(process.platform === 'win32')('wt add of a pull request (test 17)', () => {
  it('checks out the head of a trusted PR, and wt rm removes it', () => {
    const fx = fixture()
    seed(fx, { 'pr-5': { verdict: 'FIX' } })
    routes(fx, prRoutes(fx))
    const r = cli(fx, ['wt', 'add', 'pr-5', '--no-install'])
    expect(r.code, r.err).toBe(0)
    const wt = join(fx.root, '.dozer-watch/wt/pr-5')
    expect(readFileSync(join(wt, 'src/a.ts'), 'utf8')).toBe('pr\n')
    expect(g(wt, 'rev-parse', 'HEAD').trim()).toBe(fx.pr)
    expect(readFileSync(join(wt, 'scripts/github-watch.mjs'), 'utf8')).toContain('this is a watch checkout')
    expect(g(fx.root, 'for-each-ref', 'refs/dozer-watch/')).toBe('')
    expect(cli(fx, ['wt', 'rm', 'pr-5']).code).toBe(0)
    expect(checkouts(fx)).toEqual([])
  })

  it('refuses a tree with a symlink or a submodule with 12 and makes no checkout', () => {
    for (const kind of ['symlink', 'submodule']) {
      const fx = fixture()
      g(fx.root, 'checkout', '--quiet', 'fix/x')
      if (kind === 'symlink') {
        execFileSync('ln', ['-s', 'a.ts', join(fx.root, 'src/link.ts')])
        g(fx.root, 'add', '-A')
      } else g(fx.root, 'update-index', '--add', '--cacheinfo', `160000,${fx.main},src/sub`)
      g(fx.root, 'commit', '--quiet', '-m', kind)
      const bad = g(fx.root, 'rev-parse', 'HEAD').trim()
      g(fx.root, 'push', '--quiet', '--force', 'origin', `${bad}:refs/pull/5/head`)
      g(fx.root, 'checkout', '--quiet', 'main')
      seed(fx, { 'pr-5': { verdict: 'FIX' } })
      routes(fx, prRoutes(fx, { pr: { headRefOid: bad } }))
      const r = cli(fx, ['wt', 'add', 'pr-5', '--no-install'])
      expect(r.code, `${kind}: ${r.err}`).toBe(12)
      expect(checkouts(fx)).toEqual([])
      expect(existsSync(join(fx.root, '.dozer-watch/git/pr-5'))).toBe(false)
      expect(g(fx.root, 'for-each-ref', 'refs/dozer-watch/')).toBe('')
    }
  })

  it('refuses with 13 a head that moved between the read and the fetch, and an untrusted author with 9', () => {
    const fx = fixture()
    seed(fx, { 'pr-5': { verdict: 'FIX' } })
    // gh says the head is OTHER; the fetch of refs/pull/5/head brings P
    routes(fx, prRoutes(fx, { pr: { headRefOid: OTHER } }))
    const r = cli(fx, ['wt', 'add', 'pr-5', '--no-install'])
    expect(r.code, r.err).toBe(13)
    expect(checkouts(fx)).toEqual([])
    expect(g(fx.root, 'for-each-ref', 'refs/dozer-watch/')).toBe('')
    routes(fx, prRoutes(fx, { permission: 'read' }))
    expect(cli(fx, ['wt', 'add', 'pr-5', '--no-install']).code).toBe(9)
    expect(checkouts(fx)).toEqual([])
  })

  it('still ends with "no checkout" for wt test, typecheck and reset of a PR that was never added', () => {
    const fx = fixture()
    for (const step of ['test', 'typecheck', 'reset']) {
      const r = cli(fx, ['wt', step, 'pr-5'])
      expect(r.code, step).toBe(1)
      expect(r.err).toMatch(/no checkout pr-5/)
    }
  })
})

describe.skipIf(process.platform === 'win32' || !canSandbox)('fix diff and fix push of a PR (tests 18 and 19)', () => {
  const RUN = '2026-12-21T10:00:00.000Z'
  const NOTE = 'title: Make a.ts say fixed\nproblem: a.ts said pr\nchange: a.ts says fixed\ntest: tests/fixed.test.ts\n'
  const COMMENT =
    '**Dozer triage** (automatic, not yet reviewed by waldo)\n\n' +
    'I pushed a fix to this branch: https://github.com/waldo1001/x/commit/<SHA>\n\n' +
    '- Problem: a.ts said pr\n- Change: a.ts says fixed\n- Test: tests/fixed.test.ts\n\n' +
    'Pull before you continue. If you disagree, revert the commit or say so here; I will not push it again.\n\n' +
    '<!-- dozer-watch -->\n'

  /** fix start, a change under src/ and a new test, the note. */
  function started(fx: Fx): string {
    seed(fx, { 'pr-5': { verdict: 'FIX' } })
    routes(fx, prRoutes(fx))
    const s = cli(fx, ['fix', 'start', 'pr-5', '--run', RUN])
    expect(s.code, s.err).toBe(0)
    const dir = JSON.parse(s.out).dir as string
    writeFileSync(join(dir, 'src/a.ts'), 'fixed\n')
    writeFileSync(join(dir, 'tests/fixed.test.ts'), 'test fixed\n')
    mkdirSync(join(fx.root, '.dozer-watch/items/pr-5'), { recursive: true })
    writeFileSync(join(fx.root, '.dozer-watch/items/pr-5/fix.md'), NOTE)
    return dir
  }
  const hashOf = (fx: Fx): string => {
    const d = cli(fx, ['fix', 'diff', 'pr-5'])
    expect(d.code, d.err).toBe(0)
    expect(d.out).toContain('diff --git a/src/a.ts b/src/a.ts')
    expect(d.out).toContain('diff --git a/tests/fixed.test.ts b/tests/fixed.test.ts')
    const m = /^sha256 ([0-9a-f]{64})$/m.exec(d.err)
    expect(m, d.err).not.toBeNull()
    return m?.[1] as string
  }

  it('fix diff prints the patch and its hash, and refuses a patch that is not allowed with 12', () => {
    const fx = fixture()
    const dir = started(fx)
    const hash = hashOf(fx)
    expect(hash).toMatch(/^[0-9a-f]{64}$/)
    expect(hashOf(fx)).toBe(hash) // the same patch twice gives the same hash
    writeFileSync(join(dir, 'package.json'), '{}')
    const bad = cli(fx, ['fix', 'diff', 'pr-5'])
    expect(bad.code).toBe(12)
    expect(bad.err).toMatch(/not allowed/)
    // and a patch without a test
    writeFileSync(join(dir, 'package.json'), readFileSync(join(fx.root, 'package.json'), 'utf8'))
    execFileSync('rm', [join(dir, 'tests/fixed.test.ts')])
    expect(cli(fx, ['fix', 'diff', 'pr-5']).code).toBe(12)
    expect(cli(fx, ['wt', 'rm', 'pr-5']).code).toBe(0)
  }, 120_000)

  it('fix push puts one commit with the exact message on the PR branch, posts the exact comment and records the push (test 18)', () => {
    const fx = fixture()
    started(fx)
    const hash = hashOf(fx)
    const r = cli(fx, ['fix', 'push', 'pr-5', '--sha256', hash])
    expect(r.code, r.err).toBe(0)
    const tip = g(fx.origin, 'rev-parse', 'refs/heads/fix/x').trim()
    expect(JSON.parse(r.out)).toEqual({ pushed: tip, pr: URL_PR })
    expect(g(fx.origin, 'rev-list', '--count', `${fx.pr}..${tip}`).trim()).toBe('1')
    expect(g(fx.origin, 'rev-parse', `${tip}^`).trim()).toBe(fx.pr)
    expect(g(fx.origin, 'log', '-1', '--format=%B', tip).trim()).toBe(
      'Make a.ts say fixed\n\nProblem: a.ts said pr\nChange: a.ts says fixed\nTest: tests/fixed.test.ts\n\nFix from the GitHub watch.\n\nCo-Authored-By: Claude <noreply@anthropic.com>'
    )
    expect(g(fx.origin, 'show', `${tip}:src/a.ts`)).toBe('fixed\n')
    expect(g(fx.origin, 'show', `${tip}:tests/fixed.test.ts`)).toBe('test fixed\n')
    expect(readFileSync(join(fx.fake, 'body-pr-comment.md'), 'utf8')).toBe(COMMENT.replace('<SHA>', tip))
    const entry = ledger(fx, 'pr-5')
    expect(entry.fix.pushedHead).toBe(tip)
    expect(entry.verdict).toBe('WAIT CI')
    expect(entry.seenUpdatedAt).toBe('2026-12-21T10:30:00.000Z')
    expect(existsSync(join(fx.root, '.dozer-watch/wt/push-pr-5'))).toBe(false)
    expect(g(fx.root, 'worktree', 'list')).not.toContain('push-pr-5')
    expect(g(fx.root, 'branch', '--list').trim()).not.toContain('push')
    // no force: the call log has no force flag
    expect(calls(fx).some((c) => /force/.test(c))).toBe(false)
    expect(cli(fx, ['wt', 'rm', 'pr-5']).code).toBe(0)
  }, 120_000)

  // Slice 216 (P7, P8): the push carries a lease on the head the fix was made on.
  it('fix push does not recreate a PR branch deleted on origin: exit 13, nothing pushed, no comment, no worktree left', () => {
    const fx = fixture()
    started(fx)
    const hash = hashOf(fx)
    g(fx.origin, 'update-ref', '-d', 'refs/heads/fix/x')
    const r = cli(fx, ['fix', 'push', 'pr-5', '--sha256', hash])
    expect(r.code, r.err).toBe(13)
    expect(r.err).toContain(`github-watch: the branch of pr-5 moved or is gone since ${fx.pr.slice(0, 7)}: nothing pushed`)
    expect(g(fx.root, 'ls-remote', 'origin', 'refs/heads/fix/x').trim()).toBe('')
    expect(calls(fx).filter((c) => c.includes('comment'))).toEqual([])
    expect(existsSync(join(fx.root, '.dozer-watch/wt/push-pr-5'))).toBe(false)
    expect(g(fx.root, 'worktree', 'list')).not.toContain('push-pr-5')
    expect(cli(fx, ['wt', 'rm', 'pr-5']).code).toBe(0)
  }, 120_000)

  it('a failed comment does not undo the push: the output says "comment":"failed"', () => {
    const fx = fixture()
    started(fx)
    const hash = hashOf(fx)
    routes(fx, prRoutes(fx, { more: [{ match: 'pr comment 5', code: 1, err: 'nope' }] }))
    const r = cli(fx, ['fix', 'push', 'pr-5', '--sha256', hash])
    expect(r.code, r.err).toBe(0)
    expect(JSON.parse(r.out).comment).toBe('failed')
    expect(g(fx.origin, 'rev-list', '--count', `${fx.pr}..refs/heads/fix/x`).trim()).toBe('1')
    expect(ledger(fx, 'pr-5').verdict).toBe('WAIT CI')
  }, 120_000)

  it('refuses another hash with 12, a missing or bad fix.md with 1, and a head the author moved with 13, without a write (test 19)', () => {
    const fx = fixture()
    const dir = started(fx)
    const hash = hashOf(fx)
    const before = refs(fx)
    const wrong = cli(fx, ['fix', 'push', 'pr-5', '--sha256', 'c'.repeat(64)])
    expect(wrong.code).toBe(12)
    expect(cli(fx, ['fix', 'push', 'pr-5', '--sha256', 'nothex']).code).toBe(1)
    expect(cli(fx, ['fix', 'push', 'pr-5']).code).toBe(1)
    writeFileSync(join(fx.root, '.dozer-watch/items/pr-5/fix.md'), 'title: only\n')
    expect(cli(fx, ['fix', 'push', 'pr-5', '--sha256', hash]).code).toBe(1)
    writeFileSync(join(fx.root, '.dozer-watch/items/pr-5/fix.md'), NOTE)
    // the author pushed meanwhile
    g(fx.root, 'checkout', '--quiet', 'fix/x')
    writeFileSync(join(fx.root, 'src/b.ts'), 'author\n')
    g(fx.root, 'add', '-A')
    g(fx.root, 'commit', '--quiet', '-m', 'author')
    const moved = g(fx.root, 'rev-parse', 'HEAD').trim()
    g(fx.root, 'push', '--quiet', 'origin', `fix/x`, `${moved}:refs/pull/5/head`)
    g(fx.root, 'checkout', '--quiet', 'main')
    routes(fx, prRoutes(fx, { pr: { headRefOid: moved } }))
    const late = cli(fx, ['fix', 'push', 'pr-5', '--sha256', hash])
    expect(late.code, late.err).toBe(13)
    expect(g(fx.origin, 'rev-parse', 'refs/heads/fix/x').trim()).toBe(moved)
    // nothing was written to origin by the helper: its refs are the ones before, except the author's own two
    const strip = (t: string) => t.split('\n').filter((l) => !l.startsWith('refs/heads/fix/x ') && !l.startsWith('refs/pull/5/head ')).join('\n')
    expect(strip(refs(fx))).toBe(strip(before))
    expect(writes(fx)).toEqual([])
    expect(existsSync(join(fx.root, '.dozer-watch/wt/push-pr-5'))).toBe(false)
    expect(existsSync(dir)).toBe(true)
    expect(cli(fx, ['wt', 'rm', 'pr-5']).code).toBe(0)
  }, 120_000)
})

describe.skipIf(process.platform === 'win32' || !canSandbox)('fix push of an issue (test 20)', () => {
  const RUN = '2026-12-21T10:00:00.000Z'
  const issueRoutes = (fx: Fx, more: Route[] = []): Route[] => [
    ...more,
    { match: 'issue view 7', out: JSON.stringify({ state: 'OPEN', author: { login: 'PunkyGP' }, url: 'https://github.com/waldo1001/x/issues/7' }) },
    { match: 'api repos/{owner}/{repo}/collaborators/PunkyGP/permission', out: 'write\n' },
    { match: 'pr create --base main --head fix/watch-issue-7 --title Fix the issue', out: 'https://github.com/waldo1001/x/pull/12\n' },
    { match: 'pr view 12 --json updatedAt', out: '2026-12-21T11:00:00Z\n' }
  ]

  it('pushes fix/watch-issue-7, opens a PR whose body starts with Fixes #7 and writes both ledger entries; an existing branch is 7', () => {
    const fx = fixture()
    seed(fx, { 'issue-7': { verdict: 'CONFIRMED' } })
    routes(fx, issueRoutes(fx))
    const s = cli(fx, ['fix', 'start', 'issue-7', '--run', RUN])
    expect(s.code, s.err).toBe(0)
    const dir = JSON.parse(s.out).dir as string
    expect(readFileSync(join(dir, 'src/a.ts'), 'utf8')).toBe('main\n')
    expect(state(fx).items['issue-7'].fix).toEqual({ attempts: 1, startHead: fx.main })
    writeFileSync(join(dir, 'src/a.ts'), 'fixed\n')
    writeFileSync(join(dir, 'tests/fixed.test.ts'), 'test fixed\n')
    mkdirSync(join(fx.root, '.dozer-watch/items/issue-7'), { recursive: true })
    writeFileSync(join(fx.root, '.dozer-watch/items/issue-7/fix.md'), 'title: Fix the issue\nproblem: a.ts said main\nchange: a.ts says fixed\ntest: tests/fixed.test.ts\n')
    const d = cli(fx, ['fix', 'diff', 'issue-7'])
    expect(d.code, d.err).toBe(0)
    const hash = /^sha256 ([0-9a-f]{64})$/m.exec(d.err)?.[1] as string
    const r = cli(fx, ['fix', 'push', 'issue-7', '--sha256', hash])
    expect(r.code, r.err).toBe(0)
    const tip = g(fx.origin, 'rev-parse', 'refs/heads/fix/watch-issue-7').trim()
    expect(JSON.parse(r.out)).toEqual({ pushed: tip, pr: 'https://github.com/waldo1001/x/pull/12' })
    expect(g(fx.origin, 'rev-parse', `${tip}^`).trim()).toBe(fx.main)
    const body = readFileSync(join(fx.fake, 'body-pr-create.md'), 'utf8')
    expect(body.startsWith('Fixes #7\n')).toBe(true)
    for (const line of ['- Problem: a.ts said main', '- Change: a.ts says fixed', '- Test: tests/fixed.test.ts', 'Opened by the GitHub watch, reviewed by an independent Opus agent; waldo decides.', '🤖 Generated with [Claude Code](https://claude.com/claude-code)']) {
      expect(body, line).toContain(line)
    }
    const issue = ledger(fx, 'issue-7')
    expect(issue.fixPr).toBe(12)
    expect(issue.fix.pushedHead).toBe(tip)
    const pr = ledger(fx, 'pr-12')
    expect(pr).toEqual({ fixFor: 'issue-7', verdict: 'WAIT CI', seenUpdatedAt: '2026-12-21T11:00:00.000Z' })
    expect(existsSync(join(fx.root, '.dozer-watch/wt/push-issue-7'))).toBe(false)
    // the branch is on origin now: a second push is exit 7, with no write
    const again = cli(fx, ['fix', 'push', 'issue-7', '--sha256', hash])
    expect(again.code).toBe(7)
    expect(cli(fx, ['wt', 'rm', 'issue-7']).code).toBe(0)
  }, 120_000)

  // Decision 2694: git takes the short name `origin/main` for a tag of that name before it looks at the branch.
  it('fix start begins on the branch main, not on a tag named origin/main', () => {
    const fx = fixture()
    tagLikeBranch(fx.root, 'origin/main', fx.pr)
    seed(fx, { 'issue-7': { verdict: 'CONFIRMED' } })
    routes(fx, issueRoutes(fx))
    const s = cli(fx, ['fix', 'start', 'issue-7', '--run', RUN])
    expect(s.code, s.err).toBe(0)
    expect(state(fx).items['issue-7'].fix).toEqual({ attempts: 1, startHead: fx.main })
    expect(readFileSync(join(JSON.parse(s.out).dir as string, 'src/a.ts'), 'utf8')).toBe('main\n')
    expect(cli(fx, ['wt', 'rm', 'issue-7']).code).toBe(0)
  }, 120_000)

  // The source of a fetch is a short name too: `git fetch origin main` takes a tag `main` of origin and leaves the branch main as it was.
  it('fix start fetches the branch main, not a tag named main', () => {
    const fx = fixture()
    writeFileSync(join(fx.root, 'src/a.ts'), 'newer\n')
    g(fx.root, 'commit', '--quiet', '-am', 'newer')
    const newer = g(fx.root, 'rev-parse', 'HEAD').trim()
    g(fx.root, 'push', '--quiet', 'origin', 'main')
    tagMainWhereItWas(fx.root, fx.main)
    seed(fx, { 'issue-7': { verdict: 'CONFIRMED' } })
    routes(fx, issueRoutes(fx))
    const s = cli(fx, ['fix', 'start', 'issue-7', '--run', RUN])
    expect(s.code, s.err).toBe(0)
    expect(state(fx).items['issue-7'].fix).toEqual({ attempts: 1, startHead: newer })
    expect(readFileSync(join(JSON.parse(s.out).dir as string, 'src/a.ts'), 'utf8')).toBe('newer\n')
    expect(cli(fx, ['wt', 'rm', 'issue-7']).code).toBe(0)
  }, 120_000)

  it('refuses an issue that is not CONFIRMED, closed, or by a stranger', () => {
    const fx = fixture()
    seed(fx, { 'issue-7': { verdict: 'TRACED' } })
    routes(fx, issueRoutes(fx))
    expect(cli(fx, ['fix', 'start', 'issue-7', '--run', RUN]).code).toBe(13)
    seed(fx, { 'issue-7': { verdict: 'CONFIRMED' } })
    routes(fx, issueRoutes(fx, [{ match: 'api repos/{owner}/{repo}/collaborators/PunkyGP/permission', out: 'read\n' }]))
    expect(cli(fx, ['fix', 'start', 'issue-7', '--run', RUN]).code).toBe(9)
    routes(fx, issueRoutes(fx, [{ match: 'issue view 7', out: JSON.stringify({ state: 'CLOSED', author: { login: 'PunkyGP' }, url: 'u' }) }]))
    expect(cli(fx, ['fix', 'start', 'issue-7', '--run', RUN]).code).toBe(13)
    expect(checkouts(fx)).toEqual([])
    expect(writes(fx)).toEqual([])
  }, 120_000)
})

describe.skipIf(process.platform === 'win32')('the watch asks GitHub for the labels of an issue (slice 251c, rule 10)', () => {
  const RUN = '2026-12-21T10:00:00.000Z'
  const labels = (...names: string[]) => names.map((name) => ({ name }))

  it('fix start refuses an issue with waits: pr with 13 and makes no checkout', () => {
    const fx = fixture()
    seed(fx, { 'issue-7': { verdict: 'CONFIRMED' } })
    routes(fx, [
      { match: 'issue view 7', out: JSON.stringify({ state: 'OPEN', author: { login: 'PunkyGP' }, url: 'u', labels: labels('bug', 'waits: pr') }) },
      { match: 'api repos/{owner}/{repo}/collaborators/PunkyGP/permission', out: 'write\n' }
    ])
    const r = cli(fx, ['fix', 'start', 'issue-7', '--run', RUN])
    expect(r.code, r.err).toBe(13)
    expect(r.err).toContain('an open pull request covers it (label waits: pr)')
    expect(calls(fx)).toContain('issue view 7 --json state,author,url,labels')
    expect(checkouts(fx)).toEqual([])
    expect(writes(fx)).toEqual([])
  })

  it('scan asks for labels last, for the list and for the recheck of an issue, and skips what Neo has', () => {
    const fx = fixture()
    const now = new Date().toISOString()
    // issue-7 is in the list; issue-8 is only in the ledger, without a `seenUpdatedAt`, so it is read again.
    seed(fx, { 'issue-8': { verdict: 'CONFIRMED' } })
    const issue = (number: number, ...names: string[]) => ({ number, title: 't', url: 'u', author: { login: 'Delbast' }, updatedAt: now, labels: labels(...names) })
    routes(fx, [
      { match: 'issue list', out: JSON.stringify([issue(7, 'waits: pr')]) },
      { match: 'pr list', out: '[]' },
      { match: 'api user --jq .login', out: 'waldo1001\n' },
      { match: 'issue view 8', out: JSON.stringify({ ...issue(8, 'waits: reporter'), state: 'OPEN' }) }
    ])
    const r = cli(fx, ['scan'])
    expect(r.code, r.err).toBe(0)
    const out = JSON.parse(r.out)
    expect(out.items).toEqual([])
    expect(out.skipped).toEqual([
      { name: 'issue-7', why: 'Neo has it (label waits: pr)' },
      { name: 'issue-8', why: 'Neo has it (label waits: reporter)' }
    ])
    expect(calls(fx).find((c) => c.startsWith('issue list '))).toMatch(/ --json number,title,url,author,updatedAt,labels$/)
    expect(calls(fx)).toContain('issue view 8 --json number,title,url,author,updatedAt,state,labels')
  })
})

describe('the watch skill on waits: labels (slice 251c, rule 10)', () => {
  const skill = (name: string): string => readFileSync(resolve(__dirname, '../.claude/skills/github-watch', name), 'utf8').replace(/\s+/g, ' ')

  it('says that a skipped issue with a waits: label is Neo\'s, and that waits: pr is exit 13 of fix start', () => {
    expect(skill('SKILL.md')).toContain('`skipped` explains the rest (an issue with a label `waits: ...` is Neo\'s, decision 2740).')
    expect(skill('fix-flow.md')).toContain('An issue with the label `waits: pr` is exit 13 too: an open pull request covers it (decision 2739). On exit 13 or 9: no fix;')
  })
})

describe.skipIf(process.platform === 'win32')('approve check (test 25)', () => {
  const view = (fx: Fx, over: Record<string, unknown> = {}) => [{ match: 'pr view 5', out: prView(fx, over) }]

  it('prints the head when it is the judged one', () => {
    const fx = fixture()
    seed(fx, { 'pr-5': { verdict: 'LAND', judgedHead: fx.pr } })
    routes(fx, view(fx))
    const r = cli(fx, ['approve', 'check', 'pr-5'])
    expect(r.code, r.err).toBe(0)
    expect(JSON.parse(r.out)).toEqual({ head: fx.pr })
    expect(writes(fx)).toEqual([])
  })

  it('exits 13 with "pushed after the verdict" when the head moved, and with the other reasons; it writes nothing', () => {
    const fx = fixture()
    seed(fx, { 'pr-5': { verdict: 'LAND', judgedHead: fx.pr } })
    routes(fx, view(fx, { headRefOid: OTHER }))
    const moved = cli(fx, ['approve', 'check', 'pr-5'])
    expect(moved.code).toBe(13)
    expect(moved.err).toContain(`pushed after the verdict: judged ${fx.pr}, head ${OTHER}`)
    routes(fx, view(fx, { baseRefName: 'spec-1' }))
    expect(cli(fx, ['approve', 'check', 'pr-5']).err).toContain('the base is spec-1, not main')
    routes(fx, view(fx, { state: 'MERGED' }))
    expect(cli(fx, ['approve', 'check', 'pr-5']).err).toContain('the PR is not open (MERGED)')
    routes(fx, view(fx))
    seed(fx, { 'pr-5': { verdict: 'READY', judgedHead: fx.pr } })
    expect(cli(fx, ['approve', 'check', 'pr-5']).err).toContain('the verdict is READY, not LAND')
    expect(cli(fx, ['approve', 'check', 'issue-5']).code).toBe(1)
    expect(cli(fx, ['approve', 'nope', 'pr-5']).code).toBe(1)
    expect(writes(fx)).toEqual([])
    expect(calls(fx).every((c) => c.startsWith('pr view 5 --json'))).toBe(true)
  })
})

describe.skipIf(process.platform === 'win32')('item archive-verdict (rule 15b)', () => {
  const RUN = '2026-12-21T10:00:00.000Z'
  const dir = (fx: Fx) => join(fx.root, '.dozer-watch/items/pr-5')

  it('renames an old verdict.md to verdict-<doneAt>.md with the colons replaced, never overwrites, adds -2 and -3, and deletes nothing', () => {
    const fx = fixture()
    mkdirSync(dir(fx), { recursive: true })
    writeFileSync(join(dir(fx), 'verdict.md'), 'LAND | one\n')
    writeFileSync(join(dir(fx), 'analysis.md'), 'kept\n')
    const r = cli(fx, ['item', 'archive-verdict', 'pr-5', '--run', RUN])
    expect(r.code, r.err).toBe(0)
    expect(r.out.trim()).toBe('verdict-2026-12-21T10-00-00.000Z.md')
    expect(existsSync(join(dir(fx), 'verdict.md'))).toBe(false)
    expect(readFileSync(join(dir(fx), 'verdict-2026-12-21T10-00-00.000Z.md'), 'utf8')).toBe('LAND | one\n')
    expect(readFileSync(join(dir(fx), 'analysis.md'), 'utf8')).toBe('kept\n')
    writeFileSync(join(dir(fx), 'verdict.md'), 'FIX | two\n')
    expect(cli(fx, ['item', 'archive-verdict', 'pr-5', '--run', RUN]).out.trim()).toBe('verdict-2026-12-21T10-00-00.000Z-2.md')
    writeFileSync(join(dir(fx), 'verdict.md'), 'FIX | three\n')
    expect(cli(fx, ['item', 'archive-verdict', 'pr-5', '--run', RUN]).out.trim()).toBe('verdict-2026-12-21T10-00-00.000Z-3.md')
    expect(readFileSync(join(dir(fx), 'verdict-2026-12-21T10-00-00.000Z.md'), 'utf8')).toBe('LAND | one\n')
    expect(readFileSync(join(dir(fx), 'verdict-2026-12-21T10-00-00.000Z-2.md'), 'utf8')).toBe('FIX | two\n')
  })

  it('says none when there is no verdict.md, and refuses a bad name, a missing --run and a verdict.md that is a link', () => {
    const fx = fixture()
    expect(cli(fx, ['item', 'archive-verdict', 'pr-5', '--run', RUN]).out.trim()).toBe('none')
    mkdirSync(dir(fx), { recursive: true })
    expect(cli(fx, ['item', 'archive-verdict', 'pr-5', '--run', RUN]).out.trim()).toBe('none')
    expect(cli(fx, ['item', 'archive-verdict', 'pr-5']).code).toBe(1)
    expect(cli(fx, ['item', 'archive-verdict', '../x', '--run', RUN]).code).toBe(1)
    expect(cli(fx, ['item', 'nope', 'pr-5', '--run', RUN]).code).toBe(1)
    writeFileSync(join(fx.top, 'elsewhere.md'), 'x')
    execFileSync('ln', ['-s', join(fx.top, 'elsewhere.md'), join(dir(fx), 'verdict.md')])
    expect(cli(fx, ['item', 'archive-verdict', 'pr-5', '--run', RUN]).code).toBe(5)
  })
})

// keeps the unused-import linter quiet for helpers some tests do not use on every platform
void appendFileSync

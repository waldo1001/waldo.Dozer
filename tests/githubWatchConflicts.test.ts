import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  CONFLICT_RULE_FILES,
  CONFLICT_RUN_CAP,
  carryOver,
  conflictCandidates,
  countMergeRun,
  emptyState,
  lockNpmRefusal,
  mergeRunsLeft,
  parseState,
  resolveTableConflict,
  type LedgerEntry,
  type WatchState
} from '../scripts/lib/githubWatch.mjs'
import { rmGitTree } from './fakes/rmGitTree'
import { tagLikeBranch, tagMainWhereItWas } from './fakes/tagLikeBranch'

// Slice 208b: the watch merges main into a conflicting trusted PR (decisions 2320-2330): the pure rules run everywhere; the CLI tests use a temp
// repo with a bare origin (`refs/pull/<n>/head` set on it) and a fake gh that logs its calls and answers from a routes file, as the other watch tests do.
// The CLI tests do not run on Windows (the helper's git config paths are /dev/null); the npm case needs the macOS sandbox.

const SCRIPT = resolve(__dirname, '../scripts/github-watch.mjs')
const RUN = '2026-12-22T10:00:00.000Z'
const HEAD = 'a'.repeat(40)
const OTHER = 'b'.repeat(40)
const MAIN = 'd'.repeat(40)
const MAIN2 = 'e'.repeat(40)
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmGitTree(d)
})

const canSandbox = process.platform === 'darwin' && spawnSync('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)', '/usr/bin/true']).status === 0
// Slice 235: the helper rebuilds package-lock.json only with npm 11 or newer; with an older npm on PATH the rebuild test skips (CI has Node 24 and runs it).
const npmRebuilds = canSandbox && lockNpmRefusal(spawnSync('npm', ['--version'], { encoding: 'utf8' }).stdout ?? '') === null

// ---------------------------------------------------------------- the pure rules

const marked = (ours: string[], theirs: string[]) => ['<<<<<<< HEAD', ...ours, '=======', ...theirs, '>>>>>>> origin/main'].join('\n')
const row = (n: number | string, text = 'x') => `| ${n} | ${text} | why | waldo |`

describe('resolveTableConflict (rule 6.4, decision 2322)', () => {
  it('DECISIONS.md: both sides appended after 2278 -> the rows of both, sorted by decision number, no markers', () => {
    const text = ['# Decisions', '', '| # | What | Why | Who |', '|---|---|---|---|', row(2277), row(2278), marked([row(2279, 'ours'), row(2280, 'ours')], [row(2293, 'main'), row(2294, 'main')]), ''].join('\n')
    const out = resolveTableConflict('DECISIONS.md', text)
    expect(out).toBe(['# Decisions', '', '| # | What | Why | Who |', '|---|---|---|---|', row(2277), row(2278), row(2279, 'ours'), row(2280, 'ours'), row(2293, 'main'), row(2294, 'main'), ''].join('\n'))
    expect(out).not.toMatch(/[<=>]{7}/)
  })

  it('DECISIONS.md: interleaved keys are sorted numerically, not as text (2300 after 999)', () => {
    const out = resolveTableConflict('DECISIONS.md', marked([row(2300)], [row(999), row(2299)]))
    expect(out.split('\n').map((l) => l.split(' ')[1])).toEqual(['999', '2299', '2300'])
  })

  it('STATUS.md: rows 199a and 199b against 204 and 206a come out sorted by part id', () => {
    const r = (id: string) => `| ${id} Name of ${id} | todo | notes |`
    const out = resolveTableConflict('docs/slices/STATUS.md', ['| Slice | State | Notes |', '|---|---|---|', marked([r('204'), r('206a')], [r('199b'), r('199a')]), ''].join('\n'))
    expect(out.split('\n').slice(2, 6)).toEqual([r('199a'), r('199b'), r('204'), r('206a')])
  })

  it('README.md: [199 against [204 sorted by the slice number of the second cell', () => {
    const r = (n: string) => `| 9 | [${n} Name](${n}-name.md) | 190 | \`src/${n}/**\` |`
    const out = resolveTableConflict('docs/slices/README.md', marked([r('204')], [r('199')]))
    expect(out.split('\n')).toEqual([r('199'), r('204')])
  })

  it('keeps the text around a hunk and resolves every hunk of the file', () => {
    const text = [row(1), marked([row(3)], [row(2)]), row(4), marked([row(6)], [row(5)]), row(7)].join('\n')
    expect(resolveTableConflict('DECISIONS.md', text).split('\n').map((l) => l.split(' ')[1])).toEqual(['1', '2', '3', '4', '5', '6', '7'])
  })

  it('the same row on both sides is kept once; one side empty keeps the other', () => {
    expect(resolveTableConflict('DECISIONS.md', marked([row(5, 'same')], [row(5, 'same')]))).toBe(row(5, 'same'))
    expect(resolveTableConflict('DECISIONS.md', marked([], [row(5)]))).toBe(row(5))
  })

  it('throws "a conflict the rule does not resolve" for the same key with different text, a prose line, a row without a key, or broken markers', () => {
    const bad = /DECISIONS\.md: a conflict the rule does not resolve/
    expect(() => resolveTableConflict('DECISIONS.md', marked([row(2300, 'ours')], [row(2300, 'main')]))).toThrow(bad)
    expect(() => resolveTableConflict('DECISIONS.md', marked([row(2300), 'Some prose.'], [row(2301)]))).toThrow(bad)
    expect(() => resolveTableConflict('DECISIONS.md', marked([''], [row(2301)]))).toThrow(bad)
    expect(() => resolveTableConflict('DECISIONS.md', marked(['| not a number | x |'], [row(2301)]))).toThrow(bad)
    expect(() => resolveTableConflict('DECISIONS.md', ['<<<<<<< HEAD', row(2300), '=======', row(2301)].join('\n'))).toThrow(bad)
    expect(() => resolveTableConflict('docs/slices/STATUS.md', marked(['| 204 a | todo |'], ['| 204 a | done |']))).toThrow(/STATUS\.md: a conflict the rule does not resolve/)
  })

  it('ignores a diff3 base section', () => {
    const text = ['<<<<<<< HEAD', row(2279), '||||||| base', row(2278, 'old'), '=======', row(2293), '>>>>>>> origin/main'].join('\n')
    expect(resolveTableConflict('DECISIONS.md', text)).toBe([row(2279), row(2293)].join('\n'))
  })
})

describe('conflictCandidates (rule 4, decisions 2326, 2327, 2329)', () => {
  const pr = (number: number, over: Record<string, unknown> = {}) => ({
    number,
    author: { login: 'PunkyGP' },
    baseRefName: 'main',
    isDraft: false,
    isCrossRepository: false,
    headRefName: `fix/b${number}`,
    headRefOid: HEAD,
    mergeStateStatus: 'DIRTY',
    ...over
  })
  const trusted = (login: string) => login === 'PunkyGP' || login === 'app/github-actions'

  it('takes only the plain DIRTY trusted PR of base main; the one the watch already merged for is skipped, oldest number first', () => {
    const state: WatchState = { ...emptyState(), items: { 'pr-9': { mainMerge: { from: OTHER, to: HEAD, main: MAIN } } } }
    const rows = [
      pr(9),
      pr(8, { isDraft: true }),
      pr(7, { isCrossRepository: true }),
      pr(6, { baseRefName: 'spec-199' }),
      pr(5, { author: { login: 'stranger' } }),
      pr(4, { mergeStateStatus: 'CLEAN' }),
      pr(3, { headRefName: '-rf' }),
      pr(2, { author: { login: 'app/github-actions' }, headRefName: 'agents/codex-1' }),
      pr(10, { author: { login: 'app/github-actions' }, headRefName: 'agents/claude-1' }),
      pr(1)
    ]
    expect(conflictCandidates(rows as never, state, trusted, MAIN)).toEqual({ candidates: [1, 2], skipped: [{ pr: 9, why: 'still conflicting after the watch merged main' }] })
  })

  it('a PR whose mainMerge is for an older head is a candidate again', () => {
    const state: WatchState = { ...emptyState(), items: { 'pr-9': { mainMerge: { from: OTHER, to: OTHER } } } }
    expect(conflictCandidates([pr(9)] as never, state, trusted, MAIN).candidates).toEqual([9])
  })

  // Slice 216 (P1): a PR still at the watch's own merge is skipped only while main is the sha it merged.
  it('a PR still at the watch\'s merge is a candidate again once main moved, or when no main was recorded', () => {
    const moved: WatchState = { ...emptyState(), items: { 'pr-9': { mainMerge: { from: OTHER, to: HEAD, main: MAIN } } } }
    expect(conflictCandidates([pr(9)] as never, moved, trusted, MAIN2)).toEqual({ candidates: [9], skipped: [] })
    const old: WatchState = { ...emptyState(), items: { 'pr-9': { mainMerge: { from: OTHER, to: HEAD } } } }
    expect(conflictCandidates([pr(9)] as never, old, trusted, MAIN)).toEqual({ candidates: [9], skipped: [] })
  })
})

describe('carryOver, the run counter and the ledger key (rules 5 and 7)', () => {
  const entry: LedgerEntry = { verdict: 'LAND', judgedHead: HEAD, seenUpdatedAt: '2026-12-22T09:00:00.000Z' }

  it('moves judgedHead to the new head only when it was the old head and the files are ok; mainMerge is always set', () => {
    const merge = { from: HEAD, to: OTHER, main: MAIN }
    expect(carryOver(entry, HEAD, OTHER, true, MAIN)).toEqual({ ...entry, judgedHead: OTHER, mainMerge: merge })
    expect(carryOver(entry, HEAD, OTHER, false, MAIN)).toEqual({ ...entry, mainMerge: merge })
    expect(carryOver({ ...entry, judgedHead: 'c'.repeat(40) }, HEAD, OTHER, true, MAIN).judgedHead).toBe('c'.repeat(40))
    expect(carryOver({}, HEAD, OTHER, true, MAIN)).toEqual({ mainMerge: merge })
  })

  it('counts merges per run, keeps the 20 newest runs and leaves CONFLICT_RUN_CAP minus the count', () => {
    expect(CONFLICT_RUN_CAP).toBe(5)
    let s = emptyState()
    expect(mergeRunsLeft(s, RUN)).toBe(5)
    for (let i = 0; i < 5; i++) s = countMergeRun(s, RUN)
    expect(s.mergeRuns).toEqual({ [RUN]: 5 })
    expect(mergeRunsLeft(s, RUN)).toBe(0)
    expect(mergeRunsLeft(s, '2026-12-22T11:00:00.000Z')).toBe(5)
    for (let i = 0; i < 25; i++) s = countMergeRun(s, `2027-01-${String(i + 1).padStart(2, '0')}T00:00:00.000Z`)
    expect(Object.keys(s.mergeRuns ?? {})).toHaveLength(20)
    expect(mergeRunsLeft(countMergeRun(emptyState(), '__proto__'), 'constructor')).toBe(5)
  })

  it('parseState keeps mergeRuns that are counts and mainMerge only with two 40-hex shas', () => {
    const s = parseState(
      JSON.stringify({
        version: 1,
        watermark: null,
        mergeRuns: { [RUN]: 2, bad: 'x', zero: 0 },
        items: {
          'pr-1': { verdict: 'LAND', mainMerge: { from: HEAD, to: OTHER } },
          'pr-2': { mainMerge: { from: HEAD, to: 'short' } },
          'pr-3': { mainMerge: 'x' },
          'pr-4': { mainMerge: { from: HEAD } },
          'pr-5': { mainMerge: { from: HEAD, to: OTHER, main: MAIN } },
          'pr-6': { mainMerge: { from: HEAD, to: OTHER, main: 'short' } }
        }
      })
    )
    expect(s.mergeRuns).toEqual({ [RUN]: 2 })
    expect(s.items['pr-1']).toEqual({ verdict: 'LAND', mainMerge: { from: HEAD, to: OTHER } })
    expect(s.items['pr-2']).toEqual({})
    expect(s.items['pr-3']).toEqual({})
    expect(s.items['pr-4']).toEqual({})
    expect(s.items['pr-5']).toEqual({ mainMerge: { from: HEAD, to: OTHER, main: MAIN } })
    expect(s.items['pr-6']).toEqual({ mainMerge: { from: HEAD, to: OTHER } })
    expect(parseState('{"version":1,"items":{}}').mergeRuns).toEqual({})
  })

  it('CONFLICT_RULE_FILES is the four files of decision 2322', () => {
    expect(CONFLICT_RULE_FILES).toEqual(['DECISIONS.md', 'docs/slices/STATUS.md', 'docs/slices/README.md', 'package-lock.json'])
  })
})

// ---------------------------------------------------------------- the CLI

const GIT_ENV = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t', GIT_CONFIG_NOSYSTEM: '1' }

function g(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } })
}

// The first route whose `match` starts the call (arguments joined by a space) wins; a `-F body=@file` argument is copied to review-body.md.
// A route with `git` runs that git command first: what somebody else does on origin meanwhile.
const FAKE_GH = `import { execFileSync } from 'node:child_process'
import { appendFileSync, copyFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
const a = process.argv.slice(2)
const dir = process.env.FAKE
const line = a.join(' ')
appendFileSync(join(dir, 'calls.log'), line + '\\n')
const body = a.find((x) => x.startsWith('body=@'))
if (body) copyFileSync(body.slice(6), join(dir, 'review-body.md'))
const routes = JSON.parse(readFileSync(join(dir, 'routes.json'), 'utf8'))
const r = routes.find((x) => line.startsWith(x.match))
if (!r) { process.stderr.write('unexpected gh ' + line + '\\n'); process.exit(9) }
if (r.git) execFileSync('git', r.git)
if (r.err) process.stderr.write(r.err + '\\n')
process.stdout.write(r.out ?? '')
process.exit(r.code ?? 0)
`

const DECISIONS_BASE = ['# Decisions', '', '| # | What | Why | Who |', '|---|---|---|---|', row(2277), row(2278), ''].join('\n')
const OLD_TS = Array.from({ length: 20 }, (_, i) => `export const line${i + 1} = ${i + 1}`).join('\n') + '\n'
const LOCK = (version: string) =>
  JSON.stringify({ name: 'fx', version, lockfileVersion: 3, requires: true, packages: { '': { name: 'fx', version } } }, null, 2) + '\n'

function fixture() {
  const top = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-watch-')))
  dirs.push(top)
  const origin = join(top, 'origin.git')
  const root = join(top, 'repo')
  const work = join(top, 'work')
  const fake = join(top, 'fake')
  mkdirSync(fake)
  g(top, 'init', '--quiet', '--bare', '-b', 'main', origin)
  g(top, 'init', '--quiet', '-b', 'main', work)
  g(work, 'remote', 'add', 'origin', origin)
  mkdirSync(join(work, 'docs/slices'), { recursive: true })
  mkdirSync(join(work, 'src'), { recursive: true })
  writeFileSync(join(work, 'DECISIONS.md'), DECISIONS_BASE)
  writeFileSync(join(work, 'docs/slices/STATUS.md'), '| Slice | State | Notes |\n|---|---|---|\n| 10 Seed | done | x |\n')
  writeFileSync(join(work, 'src/a.ts'), 'one\n')
  writeFileSync(join(work, 'src/old.ts'), OLD_TS)
  writeFileSync(join(work, 'package.json'), JSON.stringify({ name: 'fx', version: '1.0.0' }) + '\n')
  writeFileSync(join(work, 'package-lock.json'), LOCK('1.0.0'))
  g(work, 'add', '.')
  g(work, 'commit', '--quiet', '-m', 'base')
  g(work, 'push', '--quiet', 'origin', 'main')
  g(top, 'clone', '--quiet', origin, root)
  writeFileSync(join(fake, 'gh.mjs'), FAKE_GH)
  writeFileSync(join(fake, 'routes.json'), '[]')
  return { top, origin, root, work, fake }
}
type Fx = ReturnType<typeof fixture>
type Route = { match: string; out?: string; code?: number; err?: string; git?: string[] }
const routes = (fx: Fx, list: Route[]) => writeFileSync(join(fx.fake, 'routes.json'), JSON.stringify(list))

function cli(fx: Fx, args: string[], extra: Record<string, string> = {}) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...GIT_ENV, ELECTRON_RUN_AS_NODE: '1', DOZER_WATCH_ROOT: fx.root, DOZER_WATCH_GH: join(fx.fake, 'gh.mjs'), DOZER_WATCH_SCRATCH: join(fx.top, 'scratch'), DOZER_WATCH_RETRY_MS: '10', FAKE: fx.fake, ...extra }
  })
  return { code: r.status, out: r.stdout, err: r.stderr }
}
const calls = (fx: Fx) => (existsSync(join(fx.fake, 'calls.log')) ? readFileSync(join(fx.fake, 'calls.log'), 'utf8').trim().split('\n').filter(Boolean) : [])
const ledger = (fx: Fx, name: string) => JSON.parse(cli(fx, ['ledger', 'get', name]).out)
const state = (fx: Fx) => (existsSync(join(fx.root, '.dozer-watch/state.json')) ? JSON.parse(readFileSync(join(fx.root, '.dozer-watch/state.json'), 'utf8')) : {})
const setLedger = (fx: Fx, items: Record<string, unknown>) => {
  mkdirSync(join(fx.root, '.dozer-watch'), { recursive: true })
  writeFileSync(join(fx.root, '.dozer-watch/state.json'), JSON.stringify({ version: 1, watermark: null, items }))
}

/** Edits the work clone on `branch` (made from the first commit of main when it is new), commits, pushes, and returns the head. */
function commitOn(fx: Fx, branch: string, edit: () => void, message = 'change'): string {
  const exists = g(fx.work, 'branch', '--list', branch).trim() !== ''
  if (branch === 'main') g(fx.work, 'checkout', '--quiet', 'main')
  else if (exists) g(fx.work, 'checkout', '--quiet', branch)
  else g(fx.work, 'checkout', '--quiet', '-b', branch, 'main')
  edit()
  g(fx.work, 'add', '-A')
  g(fx.work, 'commit', '--quiet', '-m', message)
  g(fx.work, 'push', '--quiet', 'origin', `${branch}:${branch}`)
  return g(fx.work, 'rev-parse', 'HEAD').trim()
}
/** A PR on origin: its branch at `head` and refs/pull/<n>/head. */
function pull(fx: Fx, n: number, head: string) {
  g(fx.origin, 'update-ref', `refs/pull/${n}/head`, head)
}
const file = (fx: Fx, name: string, text: string) => writeFileSync(join(fx.work, name), text)
const append = (fx: Fx, name: string, text: string) => writeFileSync(join(fx.work, name), readFileSync(join(fx.work, name), 'utf8') + text)

const prRow = (n: number, head: string, over: Record<string, unknown> = {}) => ({
  number: n,
  author: { login: 'PunkyGP' },
  baseRefName: 'main',
  isDraft: false,
  isCrossRepository: false,
  headRefName: `fix/b${n}`,
  headRefOid: head,
  mergeStateStatus: 'DIRTY',
  ...over
})
const listRoute = (rows: unknown[]): Route => ({ match: 'pr list --state open --limit 200 --json number,author,baseRefName,isDraft,isCrossRepository,headRefName,headRefOid,mergeStateStatus', out: JSON.stringify(rows) })
const baseRoutes = (rows: unknown[], extra: Route[] = []): Route[] => [
  listRoute(rows),
  { match: 'api user --jq .login', out: 'waldo\n' },
  { match: 'api repos/{owner}/{repo}/collaborators/PunkyGP/permission', out: 'write\n' },
  ...extra
]
const conflicts = (fx: Fx, run = RUN) => cli(fx, ['conflicts', '--run', run])
const wtLeft = (fx: Fx) => (existsSync(join(fx.root, '.dozer-watch/wt')) ? readdirSync(join(fx.root, '.dozer-watch/wt')) : [])

describe.skipIf(process.platform === 'win32')('conflicts (rules 4 to 9)', { timeout: 120_000 }, () => {
  it('merges main into a PR whose DECISIONS.md rows conflict: a merge commit (first parent the old head, second main), both rows sorted, the message of the spec, no worktree left', () => {
    const fx = fixture()
    const head = commitOn(fx, 'fix/b5', () => append(fx, 'DECISIONS.md', [row(2279, 'ours'), row(2280, 'ours'), ''].join('\n')))
    pull(fx, 5, head)
    const main = commitOn(fx, 'main', () => append(fx, 'DECISIONS.md', [row(2293, 'main'), row(2294, 'main'), ''].join('\n')))
    routes(fx, baseRoutes([prRow(5, head)]))
    const r = conflicts(fx)
    expect(r.code, r.err).toBe(0)
    const out = JSON.parse(r.out)
    const to = g(fx.origin, 'rev-parse', 'fix/b5').trim()
    expect(out).toEqual({ merged: [{ pr: 5, from: head, to, files: ['DECISIONS.md'], verdict: 'none', approval: 'none' }], refused: [], waiting: [], skipped: [], cleared: [] })
    expect(g(fx.origin, 'rev-parse', 'fix/b5^1').trim()).toBe(head)
    expect(g(fx.origin, 'rev-parse', 'fix/b5^2').trim()).toBe(main)
    expect(g(fx.origin, 'show', 'fix/b5:DECISIONS.md')).toBe([DECISIONS_BASE.trimEnd(), row(2279, 'ours'), row(2280, 'ours'), row(2293, 'main'), row(2294, 'main'), ''].join('\n'))
    expect(g(fx.origin, 'log', '-1', '--format=%B', 'fix/b5').trimEnd()).toBe('Merge main into fix/b5 (GitHub watch)\n\nResolved: DECISIONS.md.')
    expect(wtLeft(fx)).toEqual([])
    expect(g(fx.root, 'worktree', 'list').trim().split('\n')).toHaveLength(1)
    expect(g(fx.root, 'for-each-ref', 'refs/dozer-watch').trim()).toBe('')
    expect(state(fx).mergeRuns).toEqual({ [RUN]: 1 })
    expect(ledger(fx, 'pr-5')).toEqual({ mainMerge: { from: head, to, main } })
    // no force push, no review, no comment: only reads of gh
    expect(calls(fx).filter((c) => /-X POST|pr merge|comment/.test(c))).toEqual([])
  })

  it('refuses a conflict in src/a.ts: origin\'s branch is unchanged, no worktree is left, the counter stays', () => {
    const fx = fixture()
    const head = commitOn(fx, 'fix/b5', () => file(fx, 'src/a.ts', 'pr\n'))
    pull(fx, 5, head)
    commitOn(fx, 'main', () => file(fx, 'src/a.ts', 'main\n'))
    routes(fx, baseRoutes([prRow(5, head)]))
    const r = conflicts(fx)
    expect(r.code, r.err).toBe(0)
    const out = JSON.parse(r.out)
    expect(out.merged).toEqual([])
    expect(out.refused).toEqual([{ pr: 5, files: ['src/a.ts'], why: 'conflicts in a file the watch does not resolve', retry: false }])
    expect(g(fx.origin, 'rev-parse', 'fix/b5').trim()).toBe(head)
    expect(wtLeft(fx)).toEqual([])
    expect(g(fx.root, 'for-each-ref', 'refs/dozer-watch').trim()).toBe('')
    expect(state(fx).mergeRuns ?? {}).toEqual({})
  })

  it('lists only the files the rule does not resolve when a rule file conflicts too, and refuses a table conflict the rule does not resolve', () => {
    const fx = fixture()
    const head = commitOn(fx, 'fix/b5', () => {
      file(fx, 'src/a.ts', 'pr\n')
      append(fx, 'DECISIONS.md', row(2279, 'ours') + '\n')
    })
    pull(fx, 5, head)
    const head6 = commitOn(fx, 'fix/b6', () => append(fx, 'DECISIONS.md', row(2300, 'ours') + '\n'))
    pull(fx, 6, head6)
    commitOn(fx, 'main', () => {
      file(fx, 'src/a.ts', 'main\n')
      append(fx, 'DECISIONS.md', row(2300, 'main') + '\n')
    })
    routes(fx, baseRoutes([prRow(5, head), prRow(6, head6)]))
    const out = JSON.parse(conflicts(fx).out)
    expect(out.refused).toEqual([
      { pr: 5, files: ['src/a.ts'], why: 'conflicts in a file the watch does not resolve', retry: false },
      { pr: 6, files: ['DECISIONS.md'], why: 'DECISIONS.md: a conflict the rule does not resolve', retry: false }
    ])
    expect(g(fx.origin, 'rev-parse', 'fix/b6').trim()).toBe(head6)
  })

  it.skipIf(!npmRebuilds)('a conflict in package-lock.json only: main\'s lock, regenerated by npm in the sandbox (valid JSON, lockfileVersion 3)', () => {
    const fx = fixture()
    const head = commitOn(fx, 'fix/b5', () => file(fx, 'package-lock.json', LOCK('1.0.1')))
    pull(fx, 5, head)
    commitOn(fx, 'main', () => file(fx, 'package-lock.json', LOCK('1.0.2')))
    routes(fx, baseRoutes([prRow(5, head)]))
    const r = conflicts(fx)
    expect(r.code, r.err).toBe(0)
    const out = JSON.parse(r.out)
    expect(out.merged).toHaveLength(1)
    expect(out.merged[0].files).toEqual(['package-lock.json'])
    const lock = JSON.parse(g(fx.origin, 'show', 'fix/b5:package-lock.json'))
    expect(lock.lockfileVersion).toBe(3)
    expect(lock.version).toBe('1.0.0') // regenerated from package.json, not main's 1.0.2 and not the PR's 1.0.1
    expect(g(fx.origin, 'log', '-1', '--format=%B', 'fix/b5').trimEnd()).toBe('Merge main into fix/b5 (GitHub watch)\n\nResolved: package-lock.json.')
    expect(wtLeft(fx)).toEqual([])
  })

  /** A PR whose only conflict is package-lock.json, and `conflicts` run with a folder first on PATH that holds this `npm` and no `node`. */
  function lockConflictWithNpm(script: string) {
    const fx = fixture()
    const head = commitOn(fx, 'fix/b5', () => file(fx, 'package-lock.json', LOCK('1.0.1')))
    pull(fx, 5, head)
    commitOn(fx, 'main', () => file(fx, 'package-lock.json', LOCK('1.0.2')))
    routes(fx, baseRoutes([prRow(5, head)]))
    const bin = join(fx.top, 'bin')
    mkdirSync(bin)
    writeFileSync(join(bin, 'npm'), script)
    chmodSync(join(bin, 'npm'), 0o755)
    return { fx, head, r: cli(fx, ['conflicts', '--run', RUN], { PATH: `${bin}${delimiter}${process.env.PATH}` }) }
  }

  // Slice 235 (decision 2685): npm 10 would push a lock without the libc lines, which the merge gate refuses. The check is after the platform check.
  it.skipIf(process.platform !== 'darwin')('refuses a package-lock.json conflict when the npm on PATH is older than 11: nothing pushed, no worktree left', () => {
    const { fx, head, r } = lockConflictWithNpm('#!/bin/sh\necho 10.9.9\n')
    expect(r.code, r.err).toBe(0)
    const out = JSON.parse(r.out)
    expect(out.merged).toEqual([])
    expect(out.refused).toEqual([{ pr: 5, files: [], why: 'npm 11 or newer is needed to rebuild package-lock.json (found 10.9.9; install Node 24)', retry: false }])
    expect(g(fx.origin, 'rev-parse', 'fix/b5').trim()).toBe(head)
    expect(wtLeft(fx)).toEqual([])
    expect(g(fx.root, 'worktree', 'list').trim().split('\n')).toHaveLength(1)
    expect(state(fx).mergeRuns ?? {}).toEqual({})
  })

  // Review round 1: the npm whose version passed is the one that runs. In the sandbox node's folder comes first on PATH, so a bare `npm` would be node's.
  it.skipIf(!canSandbox)('rebuilds the lock with the very npm it asked for the version, not the one beside node: this one fails, so the PR is refused', () => {
    const { fx, head, r } = lockConflictWithNpm('#!/bin/sh\nif [ "$1" = --version ]; then echo 11.0.0; else echo "fake npm ran: $1" >&2; exit 1; fi\n')
    expect(r.code, r.err).toBe(0)
    const out = JSON.parse(r.out)
    expect(out.merged).toEqual([])
    expect(out.refused).toEqual([{ pr: 5, files: ['package-lock.json'], why: 'npm could not regenerate package-lock.json', retry: false }])
    expect(r.err).toContain('fake npm ran: install')
    expect(g(fx.origin, 'rev-parse', 'fix/b5').trim()).toBe(head)
    expect(wtLeft(fx)).toEqual([])
    expect(g(fx.root, 'worktree', 'list').trim().split('\n')).toHaveLength(1)
  })

  it('carries the verdict and waldo\'s approval to the new head: the ledger judgedHead moves, one APPROVE review is posted on the new head, with its body', () => {
    const fx = fixture()
    const head = commitOn(fx, 'fix/b5', () => append(fx, 'DECISIONS.md', row(2279, 'ours') + '\n'))
    pull(fx, 5, head)
    commitOn(fx, 'main', () => append(fx, 'DECISIONS.md', row(2293, 'main') + '\n'))
    setLedger(fx, { 'pr-5': { verdict: 'LAND', judgedHead: head, seenUpdatedAt: '2026-12-22T09:00:00.000Z' } })
    routes(
      fx,
      baseRoutes([prRow(5, head)], [
        { match: 'api repos/{owner}/{repo}/pulls/5/reviews --paginate', out: JSON.stringify([{ user: { login: 'waldo' }, state: 'APPROVED', commit_id: head, submitted_at: '2026-12-22T09:30:00Z' }]) },
        { match: 'api repos/{owner}/{repo}/pulls/5/reviews -X POST', out: '{}' },
        { match: 'pr view 5 --json updatedAt', out: '2026-12-22T10:05:00Z\n' }
      ])
    )
    const r = conflicts(fx)
    expect(r.code, r.err).toBe(0)
    const out = JSON.parse(r.out)
    const to = g(fx.origin, 'rev-parse', 'fix/b5').trim()
    expect(out.merged).toEqual([{ pr: 5, from: head, to, files: ['DECISIONS.md'], verdict: 'carried', approval: 'carried' }])
    expect(ledger(fx, 'pr-5')).toEqual({ verdict: 'LAND', judgedHead: to, seenUpdatedAt: '2026-12-22T10:05:00.000Z', mainMerge: { from: head, to, main: g(fx.origin, 'rev-parse', 'main').trim() } })
    const posts = calls(fx).filter((c) => c.includes('-X POST'))
    expect(posts).toHaveLength(1)
    expect(posts[0]).toMatch(new RegExp(`^api repos/\\{owner\\}/\\{repo\\}/pulls/5/reviews -X POST -f event=APPROVE -f commit_id=${to} -F body=@\\S+$`))
    expect(readFileSync(join(fx.fake, 'review-body.md'), 'utf8')).toBe(
      `**Dozer triage** (automatic, by the GitHub watch)\n\nApproved again on ${to.slice(0, 7)}: the approved ${head.slice(0, 7)} plus a merge of main (DECISIONS.md). The diff against main still touches only this PR's files.\n\n<!-- dozer-watch -->\n`
    )
  })

  it('carries only the verdict when waldo did not approve the old head, and nothing when the verdict was judged on another commit', () => {
    const fx = fixture()
    const head = commitOn(fx, 'fix/b5', () => append(fx, 'DECISIONS.md', row(2279, 'ours') + '\n'))
    pull(fx, 5, head)
    const head6 = commitOn(fx, 'fix/b6', () => append(fx, 'DECISIONS.md', row(2280, 'ours') + '\n'))
    pull(fx, 6, head6)
    commitOn(fx, 'main', () => append(fx, 'DECISIONS.md', row(2293, 'main') + '\n'))
    setLedger(fx, { 'pr-5': { verdict: 'READY', judgedHead: head }, 'pr-6': { verdict: 'LAND', judgedHead: OTHER } })
    routes(
      fx,
      baseRoutes([prRow(5, head), prRow(6, head6)], [
        { match: 'api repos/{owner}/{repo}/pulls/5/reviews --paginate', out: '[]' },
        { match: 'api repos/{owner}/{repo}/pulls/6/reviews --paginate', out: JSON.stringify([{ user: { login: 'waldo' }, state: 'APPROVED', commit_id: OTHER, submitted_at: '2026-12-22T09:30:00Z' }]) }
      ])
    )
    const out = JSON.parse(conflicts(fx).out)
    expect(out.merged.map((m: { pr: number; verdict: string; approval: string }) => [m.pr, m.verdict, m.approval])).toEqual([
      [5, 'carried', 'none'],
      [6, 'none', 'none']
    ])
    expect(ledger(fx, 'pr-6').judgedHead).toBe(OTHER)
    expect(calls(fx).filter((c) => c.includes('-X POST'))).toEqual([])
  })

  it('carries nothing when the merge leaves a file in the PR diff that its own diff never had (main renamed a file the PR changed)', () => {
    const fx = fixture()
    const head = commitOn(fx, 'fix/b5', () => {
      file(fx, 'src/old.ts', OLD_TS.replace('line10 = 10', 'line10 = 100'))
      append(fx, 'DECISIONS.md', row(2279, 'ours') + '\n')
    })
    pull(fx, 5, head)
    commitOn(fx, 'main', () => {
      g(fx.work, 'mv', 'src/old.ts', 'src/new.ts')
      append(fx, 'DECISIONS.md', row(2293, 'main') + '\n')
    })
    setLedger(fx, { 'pr-5': { verdict: 'LAND', judgedHead: head } })
    routes(
      fx,
      baseRoutes([prRow(5, head)], [{ match: 'api repos/{owner}/{repo}/pulls/5/reviews --paginate', out: JSON.stringify([{ user: { login: 'waldo' }, state: 'APPROVED', commit_id: head, submitted_at: '2026-12-22T09:30:00Z' }]) }])
    )
    const r = conflicts(fx)
    expect(r.code, r.err).toBe(0)
    const out = JSON.parse(r.out)
    // the rename followed: the PR's change now sits in src/new.ts, a file the PR's own diff never had
    expect(g(fx.origin, 'show', 'fix/b5:src/new.ts')).toContain('line10 = 100')
    expect(out.merged).toHaveLength(1)
    expect(out.merged[0].verdict).toBe('none')
    expect(out.merged[0].approval).toBe('none')
    expect(calls(fx).filter((c) => c.includes('-X POST'))).toEqual([])
    expect(ledger(fx, 'pr-5').judgedHead).toBe(head)
    expect(ledger(fx, 'pr-5').mainMerge).toEqual({ from: head, to: g(fx.origin, 'rev-parse', 'fix/b5').trim(), main: g(fx.origin, 'rev-parse', 'main').trim() })
  })

  it('a branch that moved on origin after the watch read the PR head is refused ("the branch moved"), nothing is pushed, the cap counter stays', () => {
    const fx = fixture()
    const head = commitOn(fx, 'fix/b5', () => append(fx, 'DECISIONS.md', row(2279, 'ours') + '\n'))
    pull(fx, 5, head)
    // the author pushed once more: the branch is ahead of refs/pull/5/head, which is what the watch fetched
    const moved = commitOn(fx, 'fix/b5', () => file(fx, 'src/extra.ts', 'x\n'), 'author pushes again')
    commitOn(fx, 'main', () => append(fx, 'DECISIONS.md', row(2293, 'main') + '\n'))
    routes(fx, baseRoutes([prRow(5, head)]))
    const r = conflicts(fx)
    expect(r.code, r.err).toBe(0)
    const out = JSON.parse(r.out)
    expect(out.merged).toEqual([])
    expect(out.refused).toEqual([{ pr: 5, files: [], why: 'the branch moved; the next run tries again', retry: true }])
    expect(g(fx.origin, 'rev-parse', 'fix/b5').trim()).toBe(moved)
    expect(state(fx).mergeRuns ?? {}).toEqual({})
    expect(wtLeft(fx)).toEqual([])
  })

  it('refuses when the PR head changed between the list and the fetch ("the head moved while the watch read it")', () => {
    const fx = fixture()
    const head = commitOn(fx, 'fix/b5', () => append(fx, 'DECISIONS.md', row(2279, 'ours') + '\n'))
    pull(fx, 5, head)
    commitOn(fx, 'main', () => append(fx, 'DECISIONS.md', row(2293, 'main') + '\n'))
    routes(fx, baseRoutes([prRow(5, OTHER)]))
    const out = JSON.parse(conflicts(fx).out)
    expect(out.refused).toEqual([{ pr: 5, files: [], why: 'the head moved while the watch read it', retry: true }])
    expect(g(fx.origin, 'rev-parse', 'fix/b5').trim()).toBe(head)
    expect(g(fx.root, 'for-each-ref', 'refs/dozer-watch').trim()).toBe('')
  })

  it('6 conflicting PRs: 5 are merged (oldest first), the 6th waits; mergeRuns of the run is 5', () => {
    const fx = fixture()
    const heads: string[] = []
    for (let n = 1; n <= 6; n++) {
      const head = commitOn(fx, `fix/b${n}`, () => append(fx, 'DECISIONS.md', row(2300 + n, 'ours') + '\n'))
      pull(fx, n, head)
      heads.push(head)
      g(fx.work, 'checkout', '--quiet', 'main')
    }
    commitOn(fx, 'main', () => append(fx, 'DECISIONS.md', row(2293, 'main') + '\n'))
    routes(fx, baseRoutes(heads.map((h, i) => prRow(i + 1, h)).reverse()))
    const r = conflicts(fx)
    expect(r.code, r.err).toBe(0)
    const out = JSON.parse(r.out)
    expect(out.merged.map((m: { pr: number }) => m.pr)).toEqual([1, 2, 3, 4, 5])
    expect(out.waiting).toEqual([6])
    expect(state(fx).mergeRuns).toEqual({ [RUN]: 5 })
    expect(g(fx.origin, 'rev-parse', 'fix/b6').trim()).toBe(heads[5])
    // a second call in the same run merges nothing more
    const again = JSON.parse(conflicts(fx).out)
    expect(again.merged).toEqual([])
  })

  it('does not merge again while main is unchanged for a head the watch produced that is still DIRTY: skipped, no loop', () => {
    const fx = fixture()
    const head = commitOn(fx, 'fix/b5', () => append(fx, 'DECISIONS.md', row(2279, 'ours') + '\n'))
    pull(fx, 5, head)
    commitOn(fx, 'main', () => append(fx, 'DECISIONS.md', row(2293, 'main') + '\n'))
    routes(fx, baseRoutes([prRow(5, head)]))
    const first = JSON.parse(conflicts(fx).out)
    const to = first.merged[0].to as string
    pull(fx, 5, to)
    routes(fx, baseRoutes([prRow(5, to)]))
    const second = JSON.parse(conflicts(fx, '2026-12-22T11:00:00.000Z').out)
    expect(second.merged).toEqual([])
    expect(second.skipped).toEqual([{ pr: 5, why: 'still conflicting after the watch merged main' }])
    expect(g(fx.origin, 'rev-parse', 'fix/b5').trim()).toBe(to)
  })

  // Decision 2694: git takes the short name `origin/main` for a tag of that name before it looks at the branch.
  it('merges the branch main, not a tag named origin/main', () => {
    const fx = fixture()
    const head = commitOn(fx, 'fix/b5', () => append(fx, 'DECISIONS.md', row(2279, 'ours') + '\n'))
    pull(fx, 5, head)
    const other = commitOn(fx, 'other', () => append(fx, 'DECISIONS.md', row(2299, 'not on main') + '\n'))
    const main = commitOn(fx, 'main', () => append(fx, 'DECISIONS.md', row(2293, 'main') + '\n'))
    tagLikeBranch(fx.root, 'origin/main', other)
    routes(fx, baseRoutes([prRow(5, head)]))
    const r = conflicts(fx)
    expect(r.code, r.err).toBe(0)
    expect(JSON.parse(r.out).merged).toHaveLength(1)
    expect(g(fx.origin, 'rev-parse', 'fix/b5^2').trim()).toBe(main)
    expect(g(fx.origin, 'show', 'fix/b5:DECISIONS.md')).toBe([DECISIONS_BASE.trimEnd(), row(2279, 'ours'), row(2293, 'main'), ''].join('\n'))
    expect(ledger(fx, 'pr-5').mainMerge.main).toBe(main)
  })

  it('compares with the branch main, not with a tag named origin/main, when it skips a PR it merged main into before', () => {
    const fx = fixture()
    const old = g(fx.work, 'rev-parse', 'main').trim()
    const head = commitOn(fx, 'fix/b5', () => append(fx, 'DECISIONS.md', row(2279, 'ours') + '\n'))
    pull(fx, 5, head)
    commitOn(fx, 'main', () => append(fx, 'DECISIONS.md', row(2293, 'main') + '\n'))
    routes(fx, baseRoutes([prRow(5, head)]))
    const to = JSON.parse(conflicts(fx).out).merged[0].to as string
    pull(fx, 5, to)
    tagLikeBranch(fx.root, 'origin/main', old)
    routes(fx, baseRoutes([prRow(5, to)]))
    const r = conflicts(fx, '2026-12-22T11:00:00.000Z')
    expect(r.code, r.err).toBe(0)
    expect(JSON.parse(r.out)).toMatchObject({ merged: [], refused: [], skipped: [{ pr: 5, why: 'still conflicting after the watch merged main' }] })
  })

  // The source of a fetch is a short name too: `git fetch origin main` takes a tag `main` of origin and leaves the branch main as it was.
  it('fetches the branch main, not a tag named main, to see that main moved since its last merge', () => {
    const fx = fixture()
    const head = commitOn(fx, 'fix/b5', () => append(fx, 'DECISIONS.md', row(2279, 'ours') + '\n'))
    pull(fx, 5, head)
    const first = commitOn(fx, 'main', () => append(fx, 'DECISIONS.md', row(2293, 'main') + '\n'))
    routes(fx, baseRoutes([prRow(5, head)]))
    const to = JSON.parse(conflicts(fx).out).merged[0].to as string
    pull(fx, 5, to)
    const second = commitOn(fx, 'main', () => append(fx, 'DECISIONS.md', row(2294, 'main') + '\n'))
    tagMainWhereItWas(fx.root, first)
    routes(fx, baseRoutes([prRow(5, to)]))
    const r = conflicts(fx, '2026-12-22T11:00:00.000Z')
    expect(r.code, r.err).toBe(0)
    expect(JSON.parse(r.out)).toMatchObject({ merged: [{ pr: 5, from: to }], refused: [], skipped: [] })
    expect(g(fx.origin, 'rev-parse', 'fix/b5^2').trim()).toBe(second)
  })

  it('fetches the branch main, not a tag named main, for the merge itself, also when main moves while the run reads the author', () => {
    const fx = fixture()
    const old = g(fx.work, 'rev-parse', 'main').trim()
    const head = commitOn(fx, 'fix/b5', () => append(fx, 'DECISIONS.md', row(2279, 'ours') + '\n'))
    pull(fx, 5, head)
    commitOn(fx, 'main', () => append(fx, 'DECISIONS.md', row(2293, 'main') + '\n'))
    const newest = commitOn(fx, 'next', () => append(fx, 'DECISIONS.md', row(2294, 'main') + '\n'))
    tagMainWhereItWas(fx.root, old)
    const moves: Route = { match: 'api repos/{owner}/{repo}/collaborators/PunkyGP/permission', out: 'write\n', git: ['--git-dir', fx.origin, 'update-ref', 'refs/heads/main', newest] }
    routes(fx, [moves, ...baseRoutes([prRow(5, head)])])
    const r = conflicts(fx)
    expect(r.code, r.err).toBe(0)
    expect(JSON.parse(r.out)).toMatchObject({ merged: [{ pr: 5, from: head }], refused: [] })
    expect(g(fx.origin, 'rev-parse', 'fix/b5^2').trim()).toBe(newest)
    expect(ledger(fx, 'pr-5').mainMerge.main).toBe(newest)
  })

  // Slice 216.
  it('merges main again into a PR still at the watch\'s merge once main moved (P1)', () => {
    const fx = fixture()
    const head = commitOn(fx, 'fix/b5', () => append(fx, 'DECISIONS.md', row(2279, 'ours') + '\n'))
    pull(fx, 5, head)
    commitOn(fx, 'main', () => append(fx, 'DECISIONS.md', row(2293, 'main') + '\n'))
    routes(fx, baseRoutes([prRow(5, head)]))
    const to = JSON.parse(conflicts(fx).out).merged[0].to as string
    commitOn(fx, 'main', () => append(fx, 'DECISIONS.md', row(2294, 'main') + '\n'))
    pull(fx, 5, to)
    routes(fx, baseRoutes([prRow(5, to)]))
    const r = conflicts(fx, '2026-12-22T11:00:00.000Z')
    expect(r.code, r.err).toBe(0)
    const second = JSON.parse(r.out)
    expect(second.skipped).toEqual([])
    expect(second.merged.map((m: { pr: number; from: string }) => [m.pr, m.from])).toEqual([[5, to]])
    expect(g(fx.origin, 'show', 'fix/b5:DECISIONS.md')).toContain(row(2294, 'main'))
  })

  it('a login that cannot be read does not stop the run: both PRs merged, no approval posted, the ledger written (P2)', () => {
    const fx = fixture()
    const head = commitOn(fx, 'fix/b5', () => append(fx, 'DECISIONS.md', row(2279, 'ours') + '\n'))
    pull(fx, 5, head)
    const head6 = commitOn(fx, 'fix/b6', () => append(fx, 'DECISIONS.md', row(2280, 'ours') + '\n'))
    pull(fx, 6, head6)
    commitOn(fx, 'main', () => append(fx, 'DECISIONS.md', row(2293, 'main') + '\n'))
    setLedger(fx, { 'pr-5': { verdict: 'LAND', judgedHead: head }, 'pr-6': { verdict: 'LAND', judgedHead: head6 } })
    const approved = (commit: string) => JSON.stringify([{ user: { login: 'waldo' }, state: 'APPROVED', commit_id: commit, submitted_at: '2026-12-22T09:30:00Z' }])
    routes(
      fx,
      [
        { match: 'api user --jq .login', code: 1, err: 'no network' },
        ...baseRoutes([prRow(5, head), prRow(6, head6)], [
          { match: 'api repos/{owner}/{repo}/pulls/5/reviews --paginate', out: approved(head) },
          { match: 'api repos/{owner}/{repo}/pulls/6/reviews --paginate', out: approved(head6) }
        ])
      ]
    )
    const r = conflicts(fx)
    expect(r.code, r.err).toBe(0)
    expect(r.out.trim().split('\n')).toHaveLength(1)
    const out = JSON.parse(r.out)
    expect(out.merged.map((m: { pr: number; approval: string }) => [m.pr, m.approval])).toEqual([
      [5, 'none'],
      [6, 'none']
    ])
    expect(ledger(fx, 'pr-5').mainMerge).toBeDefined()
    expect(ledger(fx, 'pr-6').mainMerge).toBeDefined()
    expect(calls(fx).filter((c) => c.includes('-X POST'))).toEqual([])
  })

  it('clears the "Could not merge" need of a PR that is no longer DIRTY (P3)', () => {
    const fx = fixture()
    setLedger(fx, { 'pr-7': { verdict: 'LAND', needs: { kind: 'question', text: 'Could not merge main into this PR: git merge failed: x. Resolve it, or ask a.', since: '2026-12-21T00:00:00.000Z' } } })
    routes(fx, baseRoutes([prRow(7, HEAD, { mergeStateStatus: 'CLEAN' })]))
    const out = JSON.parse(conflicts(fx).out)
    expect(out.cleared).toEqual([7])
    expect(ledger(fx, 'pr-7').needs).toBeUndefined()
  })

  it('refuses a PR whose own diff touches .gitattributes: no union merge, origin unchanged, no worktree left (P5, P9)', () => {
    const fx = fixture()
    const head = commitOn(fx, 'fix/b5', () => {
      file(fx, '.gitattributes', '*.ts merge=union\n')
      file(fx, 'src/a.ts', 'pr\n')
    })
    pull(fx, 5, head)
    commitOn(fx, 'main', () => file(fx, 'src/a.ts', 'main\n'))
    routes(fx, baseRoutes([prRow(5, head)]))
    const r = conflicts(fx)
    expect(r.code, r.err).toBe(0)
    const out = JSON.parse(r.out)
    expect(out.merged).toEqual([])
    expect(out.refused).toEqual([{ pr: 5, files: [], why: 'the PR changes .gitattributes; the watch does not merge main into it', retry: false }])
    expect(g(fx.origin, 'rev-parse', 'fix/b5').trim()).toBe(head)
    expect(wtLeft(fx)).toEqual([])
  })

  it('merges with main\'s .gitattributes: a union rule main removed does not glue the PR\'s conflict (P5)', () => {
    const fx = fixture()
    commitOn(fx, 'main', () => {
      file(fx, '.gitattributes', '*.ts merge=union\n')
      file(fx, 'src/a.ts', 'one\ntwo\n')
    })
    const head = commitOn(fx, 'fix/b5', () => file(fx, 'src/a.ts', 'one\npr\n'))
    pull(fx, 5, head)
    commitOn(fx, 'main', () => {
      file(fx, '.gitattributes', '')
      file(fx, 'src/a.ts', 'one\nmain\n')
    })
    routes(fx, baseRoutes([prRow(5, head)]))
    const r = conflicts(fx)
    expect(r.code, r.err).toBe(0)
    const out = JSON.parse(r.out)
    expect(out.merged).toEqual([])
    expect(out.refused).toEqual([{ pr: 5, files: ['src/a.ts'], why: 'conflicts in a file the watch does not resolve', retry: false }])
    expect(g(fx.origin, 'rev-parse', 'fix/b5').trim()).toBe(head)
  })

  it('does not recreate a branch that was deleted: the push carries a lease on the old head (P6)', () => {
    const fx = fixture()
    const head = commitOn(fx, 'fix/b5', () => append(fx, 'DECISIONS.md', row(2279, 'ours') + '\n'))
    pull(fx, 5, head)
    g(fx.origin, 'update-ref', '-d', 'refs/heads/fix/b5')
    commitOn(fx, 'main', () => append(fx, 'DECISIONS.md', row(2293, 'main') + '\n'))
    routes(fx, baseRoutes([prRow(5, head)]))
    const r = conflicts(fx)
    expect(r.code, r.err).toBe(0)
    const out = JSON.parse(r.out)
    expect(out.refused).toEqual([{ pr: 5, files: [], why: 'the branch moved; the next run tries again', retry: true }])
    expect(g(fx.root, 'ls-remote', 'origin', 'refs/heads/fix/b5').trim()).toBe('')
    expect(state(fx).mergeRuns ?? {}).toEqual({})
  })

  it('clears a conflict need of a PR that is no longer DIRTY and keeps the need of one that still is', () => {
    const fx = fixture()
    const need = (text: string) => ({ kind: 'question', text, since: '2026-12-21T00:00:00.000Z' })
    setLedger(fx, {
      'pr-5': { verdict: 'LAND', needs: need('Conflicts with main in src/a.ts: not a file the watch resolves. Resolve it, or ask PunkyGP.') },
      'pr-6': { verdict: 'LAND', needs: need('Conflicts with main in src/a.ts: not a file the watch resolves. Resolve it, or ask PunkyGP.') },
      'pr-7': { verdict: 'FIX', needs: need('Something else the author must answer.') }
    })
    routes(fx, baseRoutes([prRow(5, HEAD, { mergeStateStatus: 'CLEAN' }), prRow(6, HEAD, { author: { login: 'stranger' } }), prRow(7, HEAD, { mergeStateStatus: 'CLEAN' })]))
    const out = JSON.parse(conflicts(fx).out)
    expect(out.cleared).toEqual([5])
    expect(ledger(fx, 'pr-5').conflict).toBeUndefined()
    expect(ledger(fx, 'pr-6').conflict).toBeDefined()
    expect(ledger(fx, 'pr-7').needs).toBeDefined()
  })

  // Slice 249 (decision 2714): a question that goes while GitHub answers UNKNOWN comes back as a new one in the next run.
  it('keeps a conflict need while GitHub answers UNKNOWN, clears it for CLEAN and for a PR that is no longer in the list', () => {
    const fx = fixture()
    const need = { kind: 'question', text: 'Conflicts with main in src/a.ts: not a file the watch resolves. Resolve it, or ask PunkyGP.', since: '2026-12-21T00:00:00.000Z' }
    setLedger(fx, { 'pr-5': { verdict: 'LAND', needs: need }, 'pr-6': { verdict: 'LAND', needs: need }, 'pr-7': { verdict: 'LAND', needs: need } })
    routes(fx, baseRoutes([prRow(5, HEAD, { mergeStateStatus: 'UNKNOWN' }), prRow(6, HEAD, { mergeStateStatus: 'CLEAN' })]))
    const r = conflicts(fx)
    expect(r.code, r.err).toBe(0)
    expect(JSON.parse(r.out).cleared).toEqual([6, 7])
    expect(ledger(fx, 'pr-5').conflict).toEqual({ text: need.text, since: need.since })
  })

  // Slice 250 (decision 2719): the conflict question is its own key, and the merge hands the whole entry to `applyLedger`.
  it('merges main into a PR with a skipped conflict question: the question is cleared, the other need stays and the verdict carries', () => {
    const fx = fixture()
    const head = commitOn(fx, 'fix/b5', () => append(fx, 'DECISIONS.md', row(2279, 'ours') + '\n'))
    pull(fx, 5, head)
    commitOn(fx, 'main', () => append(fx, 'DECISIONS.md', row(2293, 'main') + '\n'))
    const need = { kind: 'approve', text: 'Tray fix (PunkyGP). LAND, CI green.', since: '2026-12-21T00:00:00.000Z' }
    const conflict = { text: 'Conflicts with main in DECISIONS.md: not a file the watch resolves. Resolve it, or ask PunkyGP.', since: '2026-12-21T00:00:00.000Z', skipped: true }
    setLedger(fx, { 'pr-5': { verdict: 'LAND', judgedHead: head, needs: need, conflict } })
    routes(fx, baseRoutes([prRow(5, head)]))
    const r = conflicts(fx)
    expect(r.code, r.err).toBe(0)
    const out = JSON.parse(r.out)
    expect(out.merged.map((m: { pr: number; verdict: string }) => [m.pr, m.verdict])).toEqual([[5, 'carried']])
    expect(out.cleared).toEqual([5])
    expect(ledger(fx, 'pr-5').conflict).toBeUndefined()
    expect(ledger(fx, 'pr-5').needs).toEqual(need)
    expect(ledger(fx, 'pr-5').judgedHead).toBe(out.merged[0].to)
  })

  it('needs --run <time>, an untrusted or draft PR is never touched, and an empty list prints the empty result', () => {
    const fx = fixture()
    expect(cli(fx, ['conflicts']).code).toBe(1)
    expect(cli(fx, ['conflicts', '--run', 'nope']).code).toBe(1)
    routes(fx, baseRoutes([prRow(5, HEAD, { author: { login: 'stranger' } }), prRow(6, HEAD, { isDraft: true })], [{ match: 'api repos/{owner}/{repo}/collaborators/stranger/permission', out: 'read\n' }]))
    const r = conflicts(fx)
    expect(r.code, r.err).toBe(0)
    expect(JSON.parse(r.out)).toEqual({ merged: [], refused: [], waiting: [], skipped: [], cleared: [] })
    expect(calls(fx).filter((c) => /-X POST|pr merge|comment/.test(c))).toEqual([])
  })
})

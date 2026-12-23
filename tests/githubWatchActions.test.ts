import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  BUMP_FILES,
  autoMergeReady,
  ciMacSucceeded,
  isTrusted,
  mergeMethod,
  needsList,
  parseState,
  rerunRefusal,
  releaseRefusal,
  setNeed,
  type GhCheck,
  type Need,
  type WatchState
} from '../scripts/lib/githubWatch.mjs'
import { rmGitTree } from './fakes/rmGitTree'

// Slice 202a: CI release and rerun, auto-merge, `merge check` and the list of what waits for waldo (decisions 2248-2265).
// The pure rules run everywhere; the CLI tests use a temp git repo and a fake gh that logs its calls and answers from a routes file,
// as tests/githubWatchStub.test.ts does, and are skipped on Windows (git config paths of the helper are /dev/null).

const SCRIPT = resolve(__dirname, '../scripts/github-watch.mjs')
const HEAD = 'a'.repeat(40)
const OTHER = 'b'.repeat(40)
const NOW = '2026-12-21T12:00:00.000Z'
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmGitTree(d)
})

describe('releaseRefusal and rerunRefusal (rules 1 and 2)', () => {
  const bump = { state: 'OPEN', author: 'app/github-actions', isCrossRepository: false, headRefName: 'agents/codex-1', files: [...BUMP_FILES] }

  it('gives null for a bot PR with the four pin files and a reason for each other case', () => {
    expect(BUMP_FILES).toEqual(['package.json', 'package-lock.json', 'src/main/codex/binary.ts', 'src/main/copilot/runtime.ts'])
    expect(releaseRefusal(bump)).toBeNull()
    expect(releaseRefusal({ ...bump, files: [...BUMP_FILES, 'src/main/index.ts'] })).toContain('src/main/index.ts')
    expect(releaseRefusal({ ...bump, author: 'PunkyGP' })).toMatch(/author/)
    expect(releaseRefusal({ ...bump, isCrossRepository: true })).toMatch(/cross-repository/)
    expect(releaseRefusal({ ...bump, headRefName: 'x/agents' })).toMatch(/agents\//)
    expect(releaseRefusal({ ...bump, state: 'MERGED' })).toMatch(/not open/)
  })

  it('refuses a rerun that is not allowed, with a reason: not failed, failing file in the diff, already rerun', () => {
    const base = { conclusion: 'failure', failed: [{ file: 'tests/a.test.ts', name: 'x' }], files: ['src/b.ts'], reruns: [] as string[], key: 'ci-x64.yml@' + HEAD }
    expect(rerunRefusal(base)).toBeNull()
    expect(rerunRefusal({ ...base, failed: [] })).toBeNull() // a failure without a FAIL line may be rerun
    expect(rerunRefusal({ ...base, conclusion: 'success' })).toMatch(/did not fail/)
    expect(rerunRefusal({ ...base, files: ['tests/a.test.ts'] })).toContain('tests/a.test.ts')
    expect(rerunRefusal({ ...base, reruns: [base.key] })).toBe('already rerun')
  })

  it('isTrusted is true for admin, maintain and write, never for read, triage or anything else', () => {
    for (const p of ['admin', 'maintain', 'write']) expect(isTrusted(p), p).toBe(true)
    for (const p of ['read', 'triage', 'none', '', 'WRITE']) expect(isTrusted(p), p).toBe(false)
  })
})

describe('autoMergeReady (rule 3)', () => {
  const check = (name: string, conclusion: string): GhCheck => ({ __typename: 'CheckRun', name, status: 'COMPLETED', conclusion }) as GhCheck
  const pr = {
    author: 'PunkyGP',
    baseRefName: 'main',
    isDraft: false,
    isCrossRepository: false,
    reviewDecision: 'APPROVED',
    autoMergeRequest: null as unknown,
    headRefOid: HEAD,
    statusCheckRollup: [check('ci-mac', 'SUCCESS')]
  }
  const review = (state: string, commit_id = HEAD, submitted_at = '2026-12-21T10:00:00Z', login = 'waldo1001') => ({ login, state, commit_id, submitted_at })
  const ready = (over: Partial<typeof pr> = {}, reviews = [review('APPROVED')], trusted = true) => autoMergeReady({ ...pr, ...over }, reviews, 'waldo1001', trusted)

  it('is true for the base case and false for each way it can fail', () => {
    expect(ready()).toBe(true)
    expect(ready({ isDraft: true }), 'draft').toBe(false)
    expect(ready({ baseRefName: 'spec-1' }), 'base').toBe(false)
    expect(ready({ isCrossRepository: true }), 'cross').toBe(false)
    expect(ready({}, [review('APPROVED')], false), 'not trusted').toBe(false)
    expect(ready({ author: 'waldo1001' }), 'own').toBe(false)
    expect(ready({ statusCheckRollup: [check('ci-mac', 'FAILURE')] }), 'ci-mac failed').toBe(false)
    expect(ready({ autoMergeRequest: { mergeMethod: 'REBASE' } }), 'auto-merge on').toBe(false)
    expect(ready({ reviewDecision: 'REVIEW_REQUIRED' }), 'no decision').toBe(false)
    expect(ready({}, [review('APPROVED', OTHER)]), 'approval of another commit').toBe(false)
    expect(ready({}, [review('APPROVED', HEAD, '2026-12-21T10:00:00Z', 'someone')]), 'approval by someone else').toBe(false)
    expect(ready({}, [review('APPROVED'), review('CHANGES_REQUESTED', HEAD, '2026-12-21T11:00:00Z')]), 'later changes requested').toBe(false)
  })

  it('ciMacSucceeded needs at least one ci-mac check and every one of them completed with SUCCESS (fix 2)', () => {
    expect(ciMacSucceeded([check('ci-mac', 'SUCCESS')])).toBe(true)
    expect(ciMacSucceeded([check('ci-mac', 'SUCCESS'), check('CI x64', 'FAILURE')])).toBe(true)
    expect(ciMacSucceeded([])).toBe(false)
    expect(ciMacSucceeded([check('ci-mac', 'FAILURE'), check('ci-mac', 'SUCCESS')])).toBe(false)
    expect(ciMacSucceeded([{ name: 'ci-mac', status: 'IN_PROGRESS' } as GhCheck, check('ci-mac', 'SUCCESS')])).toBe(false)
    expect(ciMacSucceeded([{ context: 'ci-mac', state: 'SUCCESS' } as GhCheck])).toBe(true)
    expect(ciMacSucceeded([{ context: 'ci-mac', state: 'SUCCESS' } as GhCheck, { context: 'ci-mac', state: 'PENDING' } as GhCheck])).toBe(false)
  })

  it('lets a later comment, a pending ci-mac and other failing checks pass, and takes the newest non-comment review', () => {
    expect(ready({}, [review('APPROVED'), review('COMMENTED', HEAD, '2026-12-21T11:00:00Z')])).toBe(true)
    expect(ready({}, [review('CHANGES_REQUESTED', HEAD, '2026-12-21T09:00:00Z'), review('APPROVED')])).toBe(true)
    expect(ready({ statusCheckRollup: [{ name: 'ci-mac', status: 'IN_PROGRESS' } as GhCheck] }), 'ci-mac pending').toBe(true)
    expect(ready({ statusCheckRollup: [check('ci-mac', 'SUCCESS'), check('CI x64', 'FAILURE')] }), 'other check').toBe(true)
    expect(ready({}, []), 'no reviews').toBe(false)
  })
})

describe('the list of what waits (rule 4)', () => {
  const need = (kind: Need['kind'], text: string, since: string): Need => ({ kind, text, since })

  it('prints the example of the spec, in the order of the kinds and then the oldest first, with ages and replies', () => {
    const one = needsList(
      [
        { name: 'issue-148', need: need('spec', 'stub open since 1 day.', NOW) },
        { name: 'pr-146', need: need('approve', 'Windows CI fix (PunkyGP). LAND, CI green.', NOW) }
      ],
      NOW
    )
    // the two lines of the spec's example, literally (a fresh `since`: no age is added)
    expect(one.text).toBe(
      '## Needs you (2)\n' +
        '[1] approve pr-146: Windows CI fix (PunkyGP). LAND, CI green. Reply: approve 1\n' +
        '[2] spec issue-148: stub open since 1 day. Reply: grill it with dozer-spec'
    )
    expect(one.list).toEqual(['pr-146', 'issue-148'])
    // an age goes before the closing full stop of the text
    expect(needsList([{ name: 'issue-148', need: need('spec', 'stub open.', '2026-12-20T12:00:00.000Z') }], NOW).text).toContain('[1] spec issue-148: stub open (1 day). Reply:')

    const many = needsList(
      [
        { name: 'issue-5', need: need('spec', 's', '2026-12-10T00:00:00.000Z') },
        { name: 'pr-4', need: need('post', 'p', '2026-12-19T12:00:00.000Z') },
        { name: 'pr-3', need: need('question', 'q', '2026-12-18T12:00:00.000Z') },
        { name: 'pr-2', need: need('merge', 'm', '2026-12-19T12:00:00.000Z') },
        { name: 'pr-9', need: need('approve', 'a2', '2026-12-20T12:00:00.000Z') },
        { name: 'pr-1', need: need('approve', 'a1', '2026-12-19T12:00:00.000Z'), unread: true }
      ],
      NOW
    )
    expect(many.list).toEqual(['pr-1', 'pr-9', 'pr-2', 'pr-3', 'pr-4', 'issue-5'])
    expect(many.text).toContain('[1] approve pr-1: a1 (2 days) (could not be read) Reply: approve 1')
    expect(many.text).toContain('[2] approve pr-9: a2 (1 day) Reply: approve 2')
    expect(many.text).toContain('[3] merge pr-2: m (2 days) Reply: merge 3')
    expect(many.text).toContain('[4] question pr-3: q (3 days)\n')
    expect(many.text).toContain('[5] post pr-4: p (2 days) Reply: post 5')
    expect(many.text).toContain('[6] spec issue-5: s (11 days) Reply: grill it with dozer-spec')
  })

  it('prints a header for an empty list', () => {
    expect(needsList([], NOW)).toEqual({ text: '## Needs you (0)', list: [] })
  })

  it('setNeed keeps since for the same kind, renews it for another, removes with null and refuses a bad text', () => {
    const s0: WatchState = parseState(JSON.stringify({ version: 1, watermark: null, items: {} }))
    const s1 = setNeed(s0, 'pr-1', { kind: 'approve', text: 'x' }, '2026-12-01T00:00:00.000Z')
    expect(s1.items['pr-1']?.needs).toEqual({ kind: 'approve', text: 'x', since: '2026-12-01T00:00:00.000Z' })
    const s2 = setNeed(s1, 'pr-1', { kind: 'approve', text: 'y' }, NOW)
    expect(s2.items['pr-1']?.needs).toEqual({ kind: 'approve', text: 'y', since: '2026-12-01T00:00:00.000Z' })
    const s3 = setNeed(s2, 'pr-1', { kind: 'merge', text: 'y' }, NOW)
    expect(s3.items['pr-1']?.needs?.since).toBe(NOW)
    expect(setNeed(s3, 'pr-1', null, NOW).items['pr-1']).toEqual({})
    expect(() => setNeed(s0, 'pr-1', { kind: 'approve', text: 'x'.repeat(201) }, NOW)).toThrow(/1 to 200/)
    expect(() => setNeed(s0, 'pr-1', { kind: 'approve', text: '' }, NOW)).toThrow(/1 to 200/)
    expect(() => setNeed(s0, 'pr-1', { kind: 'nope' as never, text: 'x' }, NOW)).toThrow(/kind/)
    // a line break or another control character could print a fake numbered entry (fix 4)
    for (const bad of ['a\nb', 'a\r\n[2] approve pr-9: x', 'a\tb', 'a\u0000b', 'a\u007fb', 'a\u2028b', 'a\u0085b']) {
      expect(() => setNeed(s0, 'pr-1', { kind: 'approve', text: bad }, NOW), JSON.stringify(bad)).toThrow(/line break|control/)
    }
  })
})

describe('parseState with the keys of slice 202a (test 12)', () => {
  it('gives list empty and keeps a state from before the slice valid, and drops malformed values', () => {
    const old = parseState(JSON.stringify({ version: 1, watermark: null, items: { 'pr-1': { verdict: 'LAND' } }, stubRuns: {} }))
    expect(old.list).toEqual([])
    expect(old.items['pr-1']).toEqual({ verdict: 'LAND' })
    expect(parseState('nope').list).toEqual([])
    expect(parseState(JSON.stringify({ version: 1, items: {}, list: 'x' })).list).toEqual([])
    expect(parseState(JSON.stringify({ version: 1, items: {}, list: ['pr-1', 7, '../x', 'issue-2'] })).list).toEqual(['pr-1', 'issue-2'])
    const good = { kind: 'approve', text: 't', since: NOW }
    const s = parseState(
      JSON.stringify({
        version: 1,
        watermark: null,
        items: {
          'pr-1': { verdict: 'LAND', needs: good, reruns: ['ci.yml@' + HEAD], judgedHead: HEAD },
          'pr-2': { verdict: 'FIX', needs: { kind: 'bogus', text: 't', since: NOW }, reruns: 'x', judgedHead: 'zzz' },
          'pr-3': { needs: { kind: 'merge', text: '', since: NOW }, reruns: [1, 'ci.yml@' + HEAD] },
          'pr-4': { needs: 'x', judgedHead: 5 },
          'pr-5': { needs: { kind: 'approve', text: 'a\n[2] approve pr-9: x', since: NOW } }
        }
      })
    )
    expect(s.items['pr-1']).toEqual({ verdict: 'LAND', needs: good, reruns: ['ci.yml@' + HEAD], judgedHead: HEAD })
    expect(s.items['pr-2']).toEqual({ verdict: 'FIX' })
    expect(s.items['pr-3']).toEqual({ reruns: ['ci.yml@' + HEAD] })
    expect(s.items['pr-4']).toEqual({})
    expect(s.items['pr-5']).toEqual({})
  })
})

// ---------------------------------------------------------------- the CLI

const GIT_ENV = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t', GIT_CONFIG_NOSYSTEM: '1' }

// The fake answers from FAKE/routes.json: the first route whose `match` starts the call's arguments (joined by a space) wins.
const FAKE_GH = `import { appendFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
const a = process.argv.slice(2)
const dir = process.env.FAKE
const line = a.join(' ')
appendFileSync(join(dir, 'calls.log'), line + '\\n')
const routes = JSON.parse(readFileSync(join(dir, 'routes.json'), 'utf8'))
const r = routes.find((x) => line.startsWith(x.match))
if (!r) { process.stderr.write('unexpected gh ' + line + '\\n'); process.exit(9) }
if (r.err) process.stderr.write(r.err + '\\n')
process.stdout.write(r.out ?? '')
process.exit(r.code ?? 0)
`

function fixture() {
  const top = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-watch-')))
  dirs.push(top)
  const root = join(top, 'repo')
  const fake = join(top, 'fake')
  mkdirSync(fake)
  execFileSync('git', ['init', '--quiet', '-b', 'main', root], { env: { ...process.env, ...GIT_ENV } })
  writeFileSync(join(fake, 'gh.mjs'), FAKE_GH)
  writeFileSync(join(fake, 'routes.json'), '[]')
  return { top, root, fake }
}
type Fx = ReturnType<typeof fixture>
type Route = { match: string; out?: string; code?: number; err?: string }

const routes = (fx: Fx, list: Route[]) => writeFileSync(join(fx.fake, 'routes.json'), JSON.stringify(list))

function cli(fx: Fx, args: string[]) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...GIT_ENV, ELECTRON_RUN_AS_NODE: '1', DOZER_WATCH_ROOT: fx.root, DOZER_WATCH_GH: join(fx.fake, 'gh.mjs'), DOZER_WATCH_SCRATCH: join(fx.top, 'scratch'), DOZER_WATCH_RETRY_MS: '10', FAKE: fx.fake }
  })
  return { code: r.status, out: r.stdout, err: r.stderr }
}

const calls = (fx: Fx) => (existsSync(join(fx.fake, 'calls.log')) ? readFileSync(join(fx.fake, 'calls.log'), 'utf8').trim().split('\n').filter(Boolean) : [])
const writes = (fx: Fx) => calls(fx).filter((c) => /-X POST|rerun|merge|comment|create/.test(c))
const ledger = (fx: Fx, name: string) => JSON.parse(cli(fx, ['ledger', 'get', name]).out)
const statePath = (fx: Fx) => join(fx.root, '.dozer-watch/state.json')

const prView = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    state: 'OPEN',
    author: { login: 'app/github-actions' },
    isCrossRepository: false,
    headRefName: 'agents/codex-1',
    headRefOid: HEAD,
    files: BUMP_FILES.map((path) => ({ path })),
    ...over
  })

describe.skipIf(process.platform === 'win32')('ci release (rule 1)', () => {
  const runs = JSON.stringify({
    workflow_runs: [
      { id: 101, conclusion: 'action_required' },
      { id: 102, conclusion: 'success' },
      { id: 103, conclusion: 'action_required' }
    ]
  })

  it('posts /approve for exactly the runs that wait and prints their ids', () => {
    const fx = fixture()
    routes(fx, [{ match: 'pr view 5', out: prView() }, { match: 'api repos/{owner}/{repo}/actions/runs?head_sha=' + HEAD, out: runs }, { match: 'api -X POST repos/{owner}/{repo}/actions/runs/', out: '{}' }])
    const r = cli(fx, ['ci', 'release', 'pr-5'])
    expect(r.code, r.err).toBe(0)
    expect(JSON.parse(r.out)).toEqual({ released: [101, 103] })
    expect(writes(fx)).toEqual(['api -X POST repos/{owner}/{repo}/actions/runs/101/approve', 'api -X POST repos/{owner}/{repo}/actions/runs/103/approve'])
  })

  it('prints an empty list and exits 0 when no run waits', () => {
    const fx = fixture()
    routes(fx, [{ match: 'pr view 5', out: prView() }, { match: 'api repos/{owner}/{repo}/actions/runs?head_sha=', out: JSON.stringify({ workflow_runs: [{ id: 1, conclusion: 'success' }] }) }])
    const r = cli(fx, ['ci', 'release', 'pr-5'])
    expect(r.code, r.err).toBe(0)
    expect(JSON.parse(r.out)).toEqual({ released: [] })
    expect(writes(fx)).toEqual([])
  })

  it('exits 13 and writes nothing for an extra changed file, another author or a name that is not a PR', () => {
    const fx = fixture()
    routes(fx, [{ match: 'pr view 5', out: prView({ files: [...BUMP_FILES, 'src/main/index.ts'].map((path) => ({ path })) }) }, { match: 'api', out: runs }])
    const r = cli(fx, ['ci', 'release', 'pr-5'])
    expect(r.code).toBe(13)
    expect(r.err).toContain('src/main/index.ts')
    routes(fx, [{ match: 'pr view 5', out: prView({ author: { login: 'PunkyGP' } }) }, { match: 'api', out: runs }])
    expect(cli(fx, ['ci', 'release', 'pr-5']).code).toBe(13)
    expect(cli(fx, ['ci', 'release', 'issue-5']).code).toBe(1)
    expect(cli(fx, ['ci', 'release', '../x']).code).toBe(1)
    expect(writes(fx)).toEqual([])
    expect(calls(fx).filter((c) => c.startsWith('api'))).toEqual([])
  })
})

describe.skipIf(process.platform === 'win32')('ci rerun (rule 2)', () => {
  const log = '^[[31m FAIL ^[[39m tests/other.test.ts > a > b\n'
  // The files come from the paginated API (`gh pr view --json files` stops at 100), a list of { filename }.
  const setup = (fx: Fx, over: { pr?: Record<string, unknown>; permission?: string; runs?: unknown; log?: string; files?: string[] } = {}) =>
    routes(fx, [
      { match: 'pr view 5', out: prView({ author: { login: 'PunkyGP' }, headRefName: 'fix/x', ...over.pr }) },
      { match: 'api repos/{owner}/{repo}/pulls/5/files --paginate', out: JSON.stringify((over.files ?? ['src/a.ts']).map((filename) => ({ filename }))) },
      { match: 'api repos/{owner}/{repo}/collaborators/PunkyGP/permission', out: (over.permission ?? 'write') + '\n' },
      { match: 'run list --workflow ci-x64.yml', out: JSON.stringify(over.runs ?? [{ databaseId: 77, conclusion: 'failure' }, { databaseId: 60, conclusion: 'success' }]) },
      { match: 'run view 77 --log-failed', out: over.log ?? log },
      { match: 'run rerun 77 --failed', out: '' }
    ])

  it('reruns the failed jobs once per workflow and head, again after a new head', () => {
    const fx = fixture()
    setup(fx)
    const r = cli(fx, ['ci', 'rerun', 'pr-5', '--workflow', 'ci-x64.yml'])
    expect(r.code, r.err).toBe(0)
    expect(JSON.parse(r.out)).toEqual({ rerun: 77 })
    expect(writes(fx)).toEqual(['run rerun 77 --failed'])
    expect(ledger(fx, 'pr-5').reruns).toEqual([`ci-x64.yml@${HEAD}`])
    const again = cli(fx, ['ci', 'rerun', 'pr-5', '--workflow', 'ci-x64.yml'])
    expect(again.code).toBe(13)
    expect(again.err).toContain('already rerun')
    expect(writes(fx)).toHaveLength(1)
    setup(fx, { pr: { headRefOid: OTHER } })
    const next = cli(fx, ['ci', 'rerun', 'pr-5', '--workflow', 'ci-x64.yml'])
    expect(next.code, next.err).toBe(0)
    expect(writes(fx)).toHaveLength(2)
    expect(ledger(fx, 'pr-5').reruns).toEqual([`ci-x64.yml@${HEAD}`, `ci-x64.yml@${OTHER}`])
  })

  it('keeps only the 10 newest entries of reruns', () => {
    const fx = fixture()
    mkdirSync(join(fx.root, '.dozer-watch'), { recursive: true })
    const old = Array.from({ length: 10 }, (_, i) => `ci.yml@${String(i).repeat(40).slice(0, 40)}`)
    writeFileSync(statePath(fx), JSON.stringify({ version: 1, watermark: null, items: { 'pr-5': { reruns: old } } }))
    setup(fx)
    expect(cli(fx, ['ci', 'rerun', 'pr-5', '--workflow', 'ci-x64.yml']).code).toBe(0)
    const reruns = ledger(fx, 'pr-5').reruns
    expect(reruns).toHaveLength(10)
    expect(reruns[9]).toBe(`ci-x64.yml@${HEAD}`)
    expect(reruns[0]).toBe(old[1])
  })

  it('refuses without a write: failing file in the diff (13), another workflow (1), no permission (9), a run that did not fail (13)', () => {
    const fx = fixture()
    setup(fx, { files: ['tests/other.test.ts'] })
    const inDiff = cli(fx, ['ci', 'rerun', 'pr-5', '--workflow', 'ci-x64.yml'])
    expect(inDiff.code).toBe(13)
    expect(inDiff.err).toContain('tests/other.test.ts')
    setup(fx)
    expect(cli(fx, ['ci', 'rerun', 'pr-5', '--workflow', 'ci-windows.yml']).code).toBe(1)
    expect(cli(fx, ['ci', 'rerun', 'pr-5', '--workflow', 'x.yml']).code).toBe(1)
    expect(cli(fx, ['ci', 'rerun', 'pr-5']).code).toBe(1)
    setup(fx, { permission: 'read' })
    expect(cli(fx, ['ci', 'rerun', 'pr-5', '--workflow', 'ci-x64.yml']).code).toBe(9)
    setup(fx, { runs: [{ databaseId: 77, conclusion: 'success' }] })
    expect(cli(fx, ['ci', 'rerun', 'pr-5', '--workflow', 'ci-x64.yml']).code).toBe(13)
    expect(writes(fx)).toEqual([])
    expect(ledger(fx, 'pr-5')).toBeNull()
  })

  it('sees a failing file that is beyond the first 100 files of the diff, and a renamed file by its old name (fix 3)', () => {
    const fx = fixture()
    const many = [...Array.from({ length: 100 }, (_, i) => `src/f${i}.ts`), 'tests/other.test.ts']
    setup(fx, { files: many })
    const r = cli(fx, ['ci', 'rerun', 'pr-5', '--workflow', 'ci-x64.yml'])
    expect(r.code).toBe(13)
    expect(r.err).toContain('tests/other.test.ts')
    routes(fx, [
      { match: 'pr view 5', out: prView({ author: { login: 'PunkyGP' } }) },
      { match: 'api repos/{owner}/{repo}/pulls/5/files --paginate', out: JSON.stringify([{ filename: 'tests/moved.test.ts', previous_filename: 'tests/other.test.ts' }]) },
      { match: 'api repos/{owner}/{repo}/collaborators/PunkyGP/permission', out: 'write\n' },
      { match: 'run list --workflow ci-x64.yml', out: JSON.stringify([{ databaseId: 77, conclusion: 'failure' }]) },
      { match: 'run view 77 --log-failed', out: log }
    ])
    expect(cli(fx, ['ci', 'rerun', 'pr-5', '--workflow', 'ci-x64.yml']).code).toBe(13)
    expect(writes(fx)).toEqual([])
  })

  it('reruns a bump PR without asking for a permission, and a failure without a FAIL line', () => {
    const fx = fixture()
    routes(fx, [
      { match: 'pr view 5', out: prView() },
      { match: 'api repos/{owner}/{repo}/pulls/5/files --paginate', out: JSON.stringify(BUMP_FILES.map((filename) => ({ filename }))) },
      { match: 'run list --workflow ci.yml', out: JSON.stringify([{ databaseId: 77, conclusion: 'failure' }]) },
      { match: 'run view 77 --log-failed', out: 'npm ERR! something\n' },
      { match: 'run rerun 77 --failed', out: '' }
    ])
    const r = cli(fx, ['ci', 'rerun', 'pr-5', '--workflow', 'ci.yml'])
    expect(r.code, r.err).toBe(0)
    expect(calls(fx).some((c) => c.includes('collaborators'))).toBe(false)
  })
})

describe.skipIf(process.platform === 'win32')('merge auto (rule 3)', () => {
  const ci = [{ __typename: 'CheckRun', name: 'ci-mac', status: 'COMPLETED', conclusion: 'SUCCESS' }]
  const listed = (n: number) => ({ number: n, author: { login: 'PunkyGP' }, baseRefName: 'main', isDraft: false, isCrossRepository: false, reviewDecision: 'APPROVED', autoMergeRequest: null, headRefOid: HEAD, statusCheckRollup: ci })
  const reviewed = [{ user: { login: 'waldo1001' }, state: 'APPROVED', commit_id: HEAD, submitted_at: '2026-12-21T10:00:00Z' }]

  it('enables auto-merge for each ready PR, one failure does not stop the next, always with --match-head-commit', () => {
    const fx = fixture()
    routes(fx, [
      { match: 'api user --jq .login', out: 'waldo1001\n' },
      { match: 'pr list --state open --limit 200 --json number,author,baseRefName,isDraft,isCrossRepository,reviewDecision,autoMergeRequest,headRefOid,statusCheckRollup', out: JSON.stringify([listed(1), listed(2), { ...listed(3), reviewDecision: 'REVIEW_REQUIRED' }, { ...listed(4), author: { login: 'waldo1001' } }]) },
      { match: 'api repos/{owner}/{repo}/collaborators/PunkyGP/permission', out: 'write\n' },
      { match: 'api repos/{owner}/{repo}/pulls/1/reviews --paginate', out: JSON.stringify(reviewed) },
      { match: 'api repos/{owner}/{repo}/pulls/2/reviews --paginate', out: JSON.stringify(reviewed) },
      { match: 'api repos/{owner}/{repo}/pulls/1 --jq .rebaseable', out: 'true\n' },
      { match: 'api repos/{owner}/{repo}/pulls/2 --jq .rebaseable', out: 'true\n' },
      { match: `pr merge 1 --auto --rebase --match-head-commit ${HEAD}`, code: 1, err: 'merge refused' },
      { match: `pr merge 2 --auto --rebase --match-head-commit ${HEAD}`, out: '' }
    ])
    const r = cli(fx, ['merge', 'auto'])
    expect(r.code, r.err).toBe(0)
    const out = JSON.parse(r.out)
    expect(out.enabled).toEqual([2])
    expect(out.failed).toHaveLength(1)
    expect(out.failed[0].pr).toBe(1)
    expect(out.failed[0].why).toContain('merge refused')
    const merges = calls(fx).filter((c) => c.startsWith('pr merge'))
    expect(merges).toHaveLength(2)
    for (const m of merges) {
      expect(m).toContain('--match-head-commit')
      expect(m).not.toContain('--admin')
      expect(m).not.toContain('--delete-branch')
    }
  })

  it('enables nothing for a PR whose approval is of another commit, and for a stranger', () => {
    const fx = fixture()
    routes(fx, [
      { match: 'api user --jq .login', out: 'waldo1001\n' },
      { match: 'pr list --state open', out: JSON.stringify([listed(1), { ...listed(2), author: { login: 'torvalds' } }]) },
      { match: 'api repos/{owner}/{repo}/collaborators/PunkyGP/permission', out: 'write\n' },
      { match: 'api repos/{owner}/{repo}/collaborators/torvalds/permission', out: 'read\n' },
      { match: 'api repos/{owner}/{repo}/pulls/1/reviews --paginate', out: JSON.stringify([{ ...reviewed[0], commit_id: OTHER }]) },
      { match: 'api repos/{owner}/{repo}/pulls/2/reviews --paginate', out: JSON.stringify(reviewed) }
    ])
    const r = cli(fx, ['merge', 'auto'])
    expect(r.code, r.err).toBe(0)
    expect(JSON.parse(r.out)).toEqual({ enabled: [], failed: [] })
    expect(writes(fx)).toEqual([])
  })
})

describe('mergeMethod (slice 208a, P2)', () => {
  it('gives rebase for true, squash for false and null for everything else', () => {
    expect(mergeMethod(true)).toBe('rebase')
    expect(mergeMethod(false)).toBe('squash')
    for (const v of [null, undefined, 'x', 'true', 0, 1]) expect(mergeMethod(v), String(v)).toBeNull()
  })
})

describe.skipIf(process.platform === 'win32')('merge method (slice 208a, P2)', () => {
  const ci = [{ __typename: 'CheckRun', name: 'ci-mac', status: 'COMPLETED', conclusion: 'SUCCESS' }]
  const row = { number: 5, author: { login: 'PunkyGP' }, baseRefName: 'main', isDraft: false, isCrossRepository: false, reviewDecision: 'APPROVED', autoMergeRequest: null, headRefOid: HEAD, statusCheckRollup: ci }
  const reviewed = [{ user: { login: 'waldo1001' }, state: 'APPROVED', commit_id: HEAD, submitted_at: '2026-12-21T10:00:00Z' }]
  const REBASEABLE = 'api repos/{owner}/{repo}/pulls/5 --jq .rebaseable'
  const auto = (fx: Fx, rebaseable: string) =>
    routes(fx, [
      { match: 'api user --jq .login', out: 'waldo1001\n' },
      { match: 'pr list --state open', out: JSON.stringify([row]) },
      { match: 'api repos/{owner}/{repo}/collaborators/PunkyGP/permission', out: 'write\n' },
      { match: 'api repos/{owner}/{repo}/pulls/5/reviews --paginate', out: JSON.stringify(reviewed) },
      { match: REBASEABLE, out: rebaseable },
      { match: 'pr merge 5 --auto', out: '' }
    ])
  const view = JSON.stringify({ state: 'OPEN', baseRefName: 'main', headRefOid: HEAD, statusCheckRollup: [{ name: 'ci-mac', status: 'COMPLETED', conclusion: 'SUCCESS' }] })
  const check = (fx: Fx, rebaseable: string) => {
    routes(fx, [{ match: 'pr view 5', out: view }, { match: REBASEABLE, out: rebaseable }])
    expect(cli(fx, ['ledger', 'set', 'pr-5', '--verdict', 'LAND', '--judged-head', HEAD]).code).toBe(0)
    return cli(fx, ['merge', 'check', 'pr-5'])
  }

  it('merge check prints squash for rebaseable false and rebase for true', () => {
    const fx = fixture()
    const squash = check(fx, 'false\n')
    expect(squash.code, squash.err).toBe(0)
    expect(JSON.parse(squash.out)).toEqual({ head: HEAD, method: 'squash' })
    const rebase = check(fx, 'true\n')
    expect(rebase.code, rebase.err).toBe(0)
    expect(JSON.parse(rebase.out)).toEqual({ head: HEAD, method: 'rebase' })
  })

  it('merge check exits 13 when GitHub has not computed rebaseable after one more read', () => {
    const fx = fixture()
    const r = check(fx, 'null\n')
    expect(r.code).toBe(13)
    expect(r.err).toContain('GitHub has not computed whether pr-5 can be rebased; try again')
    expect(calls(fx).filter((c) => c === REBASEABLE)).toHaveLength(2)
  })

  it('merge auto uses --squash for rebaseable false', () => {
    const fx = fixture()
    auto(fx, 'false\n')
    const r = cli(fx, ['merge', 'auto'])
    expect(r.code, r.err).toBe(0)
    expect(JSON.parse(r.out)).toEqual({ enabled: [5], failed: [] })
    expect(calls(fx)).toContain(`pr merge 5 --auto --squash --match-head-commit ${HEAD}`)
  })

  it('merge auto skips a PR whose rebaseable is unknown after one more read, with no merge call', () => {
    const fx = fixture()
    auto(fx, 'null\n')
    const r = cli(fx, ['merge', 'auto'])
    expect(r.code, r.err).toBe(0)
    expect(JSON.parse(r.out)).toEqual({ enabled: [], failed: [{ pr: 5, why: 'rebaseable unknown' }] })
    expect(calls(fx).filter((c) => c.startsWith('pr merge'))).toEqual([])
    expect(calls(fx).filter((c) => c === REBASEABLE)).toHaveLength(2)
  })
})

describe.skipIf(process.platform === 'win32')('merge check (rule 6)', () => {
  const REBASE5 = { match: 'api repos/{owner}/{repo}/pulls/5 --jq .rebaseable', out: 'true\n' }
  const view = (over: Record<string, unknown> = {}) =>
    JSON.stringify({ state: 'OPEN', baseRefName: 'main', headRefOid: HEAD, statusCheckRollup: [{ name: 'ci-mac', status: 'COMPLETED', conclusion: 'SUCCESS' }], ...over })

  it('prints the head when the verdict was judged on it and ci-mac is green, else exits 13 with the reason', () => {
    const fx = fixture()
    routes(fx, [REBASE5, { match: 'pr view 5', out: view() }])
    expect(cli(fx, ['ledger', 'set', 'pr-5', '--verdict', 'LAND', '--judged-head', HEAD]).code).toBe(0)
    const ok = cli(fx, ['merge', 'check', 'pr-5'])
    expect(ok.code, ok.err).toBe(0)
    expect(JSON.parse(ok.out)).toEqual({ head: HEAD, method: 'rebase' })

    expect(cli(fx, ['ledger', 'set', 'pr-5', '--judged-head', OTHER]).code).toBe(0)
    const stale = cli(fx, ['merge', 'check', 'pr-5'])
    expect(stale.code).toBe(13)
    expect(stale.err).toMatch(/judged/)
    expect(cli(fx, ['ledger', 'set', 'pr-5', '--judged-head', HEAD, '--verdict', 'FIX']).code).toBe(0)
    expect(cli(fx, ['merge', 'check', 'pr-5']).code).toBe(13)
    expect(cli(fx, ['ledger', 'set', 'pr-5', '--verdict', 'READY']).code).toBe(0)
    expect(cli(fx, ['merge', 'check', 'pr-5']).code).toBe(0)
    // the verdict is compared as the bare word the ledger stores (the first field of verdict.md)
    expect(cli(fx, ['ledger', 'set', 'pr-5', '--verdict', 'READY but not really']).code).toBe(0)
    expect(cli(fx, ['merge', 'check', 'pr-5']).code).toBe(13)
    expect(cli(fx, ['ledger', 'set', 'pr-5', '--verdict', 'READY']).code).toBe(0)

    routes(fx, [REBASE5, { match: 'pr view 5', out: view({ statusCheckRollup: [{ name: 'ci-mac', status: 'IN_PROGRESS' }] }) }])
    const pending = cli(fx, ['merge', 'check', 'pr-5'])
    expect(pending.code).toBe(13)
    expect(pending.err).toContain('ci-mac')
    // a mixed result is not a success (fix 2)
    const mixed = (...conclusions: (string | null)[]) =>
      view({ statusCheckRollup: conclusions.map((c) => (c === null ? { name: 'ci-mac', status: 'IN_PROGRESS' } : { name: 'ci-mac', status: 'COMPLETED', conclusion: c })) })
    routes(fx, [REBASE5, { match: 'pr view 5', out: mixed('FAILURE', 'SUCCESS') }])
    expect(cli(fx, ['merge', 'check', 'pr-5']).code).toBe(13)
    routes(fx, [REBASE5, { match: 'pr view 5', out: mixed(null, 'SUCCESS') }])
    expect(cli(fx, ['merge', 'check', 'pr-5']).code).toBe(13)
    routes(fx, [REBASE5, { match: 'pr view 5', out: mixed('SUCCESS', 'SUCCESS') }])
    expect(cli(fx, ['merge', 'check', 'pr-5']).code).toBe(0)
    routes(fx, [REBASE5, { match: 'pr view 5', out: view({ statusCheckRollup: [] }) }])
    expect(cli(fx, ['merge', 'check', 'pr-5']).code).toBe(13)
    routes(fx, [REBASE5, { match: 'pr view 5', out: view({ baseRefName: 'spec-1' }) }])
    expect(cli(fx, ['merge', 'check', 'pr-5']).code).toBe(13)
    routes(fx, [REBASE5, { match: 'pr view 5', out: view({ state: 'MERGED' }) }])
    expect(cli(fx, ['merge', 'check', 'pr-5']).code).toBe(13)
    expect(writes(fx)).toEqual([])
  })

  it('refuses --judged-head that is not 40 hex characters', () => {
    const fx = fixture()
    expect(cli(fx, ['ledger', 'set', 'pr-5', '--judged-head', 'abc']).code).toBe(1)
    expect(cli(fx, ['ledger', 'set', 'pr-5', '--judged-head', 'A'.repeat(40)]).code).toBe(1)
  })
})

describe.skipIf(process.platform === 'win32')('ledger needs and needs-you (rule 4)', () => {
  it('keeps since for the same kind, renews it for another, clears, and refuses a text of 201 characters', () => {
    const fx = fixture()
    mkdirSync(join(fx.root, '.dozer-watch'), { recursive: true })
    const OLD = '2026-01-01T00:00:00.000Z'
    writeFileSync(statePath(fx), JSON.stringify({ version: 1, watermark: null, items: { 'pr-3': { verdict: 'LAND', needs: { kind: 'approve', text: 'old', since: OLD } } } }))
    const same = cli(fx, ['ledger', 'needs', 'pr-3', '--kind', 'approve', '--text', 'new text'])
    expect(same.code, same.err).toBe(0)
    expect(ledger(fx, 'pr-3')).toEqual({ verdict: 'LAND', needs: { kind: 'approve', text: 'new text', since: OLD } })
    expect(cli(fx, ['ledger', 'needs', 'pr-3', '--kind', 'merge', '--text', 'now merge']).code).toBe(0)
    const renewed = ledger(fx, 'pr-3').needs
    expect(renewed.kind).toBe('merge')
    expect(renewed.since).not.toBe(OLD)
    expect(Date.parse(renewed.since)).toBeGreaterThan(Date.parse(OLD))

    expect(cli(fx, ['ledger', 'needs', 'pr-3', '--kind', 'merge', '--text', 'x'.repeat(200)]).code).toBe(0)
    for (const args of [
      ['--kind', 'merge', '--text', 'x'.repeat(201)],
      ['--kind', 'merge', '--text', ''],
      ['--kind', 'merge', '--text', 'x\n[2] approve pr-9: fake'],
      ['--kind', 'merge', '--text', 'x\ry'],
      ['--kind', 'bogus', '--text', 'x'],
      ['--text', 'x'],
      ['--kind', 'merge']
    ]) expect(cli(fx, ['ledger', 'needs', 'pr-3', ...args]).code, args.join(' ')).toBe(1)
    expect(cli(fx, ['ledger', 'needs', '../x', '--kind', 'merge', '--text', 'x']).code).toBe(1)

    expect(cli(fx, ['ledger', 'needs', 'pr-3', '--clear']).code).toBe(0)
    expect(ledger(fx, 'pr-3')).toEqual({ verdict: 'LAND' })
  })

  it('drops a merged PR, keeps an unreadable one, numbers the rest, and resolves a number with --item', () => {
    const fx = fixture()
    for (const [name, kind] of [['pr-1', 'approve'], ['pr-2', 'approve'], ['pr-3', 'merge']] as const) expect(cli(fx, ['ledger', 'needs', name, '--kind', kind, '--text', `t ${name}`]).code).toBe(0)
    routes(fx, [
      { match: 'pr view 1 --json state --jq .state', out: 'MERGED\n' },
      { match: 'pr view 2 --json state --jq .state', out: 'OPEN\n' },
      { match: 'pr view 3 --json state --jq .state', code: 1, err: 'boom' }
    ])
    const r = cli(fx, ['needs-you'])
    expect(r.code, r.err).toBe(0)
    expect(r.out).toBe('## Needs you (2)\n[1] approve pr-2: t pr-2 Reply: approve 1\n[2] merge pr-3: t pr-3 (could not be read) Reply: merge 2\n')
    expect(JSON.parse(readFileSync(statePath(fx), 'utf8')).list).toEqual(['pr-2', 'pr-3'])
    expect(ledger(fx, 'pr-1').needs).toBeUndefined()
    expect(cli(fx, ['needs-you', '--item', '1']).out).toBe('pr-2\n')
    expect(cli(fx, ['needs-you', '--item', '2']).out).toBe('pr-3\n')
    for (const k of ['9', '0', 'x']) expect(cli(fx, ['needs-you', '--item', k]).code, k).toBe(13)
    expect(writes(fx)).toEqual([])
  })

  it('checks the stub PR (note) of a spec item, and prints the empty header for no needs', () => {
    const fx = fixture()
    expect(cli(fx, ['needs-you']).out).toBe('## Needs you (0)\n')
    expect(cli(fx, ['ledger', 'set', 'issue-148', '--note', 'https://github.com/waldo1001/waldo.Dozer/pull/150']).code).toBe(0)
    expect(cli(fx, ['ledger', 'needs', 'issue-148', '--kind', 'spec', '--text', 'stub open']).code).toBe(0)
    routes(fx, [{ match: 'pr view 150 --json state --jq .state', out: 'OPEN\n' }])
    expect(cli(fx, ['needs-you']).out).toBe('## Needs you (1)\n[1] spec issue-148: stub open Reply: grill it with dozer-spec\n')
    routes(fx, [{ match: 'pr view 150 --json state --jq .state', out: 'MERGED\n' }])
    expect(cli(fx, ['needs-you']).out).toBe('## Needs you (0)\n')
  })
})

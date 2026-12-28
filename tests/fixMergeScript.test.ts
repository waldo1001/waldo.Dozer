import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fixComment, NEO_LINE } from '../scripts/lib/fixMerge.mjs'
import { rmGitTree } from './fakes/rmGitTree'

// Slice 251a: scripts/fix-merge.mjs. A copy of the script in a scratch checkout whose `origin` is a local bare repo, and a fake `gh`: no
// network, nothing is posted on GitHub, and GIT_ALLOW_PROTOCOL keeps git from reaching one.
const root = resolve(__dirname, '..')
const PR = 30
const BRANCH = 'fix/12-crash-on-empty-name'
const REPO = 'waldo1001/waldo.Dozer'
const DOC = 'src/renderer/src/chat/docLink.ts'
const DOC_TEST = 'tests/docLink.test.ts'
const HELPER_TEST = 'tests/viaHelper.test.ts'
const OLD = 'b'.repeat(40)
const COPIED = ['fix-merge.mjs', 'changelog-release.mjs', ...['fixMerge', 'prHead', 'bumpMerge', 'bumpReread', 'githubWatch', 'sliceQueue', 'operatorRelease'].map((n) => `lib/${n}.mjs`)]

const made: string[] = []
const temp = (): string => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'fix-merge-')))
  made.push(dir)
  return dir
}
// The scratch repos hold git objects, which git makes read-only; Windows refuses to unlink those (EPERM). No tree here holds a link.
afterAll(() => {
  for (const dir of made.splice(0)) rmGitTree(dir)
})

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', '-c', 'core.autocrlf=false', ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, GIT_ALLOW_PROTOCOL: 'file' }
  })
  if (r.status !== 0) throw new Error(r.stderr)
  return r.stdout.trim()
}

// The fake `gh`: answers from the data file, pages only with --paginate, and writes down every call and every POST.
const FAKE_GH = `import { appendFileSync, existsSync, readFileSync } from 'node:fs'
const lines = (file) => (existsSync(file) ? readFileSync(file, 'utf8').split('\\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
const d = JSON.parse(readFileSync(process.env.FAKE_DATA, 'utf8'))
const a = process.argv.slice(2)
const before = lines(process.env.FAKE_LOG)
appendFileSync(process.env.FAKE_LOG, JSON.stringify(a) + '\\n')
const die = (status) => { process.stderr.write('gh: the fake says no (HTTP ' + status + ')\\n'); process.exit(1) }
if (a[0] === 'pr') {
  const pr = d.prs[a[2]]
  if (!pr || pr.httpError) die(pr ? pr.httpError : 404)
  const fields = a[a.indexOf('--json') + 1].split(',')
  const out = Object.fromEntries(fields.map((f) => [f, pr[f]]))
  for (const field of ['mergeable', 'headRefOid']) {
    const reads = pr[field + 'Reads']
    const nth = before.filter((c) => c[0] === 'pr' && c[2] === a[2] && c[4].split(',').includes(field)).length
    if (reads && fields.includes(field)) out[field] = reads[Math.min(nth, reads.length - 1)]
  }
  process.stdout.write(JSON.stringify(out))
} else if (a.includes('POST')) {
  appendFileSync(process.env.FAKE_POSTED, JSON.stringify(a) + '\\n')
} else {
  const path = a.find((x) => x.startsWith('repos/'))
  const route = d.api[path]
  if (route === undefined || route.httpError) die(route ? route.httpError : 404)
  const jq = a.includes('--jq') ? a[a.indexOf('--jq') + 1] : null
  if (jq === null) process.stdout.write(JSON.stringify(route))
  else {
    const key = /^\\.(\\w*)\\[\\]/.exec(jq)[1]
    const pages = route.pages ?? [route]
    for (const page of a.includes('--paginate') ? pages : pages.slice(0, 1)) for (const item of key ? page[key] : page) console.log(JSON.stringify(item))
    if (path.includes('/comments')) for (const c of lines(process.env.FAKE_POSTED)) console.log(JSON.stringify({ user: { login: 'github-actions[bot]' }, body: c.at(-1).slice('body='.length) }))
  }
}
`

interface Data {
  prs: Record<string, Record<string, unknown>>
  api: Record<string, unknown>
}

const WAYS = {
  repo: 'repos/{owner}/{repo}',
  variable: 'repos/{owner}/{repo}/actions/variables/FIX_MERGE',
  headPulls: `repos/{owner}/{repo}/pulls?head={owner}:${encodeURIComponent(BRANCH)}&state=all&per_page=100`,
  prEvents: `repos/{owner}/{repo}/issues/${PR}/events?per_page=100`,
  activity: `repos/{owner}/{repo}/activity?ref=refs/heads/${BRANCH}&per_page=100`,
  issue: 'repos/{owner}/{repo}/issues/12',
  issueEvents: 'repos/{owner}/{repo}/issues/12/events?per_page=100',
  prAsIssue: `repos/{owner}/{repo}/issues/${PR}`,
  authorPermission: 'repos/{owner}/{repo}/collaborators/reporter/permission',
  reviews: `repos/{owner}/{repo}/pulls/${PR}/reviews?per_page=100`,
  reviewerPermission: 'repos/{owner}/{repo}/collaborators/reviewer/permission',
  ciOfMain: 'repos/{owner}/{repo}/actions/workflows/ci.yml/runs?branch=main&event=push&status=completed&per_page=100',
  releases: 'repos/{owner}/{repo}/actions/workflows/operator-release.yml/runs?per_page=100',
  closed: 'repos/{owner}/{repo}/pulls?state=closed&per_page=100',
  comments: `repos/{owner}/{repo}/issues/${PR}/comments?per_page=100`
}

const JOBS = [['ci.yml', 'ci-mac'], ['ci-x64.yml', 'build'], ['ci-windows.yml', 'windows'], ['bump-gates.yml', 'codex-protocol'], ['fix-gates.yml', 'red-on-main']]
/** A time `hours` ago, as GitHub writes it. */
const ago = (hours: number): string => new Date(Date.now() - hours * 3_600_000).toISOString().replace(/\.\d+Z$/, 'Z')

/** What GitHub would say about a fix PR at `head` for which every gate holds. */
function github(head: string): Data {
  const runs = JOBS.map(([file], i) => ({
    id: i + 1,
    path: `.github/workflows/${file}`,
    event: 'pull_request',
    head_branch: BRANCH,
    head_sha: head,
    status: 'completed',
    conclusion: 'success',
    created_at: ago(2),
    pull_requests: [{ number: PR, base: { ref: 'main' } }]
  }))
  const api: Record<string, unknown> = {
    [WAYS.repo]: { full_name: REPO },
    [WAYS.variable]: { name: 'FIX_MERGE', value: 'trusted' },
    [`repos/{owner}/{repo}/actions/runs?head_sha=${head}&per_page=100`]: { workflow_runs: runs },
    [WAYS.headPulls]: [{ number: PR }],
    [WAYS.prEvents]: [{ id: 1, event: 'labeled', actor: { login: 'waldo1001' }, label: { name: 'bug' } }],
    [WAYS.activity]: [{ actor: { login: 'waldo1001' }, after: head, activity_type: 'push' }],
    [WAYS.issue]: { state: 'open', labels: [{ name: 'bug' }], body: null, user: { login: 'reporter' } },
    [WAYS.issueEvents]: [],
    [WAYS.prAsIssue]: { state: 'open', labels: [], pull_request: {}, user: { login: 'waldo1001' } },
    [WAYS.authorPermission]: { permission: 'write' },
    [WAYS.reviews]: [{ id: 1, user: { login: 'reviewer' }, state: 'APPROVED' }],
    [WAYS.reviewerPermission]: { permission: 'write' },
    [`repos/{owner}/{repo}/commits/${head}/statuses?per_page=100`]: [{ id: 5, context: 'dozer/fix-review', state: 'success', creator: { login: 'waldo1001' }, created_at: ago(1) }],
    [WAYS.ciOfMain]: { workflow_runs: [{ conclusion: 'cancelled', html_url: 'https://run/0' }, { conclusion: 'success', html_url: 'https://run/ci' }] },
    [WAYS.releases]: { workflow_runs: [{ status: 'completed', html_url: 'https://run/release' }] },
    [WAYS.closed]: [{ number: 29, merged_at: ago(1), head: { ref: 'fix/9-older' } }],
    [WAYS.comments]: []
  }
  JOBS.forEach(([, job], i) => (api[`repos/{owner}/{repo}/actions/runs/${i + 1}/jobs?per_page=100`] = { jobs: [{ name: job, status: 'completed', conclusion: 'success' }] }))
  const pr = {
    author: { login: 'waldo1001' },
    autoMergeRequest: null,
    baseRefName: 'main',
    body: `Fixes #12\r\n\r\n${NEO_LINE}\r\n`,
    closingIssuesReferences: [{ number: 12, repository: { name: 'waldo.Dozer', owner: { login: 'waldo1001' } } }],
    headRefName: BRANCH,
    headRefOid: head,
    isCrossRepository: false,
    isDraft: false,
    mergeable: 'MERGEABLE',
    state: 'OPEN',
    title: 'Fix #12: a crash on an empty name'
  }
  return { prs: { [PR]: pr, 29: { mergedBy: { login: 'waldo1001' } } }, api }
}

interface Ran {
  status: number | null
  out: string
  err: string
  calls: string[][]
  posts: string[][]
}
type Env = Record<string, string | undefined>

/** `origin` holds main (tagged v1.3.2) and the branch of the fix; `checkout` holds a copy of the script and has fetched once, as a clone. */
function setup() {
  const origin = temp()
  git(origin, 'init', '-q', '--bare', '-b', 'main')
  const work = temp()
  git(work, 'init', '-q', '-b', 'main')
  git(work, 'remote', 'add', 'origin', origin)
  const checkout = temp()
  git(checkout, 'init', '-q', '-b', 'main')
  git(checkout, 'remote', 'add', 'origin', origin)
  for (const file of COPIED) {
    mkdirSync(dirname(join(checkout, 'scripts', file)), { recursive: true })
    copyFileSync(join(root, 'scripts', file), join(checkout, 'scripts', file))
  }
  const fake = join(temp(), 'gh.mjs')
  writeFileSync(fake, FAKE_GH)
  const posted = join(temp(), 'posted')

  const commit = (files: Record<string, string>, message = 'change'): string => {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(dirname(join(work, file)), { recursive: true })
      writeFileSync(join(work, file), text)
      git(work, 'add', file)
    }
    git(work, 'commit', '-q', '-m', message)
    return git(work, 'rev-parse', 'HEAD')
  }
  /** The head of the PR, as last pushed. */
  let pushed = ''
  const head = (): string => pushed
  const push = (): string => {
    git(work, 'push', '-q', '--force', 'origin', `HEAD:refs/heads/${BRANCH}`, `HEAD:refs/pull/${PR}/head`)
    pushed = git(work, 'rev-parse', 'HEAD')
    return pushed
  }
  /** A commit on main, which may also move files or folders; the branch of the fix stays checked out. */
  const moveMain = (files: Record<string, string>, moves: [string, string][] = []): string => {
    git(work, 'checkout', '-q', 'main')
    for (const [from, to] of moves) {
      mkdirSync(dirname(join(work, to)), { recursive: true })
      git(work, 'mv', from, to)
    }
    const sha = commit(files, 'main moved')
    git(work, 'push', '-q', 'origin', 'main')
    git(work, 'checkout', '-q', BRANCH)
    return sha
  }

  commit({
    VERSION: '1.3.2\n',
    'CHANGELOG.md': '## Unreleased\n\n## 1.3.2\n\n- One.\n',
    'src/main/index.ts': 'export const main = 1\n',
    [DOC]: 'export const docLink = (s: string): string => s\n',
    [DOC_TEST]: "import { docLink } from '../src/renderer/src/chat/docLink'\n",
    'tests/fakes/main.ts': "export * from '../../src/main/index'\n",
    [HELPER_TEST]: "import './fakes/main'\nimport '../src/renderer/src/chat/docLink'\n"
  }, 'main')
  git(work, 'tag', 'v1.3.2')
  git(work, 'push', '-q', 'origin', 'main', 'refs/tags/v1.3.2')
  git(checkout, 'fetch', '-q', 'origin')
  git(work, 'checkout', '-q', '-b', BRANCH)
  commit({
    'CHANGELOG.md': '## Unreleased\n\n- A crash is fixed.\n\n## 1.3.2\n\n- One.\n',
    [DOC]: 'export const docLink = (s: string): string => s.trim()\n',
    [DOC_TEST]: "import { docLink } from '../src/renderer/src/chat/docLink'\n// trims\n"
  }, 'fix')
  push()

  /** `fix-merge.mjs <args>` with a fake `gh` that answers `github(head)` after `change`. */
  function run(args: string[], change: (d: Data) => void = () => {}, env: Env = {}): Ran {
    const dir = temp()
    const data = github(head())
    change(data)
    writeFileSync(join(dir, 'data.json'), JSON.stringify(data))
    const log = join(dir, 'log')
    const r = spawnSync(process.execPath, [join(checkout, 'scripts', 'fix-merge.mjs'), ...args], {
      encoding: 'utf8',
      env: {
        ...process.env,
        FIX_MERGE_GH: fake,
        FAKE_DATA: join(dir, 'data.json'),
        FAKE_LOG: log,
        FAKE_POSTED: posted,
        FIX_MERGE_RETRY_MS: '1',
        FIX_MERGE: 'trusted',
        GIT_ALLOW_PROTOCOL: 'file',
        GITHUB_OUTPUT: '',
        REASONS: '',
        RUN_URL: 'https://run.example/1',
        ...env
      }
    })
    const read = (file: string): string[][] => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as string[]) : [])
    return { status: r.status, out: r.stdout, err: r.stderr, calls: read(log), posts: read(posted) }
  }
  const verdict = (change?: (d: Data) => void, env?: Env): Ran => run(['verdict', '--pr', String(PR)], change, env)
  return { origin, work, checkout, head, commit, push, moveMain, run, verdict }
}

const reasonsOf = (r: Ran): string[] => {
  expect(r.err).toBe('')
  expect(r.status).toBe(0)
  return (JSON.parse(r.out) as { reasons: string[] }).reasons
}
const DRY = 'dry run: every gate holds, waldo merges'
const UNKNOWN = 'GitHub does not know yet whether the PR conflicts with main'

describe('scripts/fix-merge.mjs', { timeout: 120_000 }, () => {
  let shared: ReturnType<typeof setup>
  beforeAll(() => {
    shared = setup()
  }, 120_000)

  describe('verdict', () => {
    it('prints the JSON, exits 0 and writes ok, sha and reasons: with every gate holding only the dry run is left', () => {
      const out = join(temp(), 'output')
      const got = shared.verdict(undefined, { GITHUB_OUTPUT: out })
      expect(reasonsOf(got)).toEqual([DRY])
      expect(JSON.parse(got.out)).toEqual({ ok: false, sha: shared.head(), issue: 12, mode: 'dry', reasons: [DRY] })
      expect(readFileSync(out, 'utf8')).toBe(`ok=false\nsha=${shared.head()}\nreasons=${JSON.stringify([DRY])}\n`)
      expect(got.posts).toEqual([])
    })

    it('writes the issue and the title too when the PR may be merged (a copy with a higher HIGHEST_MODE)', () => {
      const repo = setup()
      const lib = join(repo.checkout, 'scripts', 'lib', 'fixMerge.mjs')
      const source = readFileSync(lib, 'utf8')
      expect(source).toContain("export const HIGHEST_MODE = 'dry'")
      writeFileSync(lib, source.replace("export const HIGHEST_MODE = 'dry'", "export const HIGHEST_MODE = 'trusted'"))
      const out = join(temp(), 'output')
      expect(reasonsOf(repo.verdict(undefined, { GITHUB_OUTPUT: out }))).toEqual([])
      expect(readFileSync(out, 'utf8')).toBe(`ok=true\nsha=${repo.head()}\nreasons=[]\nissue=12\ntitle=Fix #12: a crash on an empty name\n`)
    })

    it('exits 64 without --pr, with another one and for another command', () => {
      for (const args of [['verdict'], ['verdict', '--pr'], ['verdict', '--pr', 'x'], ['verdict', '--pr', '0'], ['merge', '--pr', '30'], []]) {
        const got = shared.run(args)
        expect(got, args.join(' ')).toMatchObject({ status: 64, calls: [] })
        expect(got.err).toContain('usage: fix-merge.mjs')
      }
    })

    const fails = (way: string) => (d: Data) => void (d.api[way] = { httpError: 500 })
    it.each<[string, (d: Data) => void]>([
      ['the PR', (d) => (d.prs[PR] = { httpError: 500 })],
      ['the repository', fails(WAYS.repo)],
      ['the PRs of the branch', fails(WAYS.headPulls)],
      ['its own number from an empty list of the PRs of the branch', (d) => (d.api[WAYS.headPulls] = [])],
      ['its own number from a list of the PRs of the branch without it', (d) => (d.api[WAYS.headPulls] = [{ number: 9 }])],
      ['the events of the PR', fails(WAYS.prEvents)],
      ['who pushed', fails(WAYS.activity)],
      ['the issue', fails(WAYS.issue)],
      ['the events of the issue', fails(WAYS.issueEvents)],
      ['the labels of the PR', fails(WAYS.prAsIssue)],
      ['the permission of the author', fails(WAYS.authorPermission)],
      ['the reviews', fails(WAYS.reviews)],
      ['the permission of a reviewer', fails(WAYS.reviewerPermission)],
      ['the runs', (d) => void (d.api[Object.keys(d.api).find((k) => k.includes('/actions/runs?'))!] = { httpError: 500 })],
      ['the jobs', fails('repos/{owner}/{repo}/actions/runs/5/jobs?per_page=100')],
      ['the statuses', (d) => void (d.api[Object.keys(d.api).find((k) => k.includes('/statuses?'))!] = { httpError: 500 })],
      ['CI of main', fails(WAYS.ciOfMain)],
      ['a CI of main that never finished', (d) => (d.api[WAYS.ciOfMain] = { workflow_runs: [{ conclusion: 'cancelled', html_url: 'x' }] })],
      ['the releases', fails(WAYS.releases)],
      ['the closed PRs', fails(WAYS.closed)],
      ['who merged a landed fix', (d) => (d.prs[29] = { httpError: 500 })]
    ])('exits 2 when %s cannot be read', (_, change) => {
      const got = shared.verdict(change)
      expect(got).toMatchObject({ status: 2, out: '' })
      expect(got.err).toContain('fix-merge: #30 could not be read')
    })

    it('exits 2 when git cannot fetch the PR', () => {
      const repo = setup()
      git(repo.origin, 'update-ref', '-d', `refs/pull/${PR}/head`)
      const got = repo.verdict()
      expect(got.status).toBe(2)
      expect(got.err).toContain('fix-merge: #30 could not be read')
    })

    it('reads the variable only without env FIX_MERGE: 404 is off, another failure exit 2', () => {
      const noEnv = { FIX_MERGE: undefined }
      const got = shared.verdict(undefined, noEnv)
      expect(JSON.parse(got.out)).toMatchObject({ mode: 'dry', reasons: [DRY] })
      const gone = shared.verdict((d) => (d.api[WAYS.variable] = { httpError: 404 }), noEnv)
      expect(JSON.parse(gone.out)).toMatchObject({ mode: 'off' })
      expect(reasonsOf(gone)).toEqual(['fix merge is off (FIX_MERGE is "", the highest mode is dry)'])
      expect(shared.verdict((d) => (d.api[WAYS.variable] = { httpError: 500 }), noEnv).status).toBe(2)
      const empty = shared.verdict(undefined, { FIX_MERGE: '' })
      expect(JSON.parse(empty.out)).toMatchObject({ mode: 'off' })
      expect(empty.calls.some((c) => c.includes(WAYS.variable))).toBe(false)
    })

    // A tag `origin/main` wins over the branch of that name, and a full checkout fetches it.
    it('is not fooled by a tag named origin/main below the commit that changes main code', () => {
      const repo = setup()
      const below = repo.commit({ 'src/main/index.ts': 'export const main = 2\n' }, 'more')
      repo.commit({ 'CHANGELOG.md': '## Unreleased\n\n- A crash is fixed.\n- Another.\n\n## 1.3.2\n\n- One.\n' }, 'head')
      repo.push()
      git(repo.work, 'push', '-q', 'origin', `${below}:refs/tags/origin/main`)
      git(repo.checkout, 'fetch', '-q', 'origin')
      expect(git(repo.checkout, 'rev-parse', 'refs/tags/origin/main')).toBe(below)
      expect(reasonsOf(repo.verdict())).toContain('src/main/index.ts goes to waldo: he merges this one')
    })

    it('sees a release tag that origin got after the checkout', () => {
      const repo = setup()
      const released = repo.moveMain({ VERSION: '1.3.3\n' })
      git(repo.work, 'push', '-q', 'origin', `${released}:refs/tags/v1.3.3`)
      expect(git(repo.checkout, 'tag', '-l', 'v1.3.3')).toBe('')
      expect(reasonsOf(repo.verdict())).toEqual([DRY])
      // Without the tag it is a release under way.
      repo.moveMain({ VERSION: '1.3.4\n' })
      expect(reasonsOf(repo.verdict())).toEqual(['main holds release 1.3.4, but the last tag is v1.3.3'])
    })

    const mergeableReads = (r: Ran): number => r.calls.filter((c) => c[0] === 'pr' && c[2] === String(PR) && c[4]!.split(',').includes('mergeable')).length

    it('asks again while an open PR says UNKNOWN, and only for mergeable', () => {
      const got = shared.verdict((d) => (d.prs[PR]!.mergeableReads = ['UNKNOWN', 'UNKNOWN', 'MERGEABLE']))
      expect(reasonsOf(got)).toEqual([DRY])
      expect(mergeableReads(got)).toBe(3)
      expect(got.calls.filter((c) => c[0] === 'pr' && c[4] === 'mergeable')).toHaveLength(2)

      const never = shared.verdict((d) => (d.prs[PR]!.mergeable = 'UNKNOWN'))
      expect(reasonsOf(never)).toEqual([UNKNOWN])
      expect(mergeableReads(never)).toBe(7)

      const merged = shared.verdict((d) => Object.assign(d.prs[PR]!, { mergeable: 'UNKNOWN', state: 'MERGED' }))
      expect(reasonsOf(merged)).toEqual(['the PR is not open (MERGED)', UNKNOWN])
      expect(mergeableReads(merged)).toBe(1)
    })

    it('takes a 404 of the permission of the author as no access, and of a reviewer as unreadable', () => {
      expect(reasonsOf(shared.verdict((d) => (d.api[WAYS.authorPermission] = { httpError: 404 })))).toEqual(['issue #12 was opened by reporter, who has no write access: waldo merges this one'])
      expect(shared.verdict((d) => (d.api[WAYS.reviewerPermission] = { httpError: 404 })).status).toBe(2)
    })

    it('reads every page of the activity list, also the creation of the branch', () => {
      const got = shared.verdict((d) => {
        const head = d.prs[PR]!.headRefOid
        d.api[WAYS.activity] = { pages: [[{ actor: { login: 'waldo1001' }, after: head, activity_type: 'push' }], [{ actor: { login: 'mallory' }, after: OLD, activity_type: 'branch_creation' }]] }
      })
      expect(reasonsOf(got)).toEqual([`mallory pushed to ${BRANCH}: waldo merges this one`])
    })

    it('takes an empty activity list as an answer, not as a failure', () => {
      expect(reasonsOf(shared.verdict((d) => (d.api[WAYS.activity] = [])))).toEqual([`the newest push GitHub shows for ${BRANCH} is not ${shared.head()}`])
    })

    it('reads an issue that is gone as no issue', () => {
      for (const httpError of [404, 410]) {
        expect(reasonsOf(shared.verdict((d) => (d.api[WAYS.issue] = { httpError })))).toEqual(['issue #12 does not exist'])
      }
    })

    it('reads the brakes, the base changes and the reviews', () => {
      const unlabeled = (id: number, login: string) => ({ id, event: 'unlabeled', actor: { login }, label: { name: 'waits: owner' } })
      const got = shared.verdict((d) => {
        d.api[WAYS.prAsIssue] = { state: 'open', labels: [{ name: 'waits: owner' }], pull_request: {}, user: { login: 'waldo1001' } }
        // The newest by its id decides, whatever the order of the list.
        d.api[WAYS.issueEvents] = [unlabeled(2, 'mallory'), unlabeled(1, 'waldo1001')]
        d.api[WAYS.prEvents] = [
          { id: 3, event: 'ready_for_review', actor: { login: 'mallory' } },
          { id: 4, event: 'base_ref_changed', actor: { login: 'mallory' } },
          { id: 5, event: 'unlabeled', actor: { login: 'mallory' }, label: { name: 'bug' } }
        ]
        d.api[WAYS.reviews] = [
          { id: 1, user: { login: 'reviewer' }, state: 'CHANGES_REQUESTED' },
          { id: 2, user: { login: 'passer-by' }, state: 'COMMENTED' }
        ]
      })
      expect(reasonsOf(got)).toEqual([
        'the base of the PR was changed',
        'the label waits: owner is on #30',
        'mallory took the label waits: owner off #12: only waldo1001 may',
        'mallory marked the draft ready: only waldo1001 may',
        'reviewer asked for changes'
      ])
      // No permission is asked of someone who only commented.
      expect(got.calls.some((c) => c.some((x) => x.includes('passer-by')))).toBe(false)
    })

    it('counts only the fix PRs that the Dozer App merged in the last 24 hours', () => {
      const older = ago(5)
      const landed = (by29: string, by28: string) => (d: Data) => {
        d.api[WAYS.closed] = [
          { number: 29, merged_at: ago(1), head: { ref: 'fix/9-older' } },
          { number: 28, merged_at: older, head: { ref: 'fix/8-old' } },
          { number: 27, merged_at: ago(30), head: { ref: 'fix/7-yesterday' } },
          { number: 26, merged_at: ago(1), head: { ref: 'feat/slice' } },
          { number: 25, merged_at: null, head: { ref: 'fix/5-closed' } }
        ]
        d.prs[29] = { mergedBy: { login: by29 } }
        d.prs[28] = { mergedBy: { login: by28 } }
      }
      const app = 'app/dozer-for-waldo-dozer'
      expect(reasonsOf(shared.verdict(landed(app, 'waldo1001')))).toEqual([DRY])
      const got = shared.verdict(landed(app, app))
      const next = new Date(Date.parse(older) + 24 * 3_600_000).toISOString().replace('.000Z', 'Z')
      expect(reasonsOf(got)).toEqual([`2 fixes landed without waldo in the last 24 hours; the next one can land after ${next}`])
      expect(got.calls.filter((c) => c[0] === 'pr' && c[2] !== String(PR)).map((c) => c[2])).toEqual(['29', '28'])
    })

    const waldos = (path: string): string => `${path} goes to waldo: he merges this one`

    // The PR may be behind main (2734), and the merge follows a rename: what it changes there is judged too (2725-2727).
    it('judges a file that main renamed also by the path that the merge changes', () => {
      const repo = setup()
      repo.moveMain({}, [[DOC, 'src/shared/docLink.ts']])
      expect(reasonsOf(repo.verdict())).toEqual([waldos('src/shared/docLink.ts')])
    })

    it('does the same for a folder that main moved while the PR adds a file to the old one, and no git setting hides it', () => {
      const repo = setup()
      repo.commit({ 'src/renderer/src/chat/extra.ts': 'export const extra = 1\n' }, 'a new file')
      repo.push()
      repo.moveMain({}, [['src/renderer/src/chat', 'src/shared/chat']])
      const moved = [waldos('src/shared/chat/docLink.ts'), waldos('src/shared/chat/extra.ts')]
      expect(reasonsOf(repo.verdict())).toEqual(moved)
      const off = { GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: 'diff.renames', GIT_CONFIG_VALUE_0: 'false', GIT_CONFIG_KEY_1: 'merge.directoryRenames', GIT_CONFIG_VALUE_1: 'false' }
      expect(reasonsOf(repo.verdict(undefined, off))).toEqual(moved)
    })

    it('never passes a test that main renamed on a text that it did not read', () => {
      const repo = setup()
      repo.moveMain({}, [[DOC_TEST, 'tests/docLinks.test.ts']])
      expect(reasonsOf(repo.verdict())).toEqual(['tests/docLinks.test.ts may not change in a fix: waldo merges this one'])
    })

    it('judges the tree of a merge that conflicts, and exits 2 when git cannot merge at all', () => {
      const repo = setup()
      repo.moveMain({ [DOC]: 'export const docLink = (s: string): string => s.toLowerCase()\n' })
      expect(reasonsOf(repo.verdict((d) => (d.prs[PR]!.mergeable = 'CONFLICTING')))).toEqual(['the PR conflicts with main'])
      // Only a merge reads this setting, so only the merge fails.
      const got = repo.verdict(undefined, { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'merge.conflictStyle', GIT_CONFIG_VALUE_0: 'none-such' })
      expect(got).toMatchObject({ status: 2, out: '' })
      expect(got.err).toContain('fix-merge: #30 could not be read')
      expect(got.err).toContain('merge.conflictstyle')
    })

    const OLD_DATE = '2020-01-01T00:00:00Z'
    const runsOf = (d: Data): Record<string, unknown>[] => (d.api[Object.keys(d.api).find((k) => k.includes('/actions/runs?'))!] as { workflow_runs: Record<string, unknown>[] }).workflow_runs
    const statusOf = (d: Data): Record<string, unknown> => (d.api[Object.keys(d.api).find((k) => k.includes('/statuses?'))!] as Record<string, unknown>[])[0]!
    const issueOf = (d: Data): Record<string, unknown> => d.api[WAYS.issue] as Record<string, unknown>

    // One fact each that the verdict has to read, not to assume.
    it.each<[string, (d: Data) => void, (head: string) => string[]]>([
      ['who set the mark', (d) => (statusOf(d).creator = { login: 'mallory' }), () => ['dozer/fix-review not set by waldo1001']],
      ['that a run has not finished', (d) => runsOf(d).push({ ...runsOf(d)[0]!, id: 9, path: '.github/workflows/other.yml', status: 'in_progress', conclusion: null }), () => ['.github/workflows/other.yml still in_progress']],
      ['when a run was made', (d) => (runsOf(d)[0]!.created_at = OLD_DATE), () => [`.github/workflows/ci.yml ran more than 3 days ago (${OLD_DATE})`]],
      ['the base of a run', (d) => (runsOf(d)[0]!.pull_requests = [{ number: PR, base: { ref: 'dev' } }]), (head) => [`ci-mac not green on ${head}`]],
      ['the branch of a run', (d) => (runsOf(d)[0]!.head_branch = 'other'), (head) => [`ci-mac not green on ${head}`]],
      ['the end of the issue', (d) => (issueOf(d).body = `Found it.\r\n\r\n${NEO_LINE}\r\n`), () => ['issue #12 was reported by Neo itself: waldo merges this one']],
      ['the state of the issue', (d) => (issueOf(d).state = 'closed'), () => ['issue #12 is not open']],
      ['the labels of the issue', (d) => (issueOf(d).labels = [{ name: 'enhancement' }]), () => ['issue #12 has no label bug', 'issue #12 has the label enhancement']],
      ['that the issue is a PR', (d) => (issueOf(d).pull_request = {}), () => ['issue #12 is a pull request']],
      ['that the PR is a draft', (d) => (d.prs[PR]!.isDraft = true), () => ['the PR is a draft']],
      ['that auto-merge is on', (d) => (d.prs[PR]!.autoMergeRequest = {}), () => ['auto-merge is on; only the fix merge workflow merges a fix PR']],
      ['another PR of the branch', (d) => (d.api[WAYS.headPulls] = [{ number: PR }, { number: 9 }]), () => [`the branch ${BRANCH} has another PR: #9`]],
      ['a base that GitHub changed by itself', (d) => (d.api[WAYS.prEvents] = [{ id: 2, event: 'automatic_base_change_succeeded', actor: { login: 'waldo1001' } }]), () => ['the base of the PR was changed']]
    ])('reads %s', (_, change, expected) => {
      expect(reasonsOf(shared.verdict(change))).toEqual(expected(shared.head()))
    })

    it.each<[string, (repo: ReturnType<typeof setup>) => void, string[]]>([
      ['every file, also after a rename: a diff that pairs two files would end there', (repo) => {
        git(repo.work, 'mv', DOC, 'src/renderer/src/chat/links.ts')
        // The text that main has, so git sees a rename and not one file gone and another new.
        repo.commit({ 'src/renderer/src/chat/links.ts': 'export const docLink = (s: string): string => s\n', 'src/shared/x.ts': 'export const x = 1\n' }, 'a rename')
        expect(git(repo.work, 'diff', '--name-status', '-M', 'main', 'HEAD')).toContain('R100')
        repo.push()
      }, ['src/shared/x.ts goes to waldo: he merges this one']],
      ['the files of main, for a new file that is one of them on a Mac', (repo) => {
        repo.commit({ 'src/renderer/src/chat/extra.ts': 'export const extra = 1\n' }, 'a new file')
        repo.push()
        repo.moveMain({ 'src/renderer/src/chat/Extra.ts': 'export const other = 2\n' })
      }, ['src/renderer/src/chat/extra.ts differs only in case from src/renderer/src/chat/Extra.ts', 'src/renderer/src/chat/extra.ts can take the place of src/renderer/src/chat/Extra.ts']],
      ['the files of the head, for two new files of which one takes the place of the other', (repo) => {
        repo.commit({ 'src/renderer/src/chat/thing.ts': 'export const thing = 1\n', 'src/renderer/src/chat/thing.tsx': 'export const thing = 2\n' }, 'two files')
        repo.push()
      }, ['src/renderer/src/chat/thing.ts can take the place of src/renderer/src/chat/thing.tsx', 'src/renderer/src/chat/thing.tsx can take the place of src/renderer/src/chat/thing.ts']]
    ])('reads %s', (_, arrange, expected) => {
      const repo = setup()
      arrange(repo)
      expect(reasonsOf(repo.verdict())).toEqual(expected)
    })

    it('judges a changed test by its text before the fix, also through its helper', () => {
      const repo = setup()
      repo.commit({ [HELPER_TEST]: "import '../src/renderer/src/chat/docLink'\n" }, 'the helper is gone')
      repo.push()
      expect(reasonsOf(repo.verdict())).toEqual([`${HELPER_TEST} may not change in a fix: waldo merges this one`])
    })
  })

  describe('mark', () => {
    const bump = (d: Data) => void Object.assign(d.prs[PR]!, { author: { login: 'app/github-actions' }, headRefName: 'agents/claude-0.3.357' })
    const post = (head: string, state: string, description: string): string[] => [
      'api', '-X', 'POST', `repos/{owner}/{repo}/statuses/${head}`, '-f', `state=${state}`, '-f', 'context=dozer/fix-review', '-f', `description=${description}`
    ]

    it('exits 3 on a PR that is no fix PR and 5 on another head, and posts nothing', () => {
      const repo = setup()
      const mark = (sha: string, change?: (d: Data) => void): Ran => repo.run(['mark', String(PR), sha, '--verdict', 'LAND'], change)
      const got = mark(repo.head(), bump)
      expect(got).toMatchObject({ status: 3, posts: [] })
      expect(got.err).toBe(`fix-merge: #30 is not a fix PR (author app/github-actions, branch agents/claude-0.3.357)\n`)
      expect(mark(repo.head(), (d) => (d.prs[PR]!.author = { login: 'someone' })).status).toBe(3)
      expect(mark(repo.head(), (d) => (d.prs[PR]!.isCrossRepository = true)).status).toBe(3)
      const other = mark(OLD)
      expect(other).toMatchObject({ status: 5, posts: [] })
      expect(other.err).toBe(`fix-merge: ${OLD} is not the PR head (${repo.head()}) and not the branch head (${repo.head()})\n`)
    })

    it('posts dozer/fix-review on the head, success for LAND and failure for FIX', () => {
      const repo = setup()
      const got = repo.run(['mark', String(PR), repo.head(), '--verdict', 'LAND'])
      expect(got).toMatchObject({ status: 0, out: `marked ${repo.head()}: LAND\n` })
      repo.run(['mark', String(PR), repo.head(), '--verdict', 'FIX', '--reason', 'no red test'])
      expect(repo.run(['mark', String(PR), repo.head(), '--verdict', 'BLOCK']).posts).toEqual([
        post(repo.head(), 'success', 'LAND by dozer-reviewer'),
        post(repo.head(), 'failure', 'FIX: no red test'),
        post(repo.head(), 'failure', 'BLOCK: no reason given')
      ])
    })

    it('waits right after a push, while the branch is there and the PR is behind', () => {
      const repo = setup()
      const got = repo.run(['mark', String(PR), repo.head(), '--verdict', 'LAND'], (d) => (d.prs[PR]!.headRefOidReads = [OLD, OLD, repo.head()]))
      expect(got).toMatchObject({ status: 0 })
      expect(got.err).toContain(`fix-merge: waiting for GitHub: the PR head is still ${OLD.slice(0, 7)}, the branch is ${repo.head().slice(0, 7)} (1/12)`)
      expect(got.posts).toHaveLength(1)
    })

    it('exits 1 when a read fails and 64 on wrong arguments', () => {
      expect(shared.run(['mark', String(PR), shared.head(), '--verdict', 'LAND'], (d) => (d.prs[PR] = { httpError: 500 })).status).toBe(1)
      const sha = shared.head()
      for (const args of [[], [String(PR)], [String(PR), 'abc', '--verdict', 'LAND'], [String(PR), sha], [String(PR), sha, '--verdict', 'STOP'], [String(PR), sha, '--reason', 'x'], [String(PR), sha, '--verdict', 'LAND', '--x', 'y'], ['x', sha, '--verdict', 'LAND']]) {
        const got = shared.run(['mark', ...args])
        expect(got, args.join(' ')).toMatchObject({ status: 64, calls: [], posts: [] })
      }
    })
  })

  describe('report', () => {
    const report = (repo: ReturnType<typeof setup>, sha: string, reasons: string, change?: (d: Data) => void): Ran => repo.run(['report', '--pr', String(PR), '--sha', sha], change, { REASONS: reasons })
    const bodies = (r: Ran): string[] => r.posts.map((p) => p.at(-1)!.slice('body='.length))

    it('writes one comment per head, also when another login posted the marker first', () => {
      const repo = setup()
      const forged = (d: Data) => void (d.api[WAYS.comments] = [{ user: { login: 'mallory' }, body: fixComment(repo.head(), ['x']) }])
      expect(report(repo, repo.head(), '["one","two"]', forged)).toMatchObject({ status: 0, out: 'one\ntwo\n' })
      const got = report(repo, repo.head(), '["one","two"]', forged)
      expect(got).toMatchObject({ status: 0, out: `one\ntwo\n#30: already reported for ${repo.head()}\n` })
      expect(got.posts.map((p) => p.slice(0, 5))).toEqual([['api', '-X', 'POST', `repos/{owner}/{repo}/issues/${PR}/comments`, '-f']])
      expect(bodies(got)).toEqual([fixComment(repo.head(), ['one', 'two'])])
    })

    it('says that the run did not finish when it has no reason, on the head of now', () => {
      const repo = setup()
      report(repo, '', '')
      report(repo, repo.head(), '[]')
      const got = report(repo, repo.head(), '["later"]')
      expect(bodies(got)).toEqual([fixComment(repo.head(), ['the run did not finish, see https://run.example/1'], true), fixComment(repo.head(), ['later'])])
    })

    it('writes nothing on a PR that is not open or is no fix PR, and prints the reasons', () => {
      const repo = setup()
      for (const change of [(d: Data) => void (d.prs[PR]!.state = 'MERGED'), (d: Data) => void (d.prs[PR]!.headRefName = 'agents/claude-0.3.357'), (d: Data) => void (d.prs[PR]!.author = { login: 'someone' })]) {
        expect(report(repo, repo.head(), '["one"]', change)).toMatchObject({ status: 0, out: 'one\n', posts: [] })
      }
    })

    it('exits 1 for reasons that are no list and 64 without --sha', () => {
      expect(shared.run(['report', '--pr', String(PR), '--sha', shared.head()], undefined, { REASONS: '{"a":1}' }).status).toBe(1)
      for (const args of [['--pr', '30'], ['--sha', ''], ['--pr', '30', '--sha', 'abc']]) expect(shared.run(['report', ...args]).status).toBe(64)
    })
  })
})

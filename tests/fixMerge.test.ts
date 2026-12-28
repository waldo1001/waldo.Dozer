import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  APP_LOGIN,
  FIX_JOBS,
  fixComment,
  fixReported,
  fixVerdict,
  FREE_SRC,
  HIGHEST_MODE,
  importsOf,
  isFreeTest,
  issueOfBranch,
  markArgs,
  modeOf,
  NEO_LINE,
  pathRefusals,
  REVIEW_CONTEXT,
  WALDO_SRC,
  waldoPaths
} from '../scripts/lib/fixMerge.mjs'
import type { FixFacts, Mode } from '../scripts/lib/fixMerge.mjs'
import type { DiffEntry } from '../scripts/lib/githubWatch.mjs'
import { judgeCommits } from '../scripts/lib/operatorRelease.mjs'

// Slice 251a (decisions 2722-2744): may the Dozer App merge this fix PR of Neo without waldo? Pure: every fact is made up here.
const root = resolve(__dirname, '..')
const SHA = 'a'.repeat(40)
const OLD = 'b'.repeat(40)
const PR = 30
const BRANCH = 'fix/12-crash-on-empty-name'
const REPO = 'waldo1001/waldo.Dozer'
const NOW = '2026-12-28T12:00:00Z'
const WHEN = '2026-12-28T09:00:00Z'
const DOC = 'src/renderer/src/chat/docLink.ts'
const DOC_TEST = 'tests/docLink.test.ts'
const CARD = 'src/renderer/src/chat/PermissionCard.tsx'

const entry = (path: string, over: Partial<DiffEntry> = {}): DiffEntry => ({ path, oldMode: '100644', newMode: '100644', added: 1, deleted: 1, ...over })
const added = (path: string, over: Partial<DiffEntry> = {}): DiffEntry => entry(path, { oldMode: '000000', deleted: 0, ...over })
const removed = (path: string): DiffEntry => entry(path, { newMode: '000000', added: 0 })
/** A test run of one workflow file, holding its one job. */
const run = (path: string, job: string, id: number, over: Partial<FixFacts['runs'][number]> = {}): FixFacts['runs'][number] => ({
  id,
  path,
  event: 'pull_request',
  pull_requests: [{ number: PR, base: 'main' }],
  head_branch: BRANCH,
  head_sha: SHA,
  status: 'completed',
  conclusion: 'success',
  created_at: WHEN,
  jobs: [{ name: job, status: 'completed', conclusion: 'success' }],
  ...over
})
const status = (over: Partial<FixFacts['statuses'][number]> = {}): FixFacts['statuses'][number] => ({
  id: 100,
  context: 'dozer/fix-review',
  state: 'success',
  creator: 'waldo1001',
  created_at: WHEN,
  ...over
})

/** A full set of facts that passes with `highest` trusted and the variable trusted. */
const good = (): FixFacts => ({
  now: NOW,
  variable: 'trusted',
  pr: {
    number: PR,
    state: 'OPEN',
    isDraft: false,
    readyBy: null,
    isCrossRepository: false,
    author: 'waldo1001',
    title: 'Fix #12: a crash on an empty name',
    body: `Fixes #12\n\nNothing visible to the user.\n\n${NEO_LINE}`,
    headRefName: BRANCH,
    baseRefName: 'main',
    headRefOid: SHA,
    mergeable: 'MERGEABLE',
    autoMergeRequest: null,
    headPulls: [PR],
    baseChanged: false,
    closes: [{ repository: REPO, number: 12 }]
  },
  repository: REPO,
  pushes: [{ actor: 'waldo1001', after: SHA }, { actor: 'waldo1001', after: OLD }],
  issue: { number: 12, isPull: false, state: 'open', labels: ['bug'], body: 'It crashes.', author: 'reporter', permission: 'write' },
  brakes: [{ on: PR, label: false, offBy: null }, { on: 12, label: false, offBy: null }],
  reviews: [],
  entries: [entry(DOC), entry(DOC_TEST), entry('CHANGELOG.md', { deleted: 0 })],
  tree: [DOC, DOC_TEST, CARD, 'src/shared/chatPaths.ts', 'CHANGELOG.md', 'VERSION', 'docs/user/chat.md', 'docs/user/a.md', 'docs/user/b.md', 'docs/user/c.md'],
  oldTests: [DOC_TEST],
  testTexts: { [DOC_TEST]: "import { docLink } from '../src/renderer/src/chat/docLink'\n" },
  runs: FIX_JOBS.map(([path, job], i) => run(path, job, i + 1)),
  statuses: [status()],
  main: { ci: { conclusion: 'success', url: 'https://run/ci' }, releases: [{ status: 'completed', url: 'https://run/release' }], version: '1.3.2', tag: 'v1.3.2' },
  landed: []
})

const facts = (change: (f: FixFacts) => void = () => {}): FixFacts => {
  const f = good()
  change(f)
  return f
}
const judge = (change?: (f: FixFacts) => void, highest: Mode = 'trusted') => fixVerdict(facts(change), highest)
const reasons = (change?: (f: FixFacts) => void, highest: Mode = 'trusted'): string[] => judge(change, highest).reasons
/** The branch of the PR and of its runs. */
const onBranch = (f: FixFacts, branch: string): void => {
  f.pr.headRefName = branch
  for (const r of f.runs) r.head_branch = branch
}

describe('the switch', () => {
  it('holds for good facts: no reason, and the number of the branch as the issue', () => {
    expect(judge()).toEqual({ ok: true, sha: SHA, issue: 12, mode: 'trusted', reasons: [] })
  })

  it('has HIGHEST_MODE at dry, so good facts give only the dry reason without the argument highest', () => {
    // decisions 2732, 2733: only waldo merges a PR that changes this line and the constant
    expect(HIGHEST_MODE).toBe('dry')
    expect(fixVerdict(good())).toEqual({ ok: false, sha: SHA, issue: 12, mode: 'dry', reasons: ['dry run: every gate holds, waldo merges'] })
  })

  it('writes the line with its comment above it', () => {
    const source = readFileSync(join(root, 'scripts/lib/fixMerge.mjs'), 'utf8')
    expect(source.replaceAll('\r\n', '\n')).toContain(
      "// The highest mode the fix merge can run in; the variable FIX_MERGE can only lower it (decisions 2732, 2733). It is 'dry' until waldo has merged\n" +
        '// the first 3 good fix PRs by hand. Only waldo merges a PR that widens it, himself. tests/fixMerge.test.ts holds the value.\n' +
        "export const HIGHEST_MODE = 'dry'\n"
    )
  })

  it('takes the lower of the highest mode and the variable, and off for anything else', () => {
    for (const variable of ['', 'on', 'OFF', 'Trusted', ' trusted']) expect(modeOf(variable, 'all')).toBe('off')
    expect(modeOf('all', 'trusted')).toBe('trusted')
    expect(modeOf('trusted', 'dry')).toBe('dry')
    expect(modeOf('all', 'dry')).toBe('dry')
    expect(modeOf('dry', 'all')).toBe('dry')
    expect(modeOf('all', 'all')).toBe('all')
    expect(modeOf('off', 'all')).toBe('off')
    expect(modeOf('all')).toBe('dry')
  })

  it('refuses in mode off with the switch reason', () => {
    expect(judge((f) => (f.variable = 'off'))).toMatchObject({ ok: false, mode: 'off', reasons: ['fix merge is off (FIX_MERGE is "off", the highest mode is trusted)'] })
    expect(fixVerdict(facts((f) => (f.variable = ''))).reasons).toEqual(['fix merge is off (FIX_MERGE is "", the highest mode is dry)'])
  })

  it('gives the dry reason only when no other reason holds', () => {
    expect(judge((f) => (f.variable = 'dry'))).toMatchObject({ ok: false, reasons: ['dry run: every gate holds, waldo merges'] })
    const red = judge((f) => {
      f.variable = 'dry'
      f.runs[0]!.jobs[0]!.conclusion = 'failure'
    })
    expect(red.reasons).toEqual([`ci-mac not green on ${SHA}`])
  })
})

const DATE_OLD = '2026-12-25T11:59:59Z' // 72 hours and one second before NOW
const DATE_EDGE = '2026-12-25T12:00:00Z'
const TITLE_FORM = 'the title is not "Fix #12: <what>"'
const NAMES = 'the title names a person, a link or another issue'
const SKIPS = 'the title holds a mark that skips CI'

describe('one case per gate', () => {
  it.each<[string, (f: FixFacts) => void, string]>([
    ['a closed PR', (f) => (f.pr.state = 'CLOSED'), 'the PR is not open (CLOSED)'],
    ['a draft', (f) => (f.pr.isDraft = true), 'the PR is a draft'],
    ['a fork', (f) => (f.pr.isCrossRepository = true), 'the PR comes from another repository'],
    ['another author', (f) => (f.pr.author = 'someone'), 'author someone is not waldo1001'],
    ['another base', (f) => (f.pr.baseRefName = 'dev'), 'base dev is not main'],
    ['another branch', (f) => onBranch(f, 'feat/x'), 'branch feat/x is not fix/<issue>-<slug>'],
    ['a push by a collaborator below one of waldo1001', (f) => (f.pushes = [{ actor: 'waldo1001', after: SHA }, { actor: 'mallory', after: OLD }]), `mallory pushed to ${BRANCH}: waldo merges this one`],
    ['a newest push at another commit', (f) => (f.pushes = [{ actor: 'waldo1001', after: OLD }]), `the newest push GitHub shows for ${BRANCH} is not ${SHA}`],
    ['an empty activity list', (f) => (f.pushes = []), `the newest push GitHub shows for ${BRANCH} is not ${SHA}`],
    ['a title of another form', (f) => (f.pr.title = 'Fix: a crash'), TITLE_FORM],
    ['a title with another number', (f) => (f.pr.title = 'Fix #13: a crash'), TITLE_FORM],
    ['a title that names an issue', (f) => (f.pr.title = 'Fix #12: closes #7'), NAMES],
    ['a title that skips CI', (f) => (f.pr.title = 'Fix #12: x [Skip CI]'), SKIPS],
    ['a body without the line of Neo', (f) => (f.pr.body = 'Fixes #12'), 'the body does not end with the line of Neo'],
    ['a second PR of the branch', (f) => (f.pr.headPulls = [PR, 9]), `the branch ${BRANCH} has another PR: #9`],
    ['a changed base', (f) => (f.pr.baseChanged = true), 'the base of the PR was changed'],
    ['auto-merge on', (f) => (f.pr.autoMergeRequest = { enabledAt: WHEN }), 'auto-merge is on; only the fix merge workflow merges a fix PR'],
    ['a conflict', (f) => (f.pr.mergeable = 'CONFLICTING'), 'the PR conflicts with main'],
    ['an unknown mergeable state', (f) => (f.pr.mergeable = 'UNKNOWN'), 'GitHub does not know yet whether the PR conflicts with main'],
    ['no closing reference', (f) => (f.pr.closes = []), 'the PR must close exactly issue #12 of this repository'],
    ['a second closing reference', (f) => f.pr.closes.push({ repository: REPO, number: 7 }), 'the PR must close exactly issue #12 of this repository'],
    ['the right number in another repository', (f) => (f.pr.closes = [{ repository: 'evil/waldo.Dozer', number: 12 }]), 'the PR must close exactly issue #12 of this repository'],
    ['a missing issue', (f) => (f.issue = null), 'issue #12 does not exist'],
    ['an issue that is a PR', (f) => (f.issue!.isPull = true), 'issue #12 is a pull request'],
    ['a closed issue', (f) => (f.issue!.state = 'closed'), 'issue #12 is not open'],
    ['an issue without bug', (f) => (f.issue!.labels = []), 'issue #12 has no label bug'],
    ['an issue with enhancement', (f) => (f.issue!.labels = ['bug', 'enhancement']), 'issue #12 has the label enhancement'],
    ['an author who may only read', (f) => (f.issue!.permission = 'read'), 'issue #12 was opened by reporter, who has no write access: waldo merges this one'],
    ['an author without a permission', (f) => (f.issue!.permission = 'none'), 'issue #12 was opened by reporter, who has no write access: waldo merges this one'],
    ['an issue of Neo', (f) => Object.assign(f.issue!, { author: 'waldo1001', permission: 'admin', body: `Found it.\r\n\r\n${NEO_LINE}\r\n` }), 'issue #12 was reported by Neo itself: waldo merges this one'],
    ['a brake on the PR', (f) => (f.brakes[0]!.label = true), 'the label waits: owner is on #30'],
    ['a brake on the issue', (f) => (f.brakes[1]!.label = true), 'the label waits: owner is on #12'],
    ['a brake a collaborator took off', (f) => (f.brakes[1]!.offBy = 'mallory'), 'mallory took the label waits: owner off #12: only waldo1001 may'],
    ['a draft a collaborator marked ready', (f) => (f.pr.readyBy = 'mallory'), 'mallory marked the draft ready: only waldo1001 may'],
    ['changes asked for', (f) => (f.reviews = [{ id: 1, login: 'mallory', permission: 'write', state: 'CHANGES_REQUESTED' }]), 'mallory asked for changes'],
    ['a new file of a kind a fix does not add', (f) => f.entries.push(added('src/renderer/src/chat/x.js')), 'src/renderer/src/chat/x.js is not a kind of file a fix adds'],
    ['a file outside the four places', (f) => f.entries.push(entry('package.json')), 'package.json is not allowed (only src/, tests/, docs/user/ and CHANGELOG.md, and not tests/watch-* or tests/argvSecrets.test.ts)'],
    ['a symlink', (f) => (f.entries[0]!.newMode = '120000'), `${DOC} has the mode 120000: only plain files (100644) with no mode change are allowed`],
    ['a binary under tests/', (f) => f.entries.push(added('tests/x.png', { added: null, deleted: null })), 'tests/x.png is a binary file'],
    ['a binary in the guide', (f) => f.entries.push(entry('docs/user/a.md', { added: null, deleted: null })), 'docs/user/a.md is a binary file'],
    ['11 files under tests/', (f) => f.entries.push(...Array.from({ length: 10 }, (_, i) => added(`tests/n${i}.test.ts`))), 'more than 10 files or 500 lines change under tests/ (11, 12)'],
    ['4 guide pages', (f) => f.entries.push(...['chat', 'a', 'b', 'c'].map((n) => entry(`docs/user/${n}.md`))), 'more than 3 pages or 40 lines change under docs/user/ (4, 8)'],
    ['a new guide page', (f) => f.entries.push(added('docs/user/new.md')), 'docs/user/new.md: a fix adds or removes no guide page'],
    ['four new changelog lines', (f) => Object.assign(f.entries[2]!, { added: 4 }), 'CHANGELOG.md gains more than 3 lines or loses one'],
    ['no file under src/', (f) => (f.entries = f.entries.slice(1)), 'the PR changes no file under src/'],
    ['code that goes to waldo', (f) => f.entries.push(entry('src/shared/chatPaths.ts')), 'src/shared/chatPaths.ts goes to waldo: he merges this one'],
    ['a deleted test', (f) => {
      f.entries[1] = removed(DOC_TEST)
      f.oldTests = []
    }, `${DOC_TEST} is deleted, and a fix keeps every test: waldo merges this one`],
    ['a changed helper', (f) => f.entries.push(entry('tests/fakes/a.ts')), 'tests/fakes/a.ts may not change in a fix: waldo merges this one'],
    ['a changed test of main code', (f) => (f.testTexts[DOC_TEST] = "import '../src/shared/chatPaths'\n"), `${DOC_TEST} may not change in a fix: waldo merges this one`],
    ['a red job', (f) => (f.runs[1]!.jobs[0]!.conclusion = 'failure'), `build not green on ${SHA}`],
    ['an unfinished run of the head', (f) => f.runs.push(run('.github/workflows/other.yml', 'x', 50, { event: 'push', status: 'in_progress', conclusion: null })), '.github/workflows/other.yml still in_progress'],
    ['no mark', (f) => (f.statuses = []), 'dozer/fix-review not set by waldo1001'],
    ['a failure mark', (f) => (f.statuses = [status({ state: 'failure' })]), `dozer/fix-review is failure on ${SHA}`],
    ['an old mark', (f) => (f.statuses = [status({ created_at: DATE_OLD })]), `dozer/fix-review is older than 3 days (${DATE_OLD})`],
    ['an old run', (f) => (f.runs[0]!.created_at = DATE_OLD), `.github/workflows/ci.yml ran more than 3 days ago (${DATE_OLD})`],
    ['a red main', (f) => (f.main.ci.conclusion = 'failure'), 'CI on main is red (https://run/ci)'],
    ['a release under way', (f) => f.main.releases.push({ status: 'in_progress', url: 'https://run/release2' }), 'a release is running (https://run/release2)'],
    ['a version without its tag', (f) => (f.main.version = '1.3.3'), 'main holds release 1.3.3, but the last tag is v1.3.2'],
    ['a version and no tag at all', (f) => Object.assign(f.main, { version: '1.3.3', tag: null }), 'main holds release 1.3.3, but the last tag is none'],
    ['two fixes in 24 hours', (f) => (f.landed = ['2026-12-28T10:00:00Z', '2026-12-27T13:00:00Z']), '2 fixes landed without waldo in the last 24 hours; the next one can land after 2026-12-28T13:00:00Z'],
    // A value that is missing is never a yes.
    ['no word on draft', (f) => void Object.assign(f.pr, { isDraft: undefined }), 'the PR is a draft'],
    ['no word on the repository of the head', (f) => void Object.assign(f.pr, { isCrossRepository: undefined }), 'the PR comes from another repository'],
    ['no word on a changed base', (f) => void Object.assign(f.pr, { baseChanged: undefined }), 'the base of the PR was changed'],
    ['no word on mergeable', (f) => void Object.assign(f.pr, { mergeable: undefined }), 'GitHub does not know yet whether the PR conflicts with main'],
    ['a queued run of the head', (f) => f.runs.push(run('.github/workflows/other.yml', 'x', 50, { event: 'push', status: 'queued', conclusion: null })), '.github/workflows/other.yml still queued'],
    ['a mark with a date that cannot be read', (f) => (f.statuses = [status({ created_at: 'yesterday' })]), 'dozer/fix-review is older than 3 days (yesterday)'],
    ['a run with a date that cannot be read', (f) => (f.runs[0]!.created_at = ''), '.github/workflows/ci.yml ran more than 3 days ago ()']
  ])('refuses %s', (_, change, reason) => {
    expect(judge(change)).toMatchObject({ ok: false, reasons: [reason] })
  })

  it('names every reason that holds once, in the order of the table', () => {
    const got = reasons((f) => {
      f.pr.isDraft = true
      f.pr.mergeable = 'CONFLICTING'
      f.issue!.state = 'closed'
      f.pushes = [{ actor: 'mallory', after: SHA }, { actor: 'mallory', after: OLD }]
      f.brakes[0]!.label = true
      f.runs[0]!.jobs[0]!.conclusion = 'failure'
      f.statuses = []
      f.main.ci.conclusion = 'failure'
    })
    expect(got).toEqual([
      'the PR is a draft',
      `mallory pushed to ${BRANCH}: waldo merges this one`,
      'the PR conflicts with main',
      'issue #12 is not open',
      'the label waits: owner is on #30',
      `ci-mac not green on ${SHA}`,
      'dozer/fix-review not set by waldo1001',
      'CI on main is red (https://run/ci)'
    ])
  })
})

describe('branch and issue', () => {
  it.each(['fix/watch-issue-12', 'fix/12', 'agents/claude-1.2.3'])('refuses %s as a branch, with no issue and no reason about one', (branch) => {
    const got = judge((f) => {
      onBranch(f, branch)
      f.issue = null
    })
    expect(got).toMatchObject({ ok: false, issue: null, reasons: [`branch ${branch} is not fix/<issue>-<slug>`] })
    // The gates about the issue are left out, also when an issue was read.
    expect(reasons((f) => {
      onBranch(f, branch)
      Object.assign(f.issue!, { state: 'closed', labels: [], permission: 'none' })
      f.brakes[1]!.label = true
      f.pr.closes = []
    })).toEqual([`branch ${branch} is not fix/<issue>-<slug>`])
  })

  it('checks only the form of the title without an issue number', () => {
    const title = (value: string) => reasons((f) => {
      onBranch(f, 'feat/x')
      f.pr.title = value
    }).slice(1)
    expect(title('Fix #99: closes #7')).toEqual([])
    expect(title('Something else')).toEqual(['the title is not "Fix #<n>: <what>"'])
  })

  it('reads the number of fix/<issue>-<slug> only', () => {
    expect(issueOfBranch('fix/12-crash-on-empty-name')).toBe(12)
    expect(issueOfBranch('fix/1-a')).toBe(1)
    expect(issueOfBranch(`fix/1234567-${'a'.repeat(61)}`)).toBe(1234567)
    for (const branch of ['fix/012-a', 'fix/12', 'fix/12-', 'fix/12--a', 'fix/12-A', 'fix/12-a_b', 'fix/12-a/b', 'fix/12345678-a', `fix/1-${'a'.repeat(62)}`, 'xfix/12-a', 'fix/watch-issue-12']) {
      expect(issueOfBranch(branch), branch).toBeNull()
    }
  })

  it('takes an issue of anyone in mode all, but not in mode trusted', () => {
    for (const permission of ['read', 'none']) {
      expect(reasons((f) => (f.issue!.permission = permission))).toHaveLength(1)
      expect(judge((f) => {
        f.variable = 'all'
        f.issue!.permission = permission
      }, 'all')).toMatchObject({ ok: true, mode: 'all', reasons: [] })
    }
    const neo = (f: FixFacts): void => void Object.assign(f.issue!, { author: 'waldo1001', permission: 'admin', body: `Found it.\n${NEO_LINE}` })
    expect(reasons(neo)).toEqual(['issue #12 was reported by Neo itself: waldo merges this one'])
    expect(judge((f) => {
      f.variable = 'all'
      neo(f)
    }, 'all').ok).toBe(true)
  })

  it('checks the author in mode dry too, so the issue of an outsider or of Neo is no good dry run', () => {
    const dry = (change: (f: FixFacts) => void): string[] => reasons((f) => {
      f.variable = 'dry'
      change(f)
    })
    expect(dry((f) => (f.issue!.permission = 'read'))).toEqual(['issue #12 was opened by reporter, who has no write access: waldo merges this one'])
    expect(dry((f) => Object.assign(f.issue!, { author: 'waldo1001', permission: 'admin', body: NEO_LINE }))).toEqual(['issue #12 was reported by Neo itself: waldo merges this one'])
  })

  it('knows an issue of Neo also with other white space after the line, and keeps the rule of the body of the PR', () => {
    for (const after of ['\t', '\u00a0', ' \t\r']) {
      const got = reasons((f) => Object.assign(f.issue!, { author: 'waldo1001', permission: 'admin', body: `Found it.\n${NEO_LINE}${after}\n` }))
      expect(got, JSON.stringify(after)).toEqual(['issue #12 was reported by Neo itself: waldo merges this one'])
    }
    // In the body of the PR only spaces and \r do not count.
    expect(reasons((f) => (f.pr.body = `Fixes #12\n${NEO_LINE}\t`))).toEqual(['the body does not end with the line of Neo'])
  })

  it('counts an issue of waldo1001 without the line as reported by waldo', () => {
    expect(judge((f) => Object.assign(f.issue!, { author: 'waldo1001', permission: 'admin', body: `${NEO_LINE}\nbut waldo wrote on` })).ok).toBe(true)
  })

  it('looks only at the last line of the body that is not blank', () => {
    expect(judge((f) => (f.pr.body = `Fixes #12\r\n\r\n  ${NEO_LINE}  \r\n\r\n\r\n`)).ok).toBe(true)
    expect(reasons((f) => (f.pr.body = `Fixes #12\n\n${NEO_LINE}\nand one more line\n`))).toEqual(['the body does not end with the line of Neo'])
    expect(reasons((f) => (f.pr.body = ''))).toEqual(['the body does not end with the line of Neo'])
    expect(reasons((f) => (f.pr.body = `Fixes #12 ${NEO_LINE}`))).toEqual(['the body does not end with the line of Neo'])
  })
})

describe('the title', () => {
  const titled = (title: string): string[] => reasons((f) => (f.pr.title = title))

  it.each(['Fix #12: closes #7', 'Fix #12: see GH-7', 'Fix #12: see gh-7', 'Fix #12: see Gh-7', 'Fix #12: thanks @someone', 'Fix #12: see https://example.com'])('refuses %j as naming', (title) => {
    expect(titled(title)).toEqual([NAMES])
  })

  it.each(['[skip ci]', '[ci skip]', '[no ci]', '[skip actions]', '[actions skip]', '[Skip CI]', '[CI SKIP]', '[sKiP AcTiOnS]'])('refuses the mark %s', (mark) => {
    expect(titled(`Fix #12: x ${mark}`)).toEqual([SKIPS])
  })

  it('takes 1 to 90 characters without a control character', () => {
    expect(titled(`Fix #12: ${'x'.repeat(90)}`)).toEqual([])
    expect(titled(`Fix #12: ${'é'.repeat(89)}😀`)).toEqual([])
    for (const title of [`Fix #12: ${'x'.repeat(91)}`, 'Fix #12: ', 'Fix #12: a\nb', 'Fix #12: a\tb', 'Fix #12: a\u0007b', 'Fix #12: a\u2028b', 'fix #12: a', ' Fix #12: a']) {
      expect(titled(title), JSON.stringify(title)).toContain(TITLE_FORM)
    }
  })

  it('leaves a number without # and a plain GH alone', () => {
    expect(titled('Fix #12: 3 rows are lost on GH-hosted runners in C# 7')).toEqual([])
    expect(titled('Fix #12: rows are lost in C#7')).toEqual([NAMES])
  })
})

describe('brakes and reviews', () => {
  it('lets waldo1001 take a brake off, and no one else', () => {
    for (const offBy of ['waldo1001', null]) expect(judge((f) => (f.brakes[1]!.offBy = offBy)).ok).toBe(true)
    expect(reasons((f) => (f.brakes[0]!.offBy = 'mallory'))).toEqual(['mallory took the label waits: owner off #30: only waldo1001 may'])
    expect(judge((f) => (f.pr.readyBy = 'waldo1001')).ok).toBe(true)
  })

  it('takes the newest review of a reviewer that is not a comment', () => {
    const review = (id: number, state: string, permission = 'write') => ({ id, login: 'mallory', permission, state })
    const got = (...reviews: FixFacts['reviews']): string[] => reasons((f) => (f.reviews = reviews))
    const asked = ['mallory asked for changes']
    expect(got(review(1, 'CHANGES_REQUESTED'), review(2, 'COMMENTED'), review(3, 'PENDING'))).toEqual(asked)
    expect(got(review(2, 'COMMENTED'), review(1, 'CHANGES_REQUESTED'))).toEqual(asked)
    // The list may come in any order: the id decides.
    expect(got(review(2, 'APPROVED'), review(1, 'CHANGES_REQUESTED'))).toEqual([])
    expect(got(review(2, 'CHANGES_REQUESTED'), review(1, 'APPROVED'))).toEqual(asked)
    for (const later of ['APPROVED', 'DISMISSED']) expect(got(review(1, 'CHANGES_REQUESTED'), review(2, later))).toEqual([])
    expect(got(review(1, 'APPROVED'), review(2, 'CHANGES_REQUESTED'))).toEqual(asked)
    for (const permission of ['admin', 'maintain']) expect(got(review(1, 'CHANGES_REQUESTED', permission))).toEqual(asked)
    expect(got(review(1, 'CHANGES_REQUESTED', 'read'))).toEqual([])
    expect(got({ id: 1, login: 'a', permission: 'write', state: 'APPROVED' }, { id: 2, login: 'b', permission: 'write', state: 'CHANGES_REQUESTED' })).toEqual(['b asked for changes'])
  })
})

describe('jobs, mark, age, releases', () => {
  it('has the five jobs of the spec', () => {
    const w = (file: string): string => `.github/workflows/${file}`
    expect(FIX_JOBS).toEqual([[w('ci.yml'), 'ci-mac'], [w('ci-x64.yml'), 'build'], [w('ci-windows.yml'), 'windows'], [w('bump-gates.yml'), 'codex-protocol'], [w('fix-gates.yml'), 'red-on-main']])
    expect(REVIEW_CONTEXT).toBe('dozer/fix-review')
    expect(NEO_LINE).toBe("_Generated by waldo's AI agent (Neo)._")
    expect(APP_LOGIN).toBe('app/dozer-for-waldo-dozer')
  })

  it('reads the job, not the run: windows failed in a run that says success', () => {
    expect(reasons((f) => (f.runs[2]!.jobs[0]!.conclusion = 'failure'))).toEqual([`windows not green on ${SHA}`])
    expect(reasons((f) => (f.runs[2]!.jobs = []))).toEqual([`windows not green on ${SHA}`])
    expect(reasons((f) => (f.runs[2]!.jobs[0]!.conclusion = 'skipped'))).toEqual([`windows not green on ${SHA}`])
  })

  it('counts only pull_request runs: a newer green run by hand does not replace a red one', () => {
    for (const event of ['workflow_dispatch', 'push']) {
      expect(reasons((f) => {
        f.runs[0]!.jobs[0]!.conclusion = 'failure'
        f.runs.push(run('.github/workflows/ci.yml', 'ci-mac', 60, { event, pull_requests: [] }))
      })).toEqual([`ci-mac not green on ${SHA}`])
      expect(reasons((f) => (f.runs[0] = run('.github/workflows/ci.yml', 'ci-mac', 1, { event, pull_requests: [] })))).toEqual([`ci-mac not green on ${SHA}`])
    }
  })

  const marked = (...statuses: FixFacts['statuses']): string[] => reasons((f) => (f.statuses = statuses))

  it('refuses a success by a collaborator that is newer than one by waldo1001', () => {
    expect(marked(status({ id: 1 }), status({ id: 2, creator: 'mallory' }))).toEqual(['dozer/fix-review not set by waldo1001'])
  })

  it('takes the newest status of the context, and only one that waldo1001 set', () => {
    const got = marked
    expect(got(status({ id: 2, state: 'failure' }), status({ id: 1 }))).toEqual([`dozer/fix-review is failure on ${SHA}`])
    expect(got(status({ id: 1, state: 'failure' }), status({ id: 2 }))).toEqual([])
    expect(got(status({ context: 'dozer/claude-reread' }))).toEqual(['dozer/fix-review not set by waldo1001'])
  })

  it('takes a mark and a run that are 72 hours old, not one second more', () => {
    expect(judge((f) => (f.statuses = [status({ created_at: DATE_EDGE })])).ok).toBe(true)
    expect(judge((f) => (f.runs[4]!.created_at = DATE_EDGE)).ok).toBe(true)
    expect(reasons((f) => (f.runs[4]!.created_at = DATE_OLD))).toEqual([`.github/workflows/fix-gates.yml ran more than 3 days ago (${DATE_OLD})`])
    // Only the counted runs: an old one that a newer run replaced says nothing.
    expect(judge((f) => f.runs.push(run('.github/workflows/ci.yml', 'ci-mac', 0, { created_at: DATE_OLD }))).ok).toBe(true)
  })

  it('takes a finished release, a version with its tag, and one fix in 24 hours', () => {
    expect(judge((f) => (f.landed = ['2026-12-28T10:00:00Z'])).ok).toBe(true)
    expect(reasons((f) => (f.landed = ['2026-12-28T11:00:00Z', '2026-12-28T10:00:00Z', '2026-12-28T09:00:00Z']))).toEqual([
      '2 fixes landed without waldo in the last 24 hours; the next one can land after 2026-12-29T10:00:00Z'
    ])
    expect(reasons((f) => (f.main.releases = [{ status: 'queued', url: 'https://run/q' }]))).toEqual(['a release is running (https://run/q)'])
  })

  it('leaves a fix merge out of an operator release', () => {
    const pull = { number: PR, merged: true, merge_commit_sha: SHA, merged_by: { login: 'dozer-for-waldo-dozer[bot]' }, user: { login: 'waldo1001' }, head: { ref: BRANCH, repo: { full_name: REPO } }, base: { ref: 'main' } }
    expect(judgeCommits([{ sha: SHA, parents: [OLD], pulls: [pull] }], { slug: 'dozer-for-waldo-dozer', repo: REPO })).toEqual({ ok: false, message: `${SHA} is not a bump merge` })
  })
})

const repoFiles = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean)
const repoSet = new Set(repoFiles)
/** The test and every code file under tests/ it reaches by import, with its text, as the script reads them. */
function textsOf(path: string): Record<string, string> {
  const texts: Record<string, string> = {}
  const queue = [path]
  while (queue.length > 0) {
    const file = queue.pop()!
    if (Object.hasOwn(texts, file) || !repoSet.has(file)) continue
    texts[file] = readFileSync(join(root, file), 'utf8')
    queue.push(...importsOf(file, texts[file]!, repoFiles).filter((t) => t.startsWith('tests/') && /\.(ts|tsx|mts|mjs|js)$/.test(t)))
  }
  return texts
}

describe('paths (rule 2)', () => {
  const refusals = (path: string, tree: string[]): string[] => pathRefusals([added(path)], [...tree, path])
  const plain = (p: string): string => `${p} is not a plain name`
  const kind = (p: string): string => `${p} is not a kind of file a fix adds`
  const place = (p: string, other: string): string => `${p} can take the place of ${other}`
  const inCase = (p: string, other: string): string => `${p} differs only in case from ${other}`
  const SHARED = 'src/shared/chatPaths.ts'

  it.each<[string, string[], string[]]>([
    ['src/shared/chatpaths.ts', [SHARED], [inCase('src/shared/chatpaths.ts', SHARED), place('src/shared/chatpaths.ts', SHARED)]],
    ['src/renderer/src/Chat/x.ts', ['src/renderer/src/chat/chat.ts'], [inCase('src/renderer/src/Chat/x.ts', 'src/renderer/src/chat')]],
    ['src/shared/chatPaths.js', [SHARED], [place('src/shared/chatPaths.js', SHARED), kind('src/shared/chatPaths.js')]],
    ['src/shared/x.ts', ['src/shared/x/a.ts'], [place('src/shared/x.ts', 'src/shared/x')]],
    ['src/main/index.mjs', ['src/main/index.ts'], [place('src/main/index.mjs', 'src/main/index.ts'), kind('src/main/index.mjs')]],
    ['src/node_modules/zod/index.js', [], [plain('src/node_modules/zod/index.js'), kind('src/node_modules/zod/index.js')]],
    ['src/Node_Modules/zod/index.ts', [], [plain('src/Node_Modules/zod/index.ts')]],
    ['src/.gitattributes', [], [plain('src/.gitattributes'), kind('src/.gitattributes')]],
    ['tests/a.test.ts.', [], [plain('tests/a.test.ts.')]],
    ['src/renderer/src/a b.ts', [], [plain('src/renderer/src/a b.ts')]],
    ['tests/ünï.test.ts', [], [plain('tests/ünï.test.ts')]],
    ['src/renderer/src/chat/chat.css', ['src/renderer/src/chat/chat.ts'], []],
    ['src/renderer/src/chat/New.tsx', ['src/renderer/src/chat/chat.ts'], []]
  ])('judges a new %s', (path, tree, expected) => {
    expect(refusals(path, tree)).toEqual(expected)
  })

  it('judges the name of a changed file too, but not its kind', () => {
    expect(pathRefusals([entry('src/a b.sql')], ['src/a b.sql'])).toEqual([plain('src/a b.sql')])
    expect(pathRefusals([entry('src/main/db/a.sql')], ['src/main/db/a.sql'])).toEqual([])
  })

  it('gives each reason once per path', () => {
    expect(pathRefusals([added('src/A/B.ts'), added('src/A/B.ts')], ['src/a/b.ts', 'src/A/B.ts'])).toEqual([inCase('src/A/B.ts', 'src/a'), place('src/A/B.ts', 'src/a/b.ts')])
  })

  it('holds for every path of the repo under src/, tests/ and docs/user/', () => {
    const paths = repoFiles.filter((p) => /^(src|tests|docs\/user)\//.test(p))
    expect(paths.length).toBeGreaterThan(1500)
    const got = pathRefusals(paths.map((p) => added(p)), paths).filter((r) => !r.endsWith(' is not a kind of file a fix adds'))
    expect(got).toEqual([])
  })
})

describe('code that goes to waldo (P5)', () => {
  const main = readdirSync(join(root, 'src/main'), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => `src/main/${e.name}/x.ts`)

  it('is all of src/ except the window, and 16 files of the window', () => {
    const paths = [...main, 'src/preload/index.ts', 'src/renderer/index.html', 'src/shared/chatPaths.ts', 'src/new/x.ts', ...WALDO_SRC]
    expect(main.length).toBeGreaterThan(20)
    expect(waldoPaths(paths)).toEqual(paths)
    expect(waldoPaths(['src/renderer/src/chat/docLink.ts', 'tests/x.test.ts', 'docs/user/chat.md', 'CHANGELOG.md'])).toEqual([])
    expect(WALDO_SRC).toHaveLength(16)
  })

  it('names only paths that are in the repo', () => {
    expect(FREE_SRC).toEqual(['src/renderer/src/'])
    for (const folder of FREE_SRC) expect(repoFiles.some((p) => p.startsWith(folder)), folder).toBe(true)
    for (const file of WALDO_SRC) expect(repoSet.has(file), file).toBe(true)
  })
})

describe('the imports of a file', () => {
  const tree = ['src/a.ts', 'src/b.tsx', 'src/c.mts', 'src/d.mjs', 'src/e/index.ts', 'src/f/index.tsx', 'src/g.json', 'tests/fakes/h.ts']
  const imports = (text: string): string[] => importsOf('tests/x.test.ts', text, tree)

  it('resolves each form from the folder of the file', () => {
    const text = [
      "import a from '../src/a'",
      "import {\n  b,\n  c\n} from '../src/b'",
      "export * from '../src/c'",
      "import '../src/d'",
      "const e = await import('../src/e')",
      "const f = require('../src/f')",
      "vi.mock('../src/g.json', () => ({}))",
      "vi.doMock('./fakes/h')",
      "await vi.importActual<typeof import('../src/a')>('../src/gone')"
    ].join('\n')
    expect([...imports(text)].sort()).toEqual(['src/a.ts', 'src/b.tsx', 'src/c.mts', 'src/d.mjs', 'src/e/index.ts', 'src/f/index.tsx', 'src/g.json', 'src/gone', 'tests/fakes/h.ts'])
  })

  it('leaves packages and type statements out', () => {
    expect(imports("import { join } from 'node:path'\nimport { x } from 'vitest'\n")).toEqual([])
    expect(imports("import type { A } from '../src/a'\nexport type { B } from '../src/b'\nimport type {\n  C,\n  D\n} from '../src/c'\nimport type * as E from '../src/d'\n")).toEqual([])
    // A type alias is no import, and hides none of what follows it.
    expect(imports("export type F = number\nconst x = await import('../src/a')\n")).toEqual(['src/a.ts'])
    expect(imports("import { type A, b } from '../src/a'\n")).toEqual(['src/a.ts'])
  })
})

describe('a test that may change (P6)', () => {
  const tree = ['src/renderer/src/chat/docLink.ts', CARD, 'src/shared/chatPaths.ts', 'src/shared/contracts.ts', 'src/main/profiles/env.ts', 'scripts/lib/githubWatch.mjs', 'tests/x.test.ts', 'tests/fakes/a.ts', 'tests/fakes/b.ts']
  const DOC_IMPORT = "import { a } from '../src/renderer/src/chat/docLink'\n"
  const free = (text: string, texts: Record<string, string> = {}): boolean => isFreeTest('tests/x.test.ts', { 'tests/x.test.ts': text, ...texts }, tree)

  it('is one that imports only code of the window', () => {
    expect(free(DOC_IMPORT)).toBe(true)
    expect(free(`${DOC_IMPORT}import type { C } from '../src/shared/contracts'\n`)).toBe(true)
  })

  it.each(['../src/shared/chatPaths', '../src/main/profiles/env', '../src/renderer/src/chat/PermissionCard', '../scripts/lib/githubWatch.mjs', '../src/gone', '../src/renderer/src/chat/gone'])('is not one that also imports %s', (other) => {
    expect(free(`${DOC_IMPORT}import { b } from '${other}'\n`)).toBe(false)
  })

  it('is not one that imports nothing of src/ or scripts/', () => {
    expect(free("import { it } from 'vitest'\n")).toBe(false)
  })

  it('follows the helpers it reaches, and is not free without the text of one', () => {
    const text = `${DOC_IMPORT}import './fakes/a'\n`
    const a = "import './b'\n"
    expect(free(text, { 'tests/fakes/a.ts': a, 'tests/fakes/b.ts': "import '../../src/main/profiles/env'\n" })).toBe(false)
    expect(free(text, { 'tests/fakes/a.ts': a })).toBe(false)
    expect(free(text)).toBe(false)
    expect(free(text, { 'tests/fakes/a.ts': a, 'tests/fakes/b.ts': "import './a'\n" })).toBe(true)
  })

  it('is not one that holds the file name of a card that goes to waldo', () => {
    expect(free(`${DOC_IMPORT}const f = 'remote/RemoteAccessCard.tsx'\n`)).toBe(false)
    expect(free(`${DOC_IMPORT}import './fakes/a'\n`, { 'tests/fakes/a.ts': '// see DownloadBar.tsx\n' })).toBe(false)
  })

  const repoFree = (name: string): boolean => isFreeTest(`tests/${name}.test.ts`, textsOf(`tests/${name}.test.ts`), repoFiles)

  it.each(['githubWatchFix', 'env', 'privateHome', 'runFiles', 'codexEnv', 'copilotEnv', 'localEnv', 'sessionsRunFiles', 'appToken', 'homeGuard', 'releaseScript', 'bumpMergeWorkflow', 'workflowFiles', 'brainNeedsView', 'browserTabView', 'spacesModel', 'remoteAccessCard'])(
    'keeps tests/%s.test.ts for waldo',
    (name) => {
      expect(repoSet.has(`tests/${name}.test.ts`)).toBe(true)
      expect(repoFree(name)).toBe(false)
    }
  )

  it('lets a fix change tests/panelMarkdownPath.test.ts', () => {
    expect(repoFree('panelMarkdownPath')).toBe(true)
  })
})

describe('files and size (P4)', () => {
  const src = (n: number, lines: { added: number; deleted: number }): DiffEntry[] => Array.from({ length: n }, (_, i) => entry(`src/renderer/src/chat/n${i}.ts`, lines))
  const withSrc = (entries: DiffEntry[]) => reasons((f) => (f.entries = [...entries, entry(DOC_TEST)]))

  it('takes the text of patchRefusal for more than 150 lines or 5 files under src/', () => {
    expect(withSrc(src(5, { added: 20, deleted: 10 }))).toEqual([])
    expect(withSrc([...src(1, { added: 150, deleted: 1 })])).toEqual(['the patch changes more than 150 lines under src/ (151)'])
    expect(withSrc(src(6, { added: 1, deleted: 1 }))).toEqual(['the patch changes more than 5 files under src/ (6)'])
  })

  /** `n` new files under `prefix` with `lines` added lines in all, beside the source file and the test of `good`. */
  const under = (prefix: string, n: number, lines: number, make = added): DiffEntry[] =>
    Array.from({ length: n }, (_, i) => make(`${prefix}${i}.test.ts`, { added: i === 0 ? lines - (n - 1) : 1 }))

  it('caps tests/ at 10 files and 500 lines', () => {
    const got = (entries: DiffEntry[]) => reasons((f) => (f.entries = [entry(DOC), ...entries]))
    expect(got(under('tests/n', 10, 500))).toEqual([])
    expect(got(under('tests/n', 11, 500))).toEqual(['more than 10 files or 500 lines change under tests/ (11, 500)'])
    expect(got(under('tests/n', 1, 501))).toEqual(['more than 10 files or 500 lines change under tests/ (1, 501)'])
  })

  it('caps docs/user/ at 3 pages and 40 lines', () => {
    const page = (name: string, lines: number): DiffEntry => entry(`docs/user/${name}.md`, { added: lines, deleted: 0 })
    const got = (...pages: DiffEntry[]) => reasons((f) => f.entries.push(...pages))
    expect(got(page('a', 38), page('b', 1), page('c', 1))).toEqual([])
    expect(got(page('a', 41))).toEqual(['more than 3 pages or 40 lines change under docs/user/ (1, 41)'])
    expect(got(page('a', 1), page('b', 1), page('c', 1), page('chat', 1))).toEqual(['more than 3 pages or 40 lines change under docs/user/ (4, 4)'])
    expect(got(removed('docs/user/a.md'))).toEqual(['docs/user/a.md: a fix adds or removes no guide page'])
  })

  it('lets CHANGELOG.md gain 3 lines, and lose none', () => {
    const got = (over: Partial<DiffEntry>) => reasons((f) => Object.assign(f.entries[2]!, over))
    expect(got({ added: 3 })).toEqual([])
    expect(got({ deleted: 1 })).toEqual(['CHANGELOG.md gains more than 3 lines or loses one'])
  })

  it('refuses a binary file anywhere', () => {
    expect(reasons((f) => (f.entries[0] = entry(DOC, { added: null, deleted: null })))).toEqual([`${DOC} is a binary file under src/`, `${DOC} is a binary file`])
  })
})

describe('tests of a fix (P6)', () => {
  const withRepo = (path: string, over: Partial<DiffEntry> = {}) => reasons((f) => {
    f.entries = [entry(DOC), entry(path, over)]
    f.tree = repoFiles
    f.oldTests = path.endsWith('.test.ts') && over.newMode !== '000000' ? [path] : []
    f.testTexts = path.endsWith('.test.ts') ? textsOf(path) : {}
  })
  const may = (path: string): string => `${path} may not change in a fix: waldo merges this one`

  it('keeps every test', () => {
    expect(withRepo('tests/panelMarkdownPath.test.ts', { newMode: '000000', added: 0 })).toEqual(['tests/panelMarkdownPath.test.ts is deleted, and a fix keeps every test: waldo merges this one'])
  })

  it.each(['tests/fakes/fakeSdk.ts', 'tests/windows-known-failures.txt', 'tests/homeGuard.test.ts', 'tests/env.test.ts'])('refuses a changed %s', (path) => {
    expect(repoSet.has(path)).toBe(true)
    expect(withRepo(path)).toEqual([may(path)])
  })

  it('takes a changed test of the window, and a new helper', () => {
    expect(withRepo('tests/panelMarkdownPath.test.ts')).toEqual([])
    expect(reasons((f) => f.entries.push(added('tests/fakes/newFake.ts')))).toEqual([])
  })

  it('judges a changed test also when the list of old tests lacks it', () => {
    expect(reasons((f) => {
      f.oldTests = []
      f.testTexts = {}
    })).toEqual([may(DOC_TEST)])
  })
})

describe('the texts for GitHub', () => {
  it('marks a LAND as success, and FIX and BLOCK as failure with their reason', () => {
    const post = (state: string, description: string): string[] => [
      'api', '-X', 'POST', `repos/{owner}/{repo}/statuses/${SHA}`, '-f', `state=${state}`, '-f', 'context=dozer/fix-review', '-f', `description=${description}`
    ]
    expect(markArgs({ sha: SHA, verdict: 'LAND', reason: 'ignored' })).toEqual(post('success', 'LAND by dozer-reviewer'))
    expect(markArgs({ sha: SHA, verdict: 'FIX', reason: 'the test\nshows nothing' })).toEqual(post('failure', 'FIX: the test shows nothing'))
    expect(markArgs({ sha: SHA, verdict: 'BLOCK' })).toEqual(post('failure', 'BLOCK: no reason given'))
    expect(markArgs({ sha: SHA, verdict: 'BLOCK', reason: 'x'.repeat(300) }).at(-1)).toBe(`description=BLOCK: ${'x'.repeat(133)}`)
  })

  it('writes one comment per head, with a marker, and notifies nobody', () => {
    const body = fixComment(SHA, ['one', '@mallory pushed\nto it'])
    expect(body).toBe(`Not merged automatically (fix merge): one; @\u200bmallory pushed to it. Waiting for waldo.\n\n<!-- dozer-fix-merge ${SHA} -->`)
    const failed = fixComment(SHA, ['the run did not finish, see https://run/1'], true)
    expect(failed).toBe(`Not merged automatically (fix merge): the run did not finish, see https://run/1. Waiting for waldo.\n\n<!-- dozer-fix-merge ${SHA} failed -->`)
    expect(fixReported([body], SHA)).toBe(true)
    expect(fixReported([body], SHA, true)).toBe(false)
    expect(fixReported([failed], SHA)).toBe(false)
    expect(fixReported([failed], SHA, true)).toBe(true)
    expect(fixReported([body], OLD)).toBe(false)
  })
})

import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { mergeVerdict } from '../scripts/lib/bumpMerge.mjs'
import type { PrFacts, Run, Status } from '../scripts/lib/bumpMerge.mjs'
import { autoMergeReady } from '../scripts/lib/githubWatch.mjs'

// Slice 238 (decisions 2601, 2658): a bump PR is merged only by the bump merge workflow, never by GitHub's auto-merge.

const SHA = 'a'.repeat(40)
const MERGE_BASE = 'c'.repeat(40)
const SDK = '@anthropic-ai/claude-agent-sdk'
const BOT = 'app/github-actions'
const HEAD_REF = 'agents/claude-0.3.357'
const TITLE = 'Agents: Claude 0.3.355 -> 0.3.357'
const REASON = 'auto-merge is on; only the bump merge workflow merges a bump PR (decision 2601)'
const ENABLED = { enabledAt: '2026-12-24T00:00:00Z' }

describe('autoMergeReady and the bump bot', () => {
  const pr = {
    author: BOT,
    baseRefName: 'main',
    isDraft: false,
    isCrossRepository: false,
    reviewDecision: 'APPROVED',
    autoMergeRequest: null as unknown,
    headRefOid: SHA,
    statusCheckRollup: [{ __typename: 'CheckRun', name: 'ci-mac', status: 'COMPLETED', conclusion: 'SUCCESS' }]
  }
  const reviews = [{ login: 'waldo1001', state: 'APPROVED', commit_id: SHA, submitted_at: '2026-12-21T10:00:00Z' }]

  it('is false for a bump PR even when it is approved on its head and trusted, and true for the same PR by a person', () => {
    expect(autoMergeReady(pr, reviews, 'waldo1001', true)).toBe(false)
    expect(autoMergeReady({ ...pr, author: 'PunkyGP' }, reviews, 'waldo1001', true)).toBe(true)
  })
})

// The smallest clean Claude bump, of the shape of tests/bumpMerge.test.ts: the two manifests, every required job green and the re-read status.
const manifests = (version: string) => {
  const entry = { version, resolved: `https://registry.npmjs.org/${SDK}/-/claude-agent-sdk-${version}.tgz`, integrity: `sha512-${Buffer.from(version).toString('base64')}` }
  const pkg = { dependencies: { [SDK]: version } }
  const lock = { lockfileVersion: 3, packages: { '': { dependencies: { [SDK]: version } }, [`node_modules/${SDK}`]: entry } }
  return { pkg: JSON.stringify(pkg), lock: JSON.stringify(lock) }
}
const base = manifests('0.3.355')
const head = manifests('0.3.357')
const contents = { 'package.json': { base: base.pkg, head: head.pkg }, 'package-lock.json': { base: base.lock, head: head.lock } }
const FILES = Object.keys(contents)

const clean: PrFacts = {
  number: 7,
  headPulls: [7],
  baseChanged: false,
  state: 'OPEN',
  isCrossRepository: false,
  author: BOT,
  title: TITLE,
  headRefName: HEAD_REF,
  baseRefName: 'main',
  headRefOid: SHA,
  files: FILES,
  argvDiff: null,
  contents
}
const JOBS: [string, string[]][] = [['ci.yml', ['ci-mac']], ['ci-x64.yml', ['build']], ['ci-windows.yml', ['windows']], ['bump-gates.yml', ['bump-probes', 'bump-mock-turn']]]
const runs: Run[] = JOBS.map(([file, names], i) => ({
  id: i + 1,
  path: `.github/workflows/${file}`,
  event: 'pull_request',
  pull_requests: [{ number: 7, base: 'main' }],
  head_branch: HEAD_REF,
  head_sha: SHA,
  status: 'completed',
  conclusion: 'success',
  jobs: names.map((name) => ({ name, status: 'completed', conclusion: 'success' }))
}))
const statuses: Status[] = [{ id: 1, context: 'dozer/claude-reread', state: 'success', creator: 'waldo1001' }]

describe('mergeVerdict and auto-merge', () => {
  it('refuses a clean bump with auto-merge on, for that reason only', () => {
    const v = mergeVerdict({ ...clean, autoMergeRequest: ENABLED }, runs, statuses)
    expect(v.ok).toBe(false)
    expect(v.reasons).toEqual([REASON])
  })

  it('gives no such reason when auto-merge is null or not there', () => {
    expect(mergeVerdict({ ...clean, autoMergeRequest: null }, runs, statuses)).toMatchObject({ ok: true, reasons: [] })
    expect(mergeVerdict(clean, runs, statuses)).toMatchObject({ ok: true, reasons: [] })
  })
})

// The command line, against a fake gh (BUMP_MERGE_GH, a .mjs file run through node). Its `pr view` answers only the fields that `--json`
// names, as gh does: a field that is not asked for never reaches the verdict.
describe('scripts/bump-merge.mjs verdict', () => {
  it('asks for the auto-merge request and refuses a PR that has one', () => {
    const dir = mkdtempSync(join(tmpdir(), 'bump-no-auto-merge-'))
    const gh = join(dir, 'gh.mjs')
    const pr = { author: { login: BOT }, baseRefName: 'main', headRefName: HEAD_REF, headRefOid: SHA, isCrossRepository: false, state: 'OPEN', title: TITLE, autoMergeRequest: ENABLED }
    // The files the script reads in any case; the pinned-version files stay as they are.
    const files: Record<string, { base: string; head: string }> = {
      ...contents,
      'src/main/codex/binary.ts': { base: '', head: '' },
      'src/main/copilot/runtime.ts': { base: '', head: '' }
    }
    const data = {
      pr,
      mergeBase: MERGE_BASE,
      files: FILES.map((f) => JSON.stringify([f, null])).join('\n'),
      contents: files,
      runs: runs.map(({ jobs: _jobs, ...r }) => JSON.stringify(r)).join('\n'),
      jobs: Object.fromEntries(runs.map((r) => [r.id, r.jobs.map((j) => JSON.stringify(j)).join('\n')])),
      statuses: statuses.map((s) => JSON.stringify(s)).join('\n')
    }
    writeFileSync(
      gh,
      `const d = ${JSON.stringify(data)}
const argv = process.argv.slice(2)
const a = argv.join(' ')
const content = /contents\\/(\\S+)\\?ref=(\\S+)/.exec(a)
if (a.startsWith('pr view')) console.log(JSON.stringify(Object.fromEntries(argv[argv.indexOf('--json') + 1].split(',').map((f) => [f, d.pr[f]]))))
else if (content) process.stdout.write(d.contents[content[1]][content[2] === d.mergeBase ? 'base' : 'head'])
else if (a.includes('.merge_base_commit.sha')) console.log(d.mergeBase)
else if (a.includes('/compare/main...${SHA}')) console.log(d.files)
else if (a.includes('/jobs')) console.log(d.jobs[/runs\\/(\\d+)\\/jobs/.exec(a)[1]])
else if (a.includes('/actions/runs?head_sha=${SHA}')) console.log(d.runs)
else if (a.includes('/pulls?head=')) console.log('7')
else if (a.includes('/issues/7/events')) console.log('"labeled"')
else if (a.includes('/statuses')) console.log(d.statuses)
else { console.error('unexpected ' + a); process.exit(1) }
`
    )
    const env = { ...process.env, BUMP_MERGE_GH: gh, GITHUB_OUTPUT: '' }
    const out = execFileSync(process.execPath, [resolve(__dirname, '../scripts/bump-merge.mjs'), 'verdict', '--pr', '7'], { encoding: 'utf8', env })
    expect(JSON.parse(out)).toEqual({ ok: false, sha: SHA, provider: 'claude', reasons: [REASON] })
  })
})

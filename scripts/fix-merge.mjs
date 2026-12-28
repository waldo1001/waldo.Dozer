#!/usr/bin/env node
// Slice 251a (decisions 2722-2744): the deterministic half of the fix merge: may the Dozer App merge this fix PR of Neo? It merges nothing
// itself. No library it loads needs an installed package.
//
//   node scripts/fix-merge.mjs verdict --pr <n>                 JSON { ok, sha, issue, mode, reasons }; exit 0, 2 something could not be read
//                                                               with env GITHUB_OUTPUT also ok, sha, reasons, and when ok: issue, title
//   node scripts/fix-merge.mjs report --pr <n> --sha <sha>      one comment per head with env REASONS (a JSON array); REASONS empty or []: a job
//                                                               did not finish or the merge failed (env RUN_URL); --sha '': the head of now
//   node scripts/fix-merge.mjs mark <pr> <sha> --verdict LAND|FIX|BLOCK [--reason <text>]   exit 0, 3 not a fix PR, 5 <sha> is not the head
//   env FIX_MERGE           the repository variable; when it is not defined, it is read from GitHub
//   env FIX_MERGE_GH        the gh binary (tests: a fake; a .mjs file runs through node)
//   env FIX_MERGE_RETRY_MS  the pause of mark (default 5000) and of the wait for mergeable (default 10000) (tests)
//   exit 1 anything else that failed, 64 usage
import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gateRuns, STATUS_CREATOR } from './lib/bumpMerge.mjs'
import { APP_LOGIN, FIX_JOBS, fixComment, fixReported, fixVerdict, importsOf, issueOfBranch, markArgs } from './lib/fixMerge.mjs'
import { parseDiffEntries } from './lib/githubWatch.mjs'
import { lastReleaseTag } from './lib/operatorRelease.mjs'
import { HeadMoved, sleep, waitForHead } from './lib/prHead.mjs'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const USAGE = 'usage: fix-merge.mjs verdict --pr <n> | report --pr <n> --sha <sha> | mark <pr> <sha> --verdict LAND|FIX|BLOCK [--reason <text>]'
/** The full name: a tag `origin/main` would win over the short one, and everyone with write access can push such a tag. */
const MAIN = 'refs/remotes/origin/main'
const DAY = 24 * 60 * 60 * 1000
const NUMBER = /^[1-9]\d*$/
const SHA = /^[0-9a-f]{40}$/

class Exit extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

const run = (bin, args) => execFileSync(bin, args, { cwd: repo, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
const gh = (args) => {
  const bin = process.env.FIX_MERGE_GH || 'gh'
  return /\.m?js$/.test(bin) ? run(process.execPath, [bin, ...args]) : run(bin, args)
}
const git = (args) => run('git', args)

const lines = (text) => text.split('\n').filter(Boolean)
const items = (args, jq) => lines(gh(['api', ...args, '--jq', `${jq} | @json`])).map((line) => JSON.parse(line))
/** Every item of a list, from all its pages. */
const list = (path, jq = '.[]') => items(['--paginate', path], jq)
const one = (path) => JSON.parse(gh(['api', path]))

/** `one`, or null when GitHub answers one of `statuses`. */
function oneOr(path, statuses) {
  try {
    return one(path)
  } catch (error) {
    if (statuses.includes(/\(HTTP (\d{3})\)/.exec(String(error.stderr))?.[1])) return null
    throw error
  }
}

const view = (number, fields) => JSON.parse(gh(['pr', 'view', String(number), '--json', fields]))
const loginOf = (user) => user?.login ?? 'ghost'
/** The newest item by id, or undefined. */
const newest = (found) => found.reduce((a, b) => (!a || b.id > a.id ? b : a), undefined)

// ---------------------------------------------------------------- what is read

/** The PR. GitHub answers UNKNOWN for `mergeable` until it has worked it out again, so an open PR is asked 6 more times, 10 s apart. */
function readPr(number) {
  const pr = view(number, 'author,autoMergeRequest,baseRefName,body,closingIssuesReferences,headRefName,headRefOid,isCrossRepository,isDraft,mergeable,state,title')
  if (!SHA.test(pr.headRefOid)) throw new Error('the PR has no head commit')
  for (let n = 0; n < 6 && pr.state === 'OPEN' && pr.mergeable === 'UNKNOWN'; n++) {
    sleep(Number(process.env.FIX_MERGE_RETRY_MS) || 10_000)
    pr.mergeable = view(number, 'mergeable').mergeable
  }
  return pr
}

/** Rule 1: env FIX_MERGE when it is defined, also when it is empty; else the repository variable, and none is ''. */
function variable() {
  if (process.env.FIX_MERGE !== undefined) return process.env.FIX_MERGE
  return oneOr('repos/{owner}/{repo}/actions/variables/FIX_MERGE', ['404'])?.value ?? ''
}

/** `none`: the answers of GitHub that mean no access; any other failure is one. */
function permissionOf(login, none = []) {
  const found = oneOr(`repos/{owner}/{repo}/collaborators/${encodeURIComponent(login)}/permission`, none)
  if (found === null) return 'none'
  if (typeof found.permission !== 'string') throw new Error(`no permission of ${login}`)
  return found.permission
}

const eventsOf = (number) => list(`repos/{owner}/{repo}/issues/${number}/events?per_page=100`)

/** The brake on a PR or an issue: its label `waits: owner`, and who took that off last. */
function brake(number, labels, events) {
  const off = newest(events.filter((e) => e.event === 'unlabeled' && e.label?.name === 'waits: owner'))
  return { on: number, label: labels.some((l) => l.name === 'waits: owner'), offBy: off ? loginOf(off.actor) : null }
}

/** The issue of the branch and its brake, or null when there is no such issue. */
function readIssue(number) {
  const found = oneOr(`repos/{owner}/{repo}/issues/${number}`, ['404', '410'])
  if (found === null) return null
  const author = loginOf(found.user)
  const issue = {
    number,
    isPull: 'pull_request' in found,
    state: found.state,
    labels: found.labels.map((l) => l.name),
    body: found.body ?? '',
    author,
    permission: permissionOf(author, ['404'])
  }
  return { issue, brake: brake(number, found.labels, eventsOf(number)) }
}

function readReviews(number) {
  const reviews = list(`repos/{owner}/{repo}/pulls/${number}/reviews?per_page=100`).map((r) => ({ id: r.id, login: loginOf(r.user), state: r.state }))
  // Only a reviewer who said more than a comment can stop the PR.
  const said = reviews.filter((r) => r.state !== 'COMMENTED' && r.state !== 'PENDING').map((r) => r.login)
  const permissions = new Map([...new Set(said)].map((login) => [login, permissionOf(login)]))
  return reviews.map((r) => ({ ...r, permission: permissions.get(r.login) ?? 'none' }))
}

/** The runs of the head, with their jobs on those that gate. */
function readRuns(number, branch, sha) {
  const runs = list(`repos/{owner}/{repo}/actions/runs?head_sha=${sha}&per_page=100`, '.workflow_runs[]').map((r) => ({
    id: r.id,
    path: r.path,
    event: r.event,
    head_branch: r.head_branch,
    head_sha: r.head_sha,
    status: r.status,
    conclusion: r.conclusion,
    created_at: r.created_at,
    pull_requests: r.pull_requests.map((p) => ({ number: p.number, base: p.base.ref })),
    jobs: []
  }))
  const gating = gateRuns(runs, { number, headRefName: branch, headRefOid: sha }, { required: FIX_JOBS, events: ['pull_request'] })
  for (const r of gating) r.jobs = list(`repos/{owner}/{repo}/actions/runs/${r.id}/jobs?per_page=100`, '.jobs[]')
  return runs
}

/**
 * The tree that a merge of `sha` into main would give, on the first line. Exit 1 is a conflict and still prints it; without a tree the diff
 * against it fails. Both settings are git's own defaults: a user's config must not hide a rename or a moved folder.
 */
function mergedTree(sha) {
  try {
    return git(['-c', 'merge.renames=true', '-c', 'merge.directoryRenames=conflict', 'merge-tree', '--write-tree', '--no-messages', MAIN, sha]).split('\n')[0]
  } catch (error) {
    if (error.status !== 1) throw error
    return error.stdout.split('\n')[0]
  }
}

/**
 * What the PR changes since it left main and what its merge would change on main, every path of the head and of main, and the changed tests
 * as they were before the fix.
 */
function readFiles(number, sha) {
  git(['fetch', '--quiet', 'origin', `+refs/heads/main:${MAIN}`, `pull/${number}/head`])
  const base = git(['merge-base', MAIN, sha]).trim()
  const diff = (from, to, format) => git(['diff', format, '-z', '--no-renames', '--no-ext-diff', '--no-textconv', '--ignore-submodules=none', '--no-color', from, to])
  const changes = (from, to) => parseDiffEntries(diff(from, to, '--raw'), diff(from, to, '--numstat'))
  const own = changes(base, sha)
  // A file that main renamed is changed by the merge at its new path, which the diff of the PR does not show (decisions 2725-2727, 2734).
  const ownPaths = new Set(own.map((e) => e.path))
  const entries = [...own, ...changes(MAIN, mergedTree(sha)).filter((e) => !ownPaths.has(e.path))]
  const names = (commit) => git(['ls-tree', '-r', '-z', '--name-only', commit]).split('\0').filter(Boolean)
  const tree = [...new Set([...names(sha), ...names(MAIN)])]
  const oldTests = own.filter((e) => e.oldMode !== '000000' && e.newMode !== '000000' && /^tests\/.*\.test\.ts$/.test(e.path)).map((e) => e.path)
  // The test as the merge base has it, with each helper it reaches: what the PR made of them does not count.
  const atBase = new Set(names(base))
  const testTexts = {}
  const queue = [...oldTests]
  while (queue.length > 0) {
    const path = queue.pop()
    if (Object.hasOwn(testTexts, path) || !atBase.has(path)) continue
    testTexts[path] = git(['show', `${base}:${path}`])
    queue.push(...importsOf(path, testTexts[path], tree).filter((p) => /^tests\/.*\.(ts|tsx|mts|mjs|js)$/.test(p)))
  }
  return { entries, tree, oldTests, testTexts }
}

/** CI and the releases of main. Of the runs on main the first page is enough. Call it after the fetch of `readFiles`. */
function readMain() {
  const runs = (file, query) => items([`repos/{owner}/{repo}/actions/workflows/${file}/runs?${query}`], '.workflow_runs[]')
  const ci = runs('ci.yml', 'branch=main&event=push&status=completed&per_page=100').find((r) => r.conclusion === 'success' || r.conclusion === 'failure')
  if (!ci) throw new Error('no finished CI run of main')
  return {
    ci: { conclusion: ci.conclusion, url: ci.html_url },
    releases: runs('operator-release.yml', 'per_page=100').map((r) => ({ status: r.status, url: r.html_url })),
    version: git(['show', `${MAIN}:VERSION`]).trim(),
    tag: lastReleaseTag(lines(git(['tag', '--merged', MAIN])))
  }
}

/** The merge times of the fix PRs that the Dozer App merged in the last 24 hours. */
function readLanded(now) {
  const closed = list('repos/{owner}/{repo}/pulls?state=closed&per_page=100', '.[] | {number, merged_at, head: {ref: .head.ref}}')
  return closed
    .filter((p) => p.merged_at && now - Date.parse(p.merged_at) < DAY && p.head.ref.startsWith('fix/'))
    .filter((p) => view(p.number, 'mergedBy').mergedBy?.login === APP_LOGIN)
    .map((p) => p.merged_at)
}

/** Reads everything about one head commit. A fact that cannot be read throws: it is never a missing reason. */
function verdict(number) {
  const pr = readPr(number)
  const sha = pr.headRefOid
  const branch = pr.headRefName
  const repository = one('repos/{owner}/{repo}').full_name
  const headPulls = list(`repos/{owner}/{repo}/pulls?head={owner}:${encodeURIComponent(branch)}&state=all&per_page=100`).map((p) => p.number)
  // The list always holds the judged PR: without it this is no answer, and an empty one would read as "no other PR".
  if (!headPulls.includes(Number(number))) throw new Error(`the PRs of the branch ${branch} do not hold #${number}`)
  const events = eventsOf(number)
  const ref = encodeURIComponent(branch).replaceAll('%2F', '/')
  const pushes = list(`repos/{owner}/{repo}/activity?ref=refs/heads/${ref}&per_page=100`).map((a) => ({ actor: loginOf(a.actor), after: a.after }))
  const issueNumber = issueOfBranch(branch)
  const found = issueNumber === null ? null : readIssue(issueNumber)
  const brakes = [brake(Number(number), one(`repos/{owner}/{repo}/issues/${number}`).labels, events), ...(found ? [found.brake] : [])]
  const reviews = readReviews(number)
  const runs = readRuns(Number(number), branch, sha)
  const statuses = list(`repos/{owner}/{repo}/commits/${sha}/statuses?per_page=100`).map((s) => ({ id: s.id, context: s.context, state: s.state, creator: loginOf(s.creator), created_at: s.created_at }))
  const files = readFiles(number, sha)
  const main = readMain()
  const now = new Date()
  const ready = newest(events.filter((e) => e.event === 'ready_for_review'))
  const facts = {
    now: now.toISOString(),
    variable: variable(),
    pr: {
      number: Number(number),
      state: pr.state,
      isDraft: pr.isDraft,
      readyBy: ready ? loginOf(ready.actor) : null,
      isCrossRepository: pr.isCrossRepository,
      author: pr.author?.login ?? '',
      title: pr.title,
      body: pr.body ?? '',
      headRefName: branch,
      baseRefName: pr.baseRefName,
      headRefOid: sha,
      mergeable: pr.mergeable,
      autoMergeRequest: pr.autoMergeRequest,
      headPulls,
      baseChanged: events.some((e) => e.event === 'base_ref_changed' || e.event === 'automatic_base_change_succeeded'),
      closes: pr.closingIssuesReferences.map((i) => ({ repository: `${i.repository.owner.login}/${i.repository.name}`, number: i.number }))
    },
    repository,
    pushes,
    issue: found?.issue ?? null,
    brakes,
    reviews,
    ...files,
    runs,
    statuses,
    main,
    landed: readLanded(now.getTime())
  }
  return { result: fixVerdict(facts), title: pr.title }
}

// ---------------------------------------------------------------- what is written

/** A fix PR: Neo's kind of branch, by waldo's login, from this repository. */
const isFixPr = (pr) => issueOfBranch(pr.headRefName) !== null && pr.author?.login === STATUS_CREATOR && pr.isCrossRepository === false

function report(number, given) {
  const pr = view(number, 'author,headRefName,headRefOid,isCrossRepository,state')
  const sha = given || pr.headRefOid
  const reasons = JSON.parse(process.env.REASONS || '[]')
  if (!Array.isArray(reasons)) throw new Error('REASONS is no JSON array')
  // Without a reason a job did not finish, or the merge itself failed.
  const failed = reasons.length === 0
  const why = failed ? [`the run did not finish, see ${process.env.RUN_URL || 'the run'}`] : reasons.map(String)
  console.log(why.join('\n'))
  if (pr.state !== 'OPEN' || !isFixPr(pr)) return
  const comments = `repos/{owner}/{repo}/issues/${number}/comments`
  // Only the workflow's own comments count: anyone can post the marker.
  const own = list(`${comments}?per_page=100`).filter((c) => c.user?.login === 'github-actions[bot]').map((c) => c.body ?? '')
  if (fixReported(own, sha, failed)) return console.log(`#${number}: already reported for ${sha}`)
  gh(['api', '-X', 'POST', comments, '-f', `body=${fixComment(sha, why, failed)}`])
}

function markOptions([number, sha, ...rest]) {
  const flags = {}
  for (let i = 0; i < rest.length; i += 2) {
    if (!['--verdict', '--reason'].includes(rest[i]) || rest[i + 1] === undefined) throw new Exit(64, USAGE)
    flags[rest[i]] = rest[i + 1]
  }
  const given = flags['--verdict']
  if (!NUMBER.test(number ?? '') || !SHA.test(sha ?? '') || !['LAND', 'FIX', 'BLOCK'].includes(given)) throw new Exit(64, USAGE)
  return { number, sha, verdict: given, reason: flags['--reason'] }
}

/** Posts the reviewer's verdict as `dozer/fix-review` on `sha`, only on the head of a fix PR. */
function mark({ number, sha, verdict: given, reason }) {
  const read = () => {
    const pr = view(number, 'author,headRefName,headRefOid,isCrossRepository')
    if (!isFixPr(pr)) throw new Exit(3, `#${number} is not a fix PR (author ${pr.author?.login}, branch ${pr.headRefName})`)
    return pr
  }
  try {
    waitForHead({ script: 'fix-merge', sha, read, git, pauseMs: Number(process.env.FIX_MERGE_RETRY_MS) || 5000 })
  } catch (error) {
    throw error instanceof HeadMoved ? new Exit(5, error.message) : error
  }
  gh(markArgs({ sha, verdict: given, reason }))
  console.log(`marked ${sha}: ${given}`)
}

// ----------------------------------------------------------------

function option(args, name, pattern) {
  const value = args[args.indexOf(name) + 1]
  if (!args.includes(name) || !pattern.test(value ?? '')) throw new Exit(64, USAGE)
  return value
}

function main([command, ...args]) {
  if (command === 'verdict') {
    const number = option(args, '--pr', NUMBER)
    let judged
    try {
      judged = verdict(number)
    } catch (error) {
      throw new Exit(2, `#${number} could not be read: ${error.stderr || error.message}`)
    }
    const { result, title } = judged
    console.log(JSON.stringify(result))
    // The judged title is the one the merge uses; it is written only when it passed its gate, which lets no newline through.
    const outputs = [`ok=${result.ok}`, `sha=${result.sha}`, `reasons=${JSON.stringify(result.reasons)}`, ...(result.ok ? [`issue=${result.issue}`, `title=${title}`] : [])]
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${outputs.join('\n')}\n`)
  } else if (command === 'report') report(option(args, '--pr', NUMBER), option(args, '--sha', /^([0-9a-f]{40})?$/))
  else if (command === 'mark') mark(markOptions(args))
  else throw new Exit(64, USAGE)
}

try {
  main(process.argv.slice(2))
} catch (error) {
  console.error(`fix-merge: ${error instanceof Exit ? error.message : error.stderr || error.message}`)
  process.exitCode = error instanceof Exit ? error.code : 1
}

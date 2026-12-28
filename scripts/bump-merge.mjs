#!/usr/bin/env node
// Slice 228 (decisions 2600-2602, 2627-2630): the steps of .github/workflows/bump-merge.yml. The merge itself is `gh` in the workflow.
//
//   node scripts/bump-merge.mjs verdict --pr <n>                may the App merge it? JSON { ok, sha, provider, reasons }; exit 0, 2 the PR could not be read
//   node scripts/bump-merge.mjs report --pr <n> --sha <sha>     one comment per head with env REASONS (a JSON array); both empty: the verdict
//                                                               job did not finish, and the comment links env RUN_URL
//   node scripts/bump-merge.mjs token                           an installation token of the App (env DOZER_APP_ID, DOZER_APP_PRIVATE_KEY,
//                                                               GITHUB_REPOSITORY), masked, as the step output `token`
//   env BUMP_MERGE_GH  the gh binary (tests: a fake; a .mjs file runs through node)
//   exit 1 anything else that failed, 64 usage
//
// The libraries are imported where they are used: `token` runs in the job that holds the App's key, which installs no package.
import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const USAGE = 'usage: bump-merge.mjs verdict --pr <n> | report --pr <n> --sha <sha> | token'

class Exit extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

const run = (bin, args) => execFileSync(bin, args, { cwd: repo, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
const gh = (args) => {
  const bin = process.env.BUMP_MERGE_GH || 'gh'
  return /\.m?js$/.test(bin) ? run(process.execPath, [bin, ...args]) : run(bin, args)
}
const git = (args) => run('git', args)
const lines = (text) => text.split('\n').filter(Boolean)
/** Every item of a paginated list, one JSON value per line. */
const list = (path, jq) => lines(gh(['api', '--paginate', path, '--jq', `${jq} | @json`])).map((l) => JSON.parse(l))

function option(args, name, pattern) {
  const value = args[args.indexOf(name) + 1]
  if (!args.includes(name) || !pattern.test(value ?? '')) throw new Exit(64, USAGE)
  return value
}
const prNumber = (args) => option(args, '--pr', /^[1-9]\d*$/)

/** Reads everything about one head commit. The files and the checks are asked for that commit, not for "the PR now". */
async function verdict(number) {
  const { ARGV_FILE } = await import('./lib/bumpReread.mjs')
  const { approvedForPin, foreignPinEntries, gateRuns, GATED_FILES, mergeVerdict, PIN_DIR, providerOf } = await import('./lib/bumpMerge.mjs')
  const pr = JSON.parse(gh(['pr', 'view', number, '--json', 'author,autoMergeRequest,baseRefName,headRefName,headRefOid,isCrossRepository,state,title']))
  const sha = pr.headRefOid
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error(`#${number}: no head commit`)
  // `compare` gives at most 300 files, far above what a bump changes; a full list is refused below.
  // One JSON value per file: a name that holds a newline stays one name.
  const files = list(`repos/{owner}/{repo}/compare/main...${sha}`, '.files[] | [.filename, .previous_filename]').flat().filter((f) => f !== null)
  let argvDiff = null
  if (files.includes(ARGV_FILE)) {
    git(['fetch', '--quiet', 'origin', '+refs/heads/main:refs/remotes/origin/main', `pull/${number}/head`])
    const base = git(['merge-base', 'refs/remotes/origin/main', sha]).trim()
    argvDiff = git(['diff', '--no-ext-diff', '--no-textconv', '--no-color', '--text', '-U1000000', base, sha, '--', ARGV_FILE])
  }
  // The gated files where the branch left main and at the head: that difference is what the squash merge applies, also when main went on.
  const mergeBase = gh(['api', `repos/{owner}/{repo}/compare/main...${sha}`, '--jq', '.merge_base_commit.sha']).trim()
  if (!/^[0-9a-f]{40}$/.test(mergeBase)) throw new Error(`#${number}: no merge base`)
  const content = (file, ref) => gh(['api', '-H', 'Accept: application/vnd.github.raw+json', `repos/{owner}/{repo}/contents/${file}?ref=${ref}`])
  // All of them: a provider's pinned-version file is checked against package.json also when the PR left it alone.
  const contents = Object.fromEntries(GATED_FILES.map((f) => [f, { base: content(f, mergeBase), head: content(f, sha) }]))
  const runs = list(`repos/{owner}/{repo}/actions/runs?head_sha=${sha}&per_page=100`, '.workflow_runs[] | {id, path, event, head_branch, head_sha, status, conclusion, pull_requests: [.pull_requests[] | {number, base: .base.ref}]}')
  // Every PR this branch ever had, open or closed, and whether this one was ever retargeted (by hand, or because its base was deleted).
  const headPulls = list(`repos/{owner}/{repo}/pulls?head={owner}:${encodeURIComponent(pr.headRefName)}&state=all&per_page=100`, '.[] | .number')
  const baseChanged = list(`repos/{owner}/{repo}/issues/${number}/events?per_page=100`, '.[] | .event').some((e) => e === 'base_ref_changed' || e === 'automatic_base_change_succeeded')
  const facts = { ...pr, number: Number(number), author: pr.author?.login ?? '', headPulls, baseChanged, files, argvDiff, contents }
  // A Codex bump with a protocol pin (decision 2657): what the head commit itself is, and whether waldo approved it or the commit before it.
  if (providerOf(pr.headRefName) === 'codex' && files.some((f) => f.startsWith(PIN_DIR))) {
    const commit = `repos/{owner}/{repo}/commits/${sha}`
    const headParents = lines(gh(['api', commit, '--jq', '.parents[].sha']))
    const headFiles = list(commit, '.files[] | [.filename, .previous_filename]').flat().filter((f) => f !== null)
    const pinVersion = content(`${PIN_DIR}VERSION`, sha).trim() || null
    const binaryVersion = /^export const PINNED_CODEX_VERSION = '([^']+)'$/m.exec(contents['src/main/codex/binary.ts'].head)?.[1] ?? null
    const reviews = list(`repos/{owner}/{repo}/pulls/${number}/reviews?per_page=100`, '.[] | {id, login: .user.login, state, commit_id, submitted_at}')
    const dismissals = list(`repos/{owner}/{repo}/issues/${number}/events?per_page=100`, '.[] | select(.event == "review_dismissed") | .dismissed_review | {review_id, state, dismissal_commit_id}')
    // Git's own list of the pin folder (decision 2704): the CI check reads the disk, and runs the code of the PR's branch.
    const tree = JSON.parse(gh(['api', `repos/{owner}/{repo}/git/trees/${sha}:${PIN_DIR.slice(0, -1)}?recursive=1`]))
    if (tree.truncated !== false) throw new Error(`#${number}: GitHub cut off the list of ${PIN_DIR}`)
    const scope = JSON.parse(content(`${PIN_DIR}scope.json`, sha))
    if (!Array.isArray(scope?.files)) throw new Error(`#${number}: ${PIN_DIR}scope.json lists no files`)
    const foreign = foreignPinEntries(tree.tree, scope.files)
    facts.pin = { headParents, headFiles, pinVersion, binaryVersion, foreign, approved: approvedForPin({ reviews, dismissals, parent: headParents[0], head: sha }) }
  }
  for (const r of gateRuns(runs, facts)) r.jobs = list(`repos/{owner}/{repo}/actions/runs/${r.id}/jobs?per_page=100`, '.jobs[] | {name, status, conclusion}')
  const statuses = list(`repos/{owner}/{repo}/commits/${sha}/statuses?per_page=100`, '.[] | {id, context, state, creator: .creator.login}')
  const result = mergeVerdict(facts, runs, statuses)
  if (files.length >= 300) Object.assign(result, { ok: false, reasons: [...result.reasons, 'too many files to judge'] })
  return { result, title: pr.title }
}

async function report(number, given) {
  const { alreadyReported, commentBody } = await import('./lib/bumpMerge.mjs')
  // A verdict job that did not finish gave no head and no reason.
  const failed = given === ''
  const sha = failed ? JSON.parse(gh(['pr', 'view', number, '--json', 'headRefOid'])).headRefOid : given
  const reasons = failed ? [`the verdict did not finish, see ${process.env.RUN_URL || 'the run'}`] : JSON.parse(process.env.REASONS ?? '[]')
  if (!Array.isArray(reasons) || reasons.length === 0) throw new Error('REASONS holds no reason')
  const comments = `repos/{owner}/{repo}/issues/${number}/comments`
  // Only the workflow's own comments count: another one with the marker does not silence the report.
  const own = list(`${comments}?per_page=100`, '.[] | select(.user.login == "github-actions[bot]") | .body')
  if (alreadyReported(own, sha, failed)) return console.log(`#${number}: already reported for ${sha}`)
  gh(['api', '-X', 'POST', comments, '-f', `body=${commentBody(sha, reasons, failed)}`])
}

async function token() {
  const { appJwt, installationToken } = await import('./lib/appToken.mjs')
  const { DOZER_APP_ID: id, DOZER_APP_PRIVATE_KEY: key, GITHUB_REPOSITORY: name, GITHUB_OUTPUT: out } = process.env
  if (!id || !key || !name || !out) throw new Error('DOZER_APP_ID, DOZER_APP_PRIVATE_KEY, GITHUB_REPOSITORY and GITHUB_OUTPUT must be set')
  const value = await installationToken(appJwt(id, key, Math.floor(Date.now() / 1000)), name)
  console.log(`::add-mask::${value}`)
  appendFileSync(out, `token=${value}\n`)
}

async function main([command, ...args]) {
  if (command === 'verdict') {
    const number = prNumber(args)
    let judged
    try {
      judged = await verdict(number)
    } catch (error) {
      throw new Exit(2, `#${number} could not be read: ${error.stderr || error.message}`)
    }
    const { result, title } = judged
    console.log(JSON.stringify(result))
    // The judged title is the one the merge uses; it is written only when it passed its pattern, which holds no newline.
    const outputs = [`ok=${result.ok}`, `sha=${result.sha}`, `reasons=${JSON.stringify(result.reasons)}`, ...(result.ok ? [`title=${title}`] : [])]
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${outputs.join('\n')}\n`)
  } else if (command === 'report') await report(prNumber(args), option(args, '--sha', /^([0-9a-f]{40})?$/))
  else if (command === 'token') await token()
  else throw new Exit(64, USAGE)
}

main(process.argv.slice(2)).catch((error) => {
  console.error(`bump-merge: ${error.stderr || error.message}`)
  process.exit(error instanceof Exit ? error.code : 1)
})

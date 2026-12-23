// Slice 228 (decisions 2600-2602, 2614, 2627, 2628): may the Dozer App merge this bump PR without waldo? Pure: no files, no processes.
import { ARGV_FILE, argvChangeIsCommentOnly, PUSH_FILES, STATUS_CONTEXT } from './bumpReread.mjs'
import { BUMP_BOT, BUMP_FILES } from './githubWatch.mjs'

/** Decision 2625: the only login whose `dozer/claude-reread` status counts. */
export const STATUS_CREATOR = 'waldo1001'

/** The check runs that must be green on the head: CI on the three platforms (decision 2628) and the bump gates of each provider (2614). */
const CI_CHECKS = ['ci-mac', 'build', 'windows']
export const REQUIRED_CHECKS = {
  claude: [...CI_CHECKS, 'bump-probes', 'bump-mock-turn'],
  codex: [...CI_CHECKS, 'bump-codex-protocol', 'bump-codex-probe'],
  copilot: [...CI_CHECKS, 'bump-copilot-probe']
}

/** Only a check run of GitHub Actions counts as a gate; another app could use the same name. */
const CHECK_APP = 'github-actions'

export function providerOf(headRefName) {
  return /^agents\/(claude|codex|copilot)-[0-9][0-9A-Za-z.-]*$/.exec(String(headRefName))?.[1] ?? null
}

/** The newest item by id, or undefined. */
const newest = (items) => items.reduce((a, b) => (!a || b.id > a.id ? b : a), undefined)

/**
 * `pr` is `{ state, isCrossRepository, author, headRefName, baseRefName, headRefOid, files, argvDiff }`: the author's login, the paths the
 * head changes against main (both names of a rename) and the full-context diff of argv.ts (null when it was not read).
 * `checks` are `{ id, name, head_sha, status, conclusion, app }` (app: the slug), `statuses` `{ id, context, state, creator }` (the login).
 */
export function mergeVerdict(pr, checks, statuses) {
  const sha = pr.headRefOid
  const provider = providerOf(pr.headRefName)
  const reasons = []
  if (pr.state !== 'OPEN') reasons.push(`the PR is not open (${pr.state})`)
  if (pr.isCrossRepository !== false) reasons.push('the PR comes from another repository')
  if (pr.author !== BUMP_BOT) reasons.push(`author ${pr.author} is not ${BUMP_BOT}`)
  if (provider === null) reasons.push(`branch ${pr.headRefName} is not a bump branch`)
  if (pr.baseRefName !== 'main') reasons.push(`base ${pr.baseRefName} is not main`)

  if (pr.files.length === 0) reasons.push('the PR changes no file')
  const allowed = provider === 'claude' ? [...BUMP_FILES, ...PUSH_FILES] : BUMP_FILES
  // Without a provider the branch is the reason: no list of files applies.
  for (const file of provider ? pr.files : []) if (!allowed.includes(file)) reasons.push(`${file} is not a file a ${provider} bump may change`)
  if (provider === 'claude' && pr.files.includes(ARGV_FILE) && !(typeof pr.argvDiff === 'string' && argvChangeIsCommentOnly(pr.argvDiff))) {
    reasons.push(`${ARGV_FILE} changes more than comments`)
  }

  const head = checks.filter((c) => c.head_sha === sha)
  for (const name of REQUIRED_CHECKS[provider] ?? CI_CHECKS) {
    const run = newest(head.filter((c) => c.name === name && c.app === CHECK_APP))
    if (run?.status !== 'completed' || run.conclusion !== 'success') reasons.push(`${name} not green on ${sha}`)
  }
  for (const c of head) if (c.status !== 'completed') reasons.push(`${c.name} still ${c.status}`)

  if (provider === 'claude') {
    const status = newest(statuses.filter((s) => s.context === STATUS_CONTEXT))
    if (status?.creator !== STATUS_CREATOR) reasons.push(`${STATUS_CONTEXT} not set by ${STATUS_CREATOR}`)
    else if (status.state !== 'success') reasons.push(`${STATUS_CONTEXT} is ${status.state} on ${sha}`)
  }
  return { ok: reasons.length === 0, sha, provider, reasons: [...new Set(reasons)] }
}

const marker = (sha) => `<!-- dozer-bump-merge ${sha} -->`

/** The one comment of a head that was not merged. An `@` of a file or branch name gets a zero-width space, so it notifies nobody. */
export function commentBody(sha, reasons) {
  const why = reasons.join('; ').replaceAll('@', '@\u200b')
  return `Not merged automatically (decision 2602): ${why}. Waiting for waldo.\n\n${marker(sha)}`
}

export function alreadyReported(bodies, sha) {
  return bodies.some((b) => b.includes(marker(sha)))
}

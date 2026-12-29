// Slice 230a (decisions 2608, 2619, 2631): may the operator release what is on main since the last tag, and is the release PR only a
// release? Pure: no files, no processes. No installed package: the job that holds the App's key runs this without `npm ci`.
import { releaseChangelog } from '../changelog-release.mjs'

const PROVIDERS = ['claude', 'codex', 'copilot']
/** The files a release PR changes, and the only ones it may (`scripts/bump-version.sh`). */
export const RELEASE_FILES = ['CHANGELOG.md', 'VERSION', 'package-lock.json', 'package.json']
export const CI_WORKFLOW = '.github/workflows/ci.yml'

const triple = (tag) => /^v(\d+)\.(\d+)\.(\d+)$/.exec(tag)?.slice(1).map(Number)

/** The highest `vX.Y.Z` of a list of tags, or null. */
export function lastReleaseTag(tags) {
  const found = tags.map((tag) => ({ tag, v: triple(tag) })).filter((t) => t.v)
  found.sort((a, b) => a.v[0] - b.v[0] || a.v[1] - b.v[1] || a.v[2] - b.v[2])
  return found.at(-1)?.tag ?? null
}

/** Decision 2631: always a patch version. */
export function nextPatch(version) {
  const [major, minor, patch] = triple(`v${version}`)
  return `${major}.${minor}.${patch + 1}`
}

/**
 * Decision 2754: no release while a pull request (a draft too) or an issue is open. `items` are `{ number, pull }`. The message that
 * refuses, or null. Numbers only: anybody can open an issue here, and a session reads this line.
 */
export function openWork(items) {
  if (items.length === 0) return null
  const names = [...items].sort((a, b) => a.number - b.number).map((i) => `${i.pull ? 'PR' : 'issue'} #${i.number}`)
  return `no release while a pull request or an issue is open (decision 2754): ${names.join(', ')}`
}

/** The provider of a bump PR as GitHub's REST API gives it, or null. Who merged it is judged apart. */
export function bumpProvider(pull, repo) {
  if (pull.user?.login !== 'github-actions[bot]' || pull.head?.repo?.full_name !== repo || pull.base?.ref !== 'main') return null
  return /^agents\/(claude|codex|copilot)-[0-9][0-9A-Za-z.-]*$/.exec(String(pull.head.ref))?.[1] ?? null
}

/**
 * Decision 2608: `commits` are `{ sha, parents, pulls }` of everything since the tag. Each must be a squash merge of a bump PR by the
 * Dozer App (`<slug>[bot]`); at least one. `{ ok: true, providers }` or `{ ok: false, message }`.
 */
export function judgeCommits(commits, { slug, repo }) {
  if (commits.length === 0) return { ok: false, message: 'nothing to release' }
  const found = new Set()
  for (const commit of commits) {
    const not = { ok: false, message: `${commit.sha} is not a bump merge` }
    const pull = commit.pulls.find((p) => p.merge_commit_sha === commit.sha)
    const provider = pull && bumpProvider(pull, repo)
    if (commit.parents.length !== 1 || !provider) return not
    if (!slug) return { ok: false, message: 'DOZER_APP_SLUG is not set' }
    if (pull.merged !== true || pull.merged_by?.login !== `${slug}[bot]`) return not
    found.add(provider)
  }
  return { ok: true, providers: PROVIDERS.filter((p) => found.has(p)) }
}

/** Decision 2619: one line per bumped provider. `versions` is `{ claude: { sdk, cli }, codex, copilot: { sdk, runtime } }`. */
export function changelogLines(providers, versions) {
  const line = {
    claude: () => `- Claude sessions run on Agent SDK ${versions.claude.sdk} (bundled Claude Code ${versions.claude.cli}).`,
    codex: () => `- Codex sessions run on Codex ${versions.codex}.`,
    copilot: () => `- Copilot sessions run on the Copilot SDK ${versions.copilot.sdk} (runtime ${versions.copilot.runtime}).`
  }
  return PROVIDERS.filter((p) => providers.includes(p)).map((p) => line[p]())
}

/** The changelog with `lines` under `## Unreleased`, which must be empty: a release of bumps says nothing else. */
export function addUnreleased(text, lines) {
  const all = text.split('\n')
  const start = all.indexOf('## Unreleased')
  if (start < 0) throw new Error('CHANGELOG.md has no "## Unreleased" section')
  let end = all.findIndex((l, i) => i > start && l.startsWith('## '))
  if (end < 0) end = all.length
  if (all.slice(start + 1, end).some((l) => l.trim() !== '')) throw new Error('CHANGELOG.md has lines under Unreleased')
  return [...all.slice(0, start + 1), '', ...lines, '', ...all.slice(end)].join('\n')
}

function sameJson(head, base, edit) {
  const expected = JSON.parse(base)
  edit(expected)
  return JSON.stringify(JSON.parse(head)) === JSON.stringify(expected)
}

/** The whole changelog the release must have, for the date its head names; anything else is a refusal. */
function releasedChangelog({ base, head }, version, lines) {
  const escaped = version.replaceAll('.', '\\.')
  const date = new RegExp(`^## ${escaped} \\((\\d{4}-\\d{2}-\\d{2})\\)$`, 'm').exec(head)?.[1]
  return date !== undefined && releaseChangelog(addUnreleased(base, lines), version, date).text === head
}

/**
 * Why the release PR is not only a release, or []. `files` are the paths it changes; `contents[path]` is `{ base, head }`, the text at
 * the commit it was built on and at its head.
 */
export function releaseGate({ files, contents, version, lines }) {
  const refused = files.filter((f) => !RELEASE_FILES.includes(f)).map((f) => `${f} is not a file a release may change`)
  refused.push(...RELEASE_FILES.filter((f) => !files.includes(f)).map((f) => `${f} is not changed`))
  if (refused.length > 0) return refused
  const unread = RELEASE_FILES.filter((f) => typeof contents[f]?.base !== 'string' || typeof contents[f]?.head !== 'string')
  if (unread.length > 0) return unread.map((f) => `${f} was not read`)
  const only = {
    VERSION: ({ head }) => (head === `${version}\n` ? null : `VERSION is not ${version}`),
    'package.json': ({ base, head }) => (sameJson(head, base, (p) => { p.version = version }) ? null : 'package.json changes more than its version'),
    'package-lock.json': ({ base, head }) =>
      sameJson(head, base, (l) => { l.version = version; l.packages[''].version = version }) ? null : 'package-lock.json changes more than its version',
    'CHANGELOG.md': (c) => (releasedChangelog(c, version, lines) ? null : 'CHANGELOG.md changes more than its new section')
  }
  try {
    return RELEASE_FILES.flatMap((f) => only[f](contents[f]) ?? [])
  } catch (error) {
    return [`the release files could not be judged: ${error.message}`]
  }
}

/**
 * Is it a run of this release? A `pull_request` run of the head's commit can belong to a second PR of the branch into another base,
 * whose workflow is not main's: it must list the release PR `pr`, and only PRs into main (as `counts` in bumpMerge.mjs, which this
 * job cannot import: it needs an installed package).
 */
function counts(run, { event, pr }) {
  if (event !== 'pull_request') return true
  const listed = run.pull_requests ?? []
  return listed.some((p) => p.number === pr) && listed.every((p) => p.base === 'main')
}

/**
 * `pending`, `success`, `failure` or `action_required` (GitHub holds the run until someone approves it) of the newest ci.yml run of
 * that commit, event and branch that counts. With `job`, that job alone decides; its run's `jobs` are `{ name, status, conclusion }`.
 */
export function runState(runs, want, job) {
  const { sha, event, branch } = want
  const own = runs.filter((r) => r.path === CI_WORKFLOW && r.head_sha === sha && r.event === event && r.head_branch === branch && counts(r, want))
  const run = own.reduce((a, b) => (!a || b.id > a.id ? b : a), undefined)
  if (!run) return 'pending'
  if (run.conclusion === 'action_required') return 'action_required'
  const found = job ? (run.jobs ?? []).find((j) => j.name === job) : run
  if (found?.status === 'completed') return found.conclusion === 'success' ? 'success' : 'failure'
  return run.status === 'completed' ? 'failure' : 'pending'
}

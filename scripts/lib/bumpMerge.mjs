// Slice 228 (decisions 2600-2602, 2614, 2627, 2628): may the Dozer App merge this bump PR without waldo? Pure: no files, no processes.
import { ARGV_FILE, argvChangeIsCommentOnly, PUSH_FILES, STATUS_CONTEXT } from './bumpReread.mjs'
import { approvedOnHead, BUMP_BOT, BUMP_FILES } from './githubWatch.mjs'

/** Decision 2625: the only login whose `dozer/claude-reread` status counts. */
export const STATUS_CREATOR = 'waldo1001'

/**
 * The jobs that must be green on the head, each with the workflow file that runs it: CI on the three platforms (decision 2628) and the bump
 * gates of each provider (2614). They are read from the Actions API: a check run of any name can be posted by any workflow.
 */
const workflow = (file) => `.github/workflows/${file}`
const CI_JOBS = [[workflow('ci.yml'), 'ci-mac'], [workflow('ci-x64.yml'), 'build'], [workflow('ci-windows.yml'), 'windows']]
const gate = (name) => [workflow('bump-gates.yml'), name]
export const REQUIRED_JOBS = {
  claude: [...CI_JOBS, gate('bump-probes'), gate('bump-mock-turn')],
  codex: [...CI_JOBS, gate('bump-codex-protocol'), gate('bump-codex-probe')],
  copilot: [...CI_JOBS, gate('bump-copilot-probe')]
}

export function providerOf(headRefName) {
  return /^agents\/(claude|codex|copilot)-[0-9][0-9A-Za-z.-]*$/.exec(String(headRefName))?.[1] ?? null
}

/** The newest item by id, or undefined. */
const newest = (items) => items.reduce((a, b) => (!a || b.id > a.id ? b : a), undefined)

/**
 * Does this run's workflow file come from main or from the head itself? A `pull_request` run takes it from the merge with the PR's base, so
 * it must be a run of the PR's own branch, and every PR it is listed under must go into main, the judged one among them. That list shows the
 * present base, so `mergeVerdict` also refuses a second PR of the branch and a changed base. `push` and `workflow_dispatch` runs take the
 * head's own files.
 */
function counts(run, pr) {
  if (run.event === 'push' || run.event === 'workflow_dispatch') return true
  if (run.event !== 'pull_request' || run.head_branch !== pr.headRefName) return false
  return run.pull_requests.some((p) => p.number === pr.number) && run.pull_requests.every((p) => p.base === 'main')
}

/** The kinds of run whose jobs gate a bump. */
const BUMP_EVENTS = ['push', 'workflow_dispatch', 'pull_request']

/**
 * The newest run that counts of each workflow file that holds a required job, on `sha`. The jobs of these runs are the gates. `required`
 * and `events` are those of the bump gate; the fix gate (slice 251a) gives its own jobs and counts `pull_request` runs alone.
 */
export function gateRuns(runs, pr, { required = Object.values(REQUIRED_JOBS).flat(), events = BUMP_EVENTS } = {}) {
  const paths = new Set(required.map(([path]) => path))
  return [...paths].flatMap((path) => newest(runs.filter((r) => r.path === path && r.head_sha === pr.headRefOid && events.includes(r.event) && counts(r, pr))) ?? [])
}

/** One reason per job of `required` that is not green in `latest`, the runs of `gateRuns`: every job of that name must be a success. */
export function jobReasons(latest, required, sha) {
  return required.flatMap(([path, name]) => {
    const jobs = latest.find((r) => r.path === path)?.jobs?.filter((j) => j.name === name) ?? []
    return jobs.length > 0 && jobs.every((j) => j.status === 'completed' && j.conclusion === 'success') ? [] : [`${name} not green on ${sha}`]
  })
}

// ---------------------------------------------------------------- content gate

const CLAUDE_SDK = '@anthropic-ai/claude-agent-sdk'
const CODEX = '@openai/codex'
const COPILOT_SDK = '@github/copilot-sdk'
const VERSION = /^\d+\.\d+\.\d+$/
const REGISTRY = 'https://registry.npmjs.org'

/**
 * What a bump of each provider changes (scripts/bump-agents.mjs): the packages package.json names, the lock entries, the SDK entry that
 * lists its platform packages, and the pinned-version constants. `version(spec)` is the plain version a package.json spec pins, `lockVersion`
 * what the lock entry of `name` then holds, `real` the package it is downloaded as.
 */
const plain = { version: (spec) => (VERSION.test(spec) ? spec : null), lockVersion: (name, v) => v, real: (name) => name }
const FAMILIES = {
  claude: { ...plain, direct: [CLAUDE_SDK], entry: /^@anthropic-ai\/claude-agent-sdk(-(darwin|linux|win32)-(arm64|x64)(-musl)?)?$/, main: CLAUDE_SDK, pins: {} },
  codex: {
    direct: [`${CODEX}-darwin-arm64`, `${CODEX}-darwin-x64`],
    entry: /^@openai\/codex-darwin-(arm64|x64)$/,
    main: null,
    pins: { 'src/main/codex/binary.ts': ['PINNED_CODEX_VERSION'] },
    packagePin: 'PINNED_CODEX_VERSION',
    version: (spec, name) => new RegExp(`^npm:@openai/codex@(\\d+\\.\\d+\\.\\d+)-${name.slice(CODEX.length + 1)}$`).exec(spec)?.[1] ?? null,
    lockVersion: (name, v) => `${v}-${name.slice(CODEX.length + 1)}`,
    real: () => CODEX
  },
  copilot: {
    ...plain,
    direct: [COPILOT_SDK, `${COPILOT_SDK}-darwin-arm64`, `${COPILOT_SDK}-darwin-x64`],
    entry: /^@github\/copilot-sdk(-(darwin|linux|linuxmusl|win32)-(arm64|x64))?$/,
    main: COPILOT_SDK,
    pins: { 'src/main/copilot/runtime.ts': ['PINNED_COPILOT_SDK_VERSION', 'PINNED_COPILOT_RUNTIME_VERSION'] },
    // The runtime is no package of package.json.
    packagePin: 'PINNED_COPILOT_SDK_VERSION'
  }
}
const PIN_FILES = Object.values(FAMILIES).flatMap((f) => Object.keys(f.pins))
/** The files whose content is judged, not only their name. */
export const GATED_FILES = ['package.json', 'package-lock.json', ...PIN_FILES]

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const own = (o, k) => (Object.hasOwn(o, k) ? o[k] : undefined)

/** The paths at which two JSON values differ, each with both values (undefined: not there). */
function changes(a, b, path = []) {
  if (JSON.stringify(a) === JSON.stringify(b)) return []
  if (!isObject(a) || !isObject(b)) return [{ path, from: a, to: b }]
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => changes(own(a, k), own(b, k), [...path, k]))
}

const spec = (pkg, name) => pkg.dependencies?.[name] ?? pkg.optionalDependencies?.[name]

/** Is plain version `a` (X.Y.Z, pre-release suffix of a codex platform ignored) higher than `b`? */
function higher(a, b) {
  const parts = (v) => /^(\d+)\.(\d+)\.(\d+)/.exec(v)?.slice(1).map(Number)
  const x = parts(a)
  const y = parts(b)
  const i = x && y ? x.findIndex((n, k) => n !== y[k]) : -1
  return i >= 0 && x[i] > y[i]
}

/** The one version all the provider's packages of the head's package.json pin, or null. */
function pinnedBy(family, pkg) {
  const found = new Set(family.direct.map((name) => family.version(String(spec(pkg, name)), name)))
  return found.size === 1 ? [...found][0] : null
}

function packageRefusals(provider, family, base, head) {
  const version = pinnedBy(family, head)
  const allowed = ({ path: [section, name, ...rest], from, to }) =>
    (section === 'dependencies' || section === 'optionalDependencies') && rest.length === 0 && family.direct.includes(name) &&
    typeof from === 'string' && typeof to === 'string' && version !== null && family.version(to, name) === version
  return changes(base, head).flatMap((c) => {
    if (!allowed(c)) return [`package.json changes more than the ${provider} versions: ${c.path.join('/')}`]
    const name = c.path[1]
    const from = family.version(c.from, name)
    return from !== null && higher(version, from) ? [] : [`${name} does not go up: ${from ?? c.from} -> ${version}`]
  })
}

function lockRefusals(provider, family, base, head, pkg) {
  const version = pinnedBy(family, pkg)
  const refused = new Set()
  const more = (path) => refused.add(`package-lock.json changes more than the ${provider} versions: ${path.join('/')}`)
  const touched = new Set()
  for (const { path, from, to } of changes(base, head)) {
    const [top, key, field, dep, ...rest] = path
    if (top !== 'packages' || rest.length > 0) more(path)
    else if (key === '') {
      // The root entry mirrors package.json. npm also writes (and drops) a copy of an optional package under `dependencies`.
      const optional = pkg.optionalDependencies?.[dep]
      const mirror = field === 'dependencies' && optional !== undefined && ((from === undefined && to === optional) || (to === undefined && from === optional))
      const bumped = (field === 'dependencies' || field === 'optionalDependencies') && family.direct.includes(dep) && typeof from === 'string' && to !== undefined && to === spec(pkg, dep)
      if (!mirror && !bumped) more(path)
    } else {
      const name = String(key).startsWith('node_modules/') ? key.slice('node_modules/'.length) : ''
      const both = typeof from === 'string' && typeof to === 'string'
      if (!family.entry.test(name) || !both) more(path)
      else if (dep === undefined && ['version', 'resolved', 'integrity'].includes(field)) touched.add(key)
      else if (field === 'optionalDependencies' && name === family.main && family.entry.test(dep) && to === version) touched.add(key)
      else more(path)
    }
  }
  for (const key of touched) {
    const name = key.slice('node_modules/'.length)
    const entry = head.packages[key]
    const expected = version === null ? null : family.lockVersion(name, version)
    const real = family.real(name)
    const was = base.packages[key].version
    if (was !== entry.version && !higher(String(entry.version), String(was))) refused.add(`${name} does not go up: ${was} -> ${entry.version}`)
    if (entry.version !== expected) more(['packages', key, 'version'])
    else if (entry.resolved !== `${REGISTRY}/${real}/-/${real.split('/').pop()}-${expected}.tgz`) refused.add(`package-lock.json: ${key} is not resolved from its ${REGISTRY}/ tarball`)
    if (!/^sha512-[A-Za-z0-9+/]+={0,2}$/.test(String(entry.integrity))) more(['packages', key, 'integrity'])
  }
  return [...refused]
}

/** A pinned-version file may differ from its base only in the version strings of the bumped provider's own constants. */
function pinRefusals(names, { base, head }, file) {
  const blank = (source) => names.reduce((text, name) => text.replace(new RegExp(`^export const ${name} = '\\d+\\.\\d+\\.\\d+'$`, 'm'), () => name), String(source))
  return blank(base) === blank(head) ? [] : [`${file} changes more than its pinned version`]
}

/** The provider's constant that names its package's version must say what package.json pins, also when the bump left its file alone. */
function packagePinRefusals(family, pkg, contents) {
  const version = pinnedBy(family, pkg)
  if (!family.packagePin || version === null) return []
  const [file] = Object.keys(family.pins)
  if (typeof contents[file]?.head !== 'string') return [`${file} was not read`]
  const value = new RegExp(`^export const ${family.packagePin} = '([^']*)'$`, 'm').exec(contents[file].head)?.[1]
  return value === version ? [] : [`${file}: ${family.packagePin} is not ${version}`]
}

/** `contents[path]` is `{ base, head }`: the text at the merge base with main and at the head. Only the gated files the PR changes are judged. */
function contentRefusals(provider, files, contents) {
  const family = FAMILIES[provider]
  const gated = files.filter((f) => GATED_FILES.includes(f))
  const needed = gated.includes('package-lock.json') ? [...new Set(['package.json', ...gated])] : gated
  const unread = needed.filter((f) => typeof contents[f]?.base !== 'string' || typeof contents[f]?.head !== 'string')
  if (unread.length > 0) return unread.map((f) => `${f} was not read`)
  try {
    const json = (file) => ({ base: JSON.parse(contents[file].base), head: JSON.parse(contents[file].head) })
    const pinned = gated.includes('package.json') ? packagePinRefusals(family, json('package.json').head, contents) : []
    return [...pinned, ...gated.flatMap((file) => {
      if (file === 'package.json') return packageRefusals(provider, family, json(file).base, json(file).head)
      if (file === 'package-lock.json') return lockRefusals(provider, family, json(file).base, json(file).head, json('package.json').head)
      return pinRefusals(family.pins[file] ?? [], contents[file], file)
    })]
  } catch (error) {
    return [`package.json or package-lock.json could not be judged: ${error.message}`]
  }
}

// ---------------------------------------------------------------- the accepted Codex protocol diff

/** Decision 2657: the only folder a Codex bump may change beside `BUMP_FILES`, and only by the one commit waldo's approval covers. */
export const PIN_DIR = 'docs/codex-protocol/'

/**
 * Slice 247 (decision 2704): what git's own tree of the pin folder holds beside the pin. `entries` have their path relative to the folder,
 * `files` are those of its scope.json. Only a plain file (100644) whose name is, letter for letter, one of the pin is part of it: a nested
 * repo, a link, a name in another case and a `.DS_Store` are not.
 */
export function foreignPinEntries(entries, files) {
  const known = new Set(['VERSION', 'files.sha256', 'scope.json', ...files])
  return entries.filter((e) => e.type !== 'tree' && !(e.mode === '100644' && known.has(e.path))).map((e) => e.path).sort()
}

/**
 * Why the head commit of a Codex bump is not that commit, or null. `headParents` and `headFiles` (both names of a rename) are the head's own,
 * `pinVersion` and `binaryVersion` what the head's VERSION and binary.ts say, `foreign` what `foreignPinEntries` found in the head's pin
 * folder, `approved` whether waldo's approval covers it (`approvedForPin`).
 */
export function acceptedPinRefusal({ provider, headParents, headFiles, pinVersion, binaryVersion, foreign, approved }) {
  if (provider !== 'codex') return `only a codex bump may change ${PIN_DIR}`
  if (headParents.length !== 1) return 'the pin commit is not a commit with one parent'
  const outside = headFiles.filter((f) => !f.startsWith(PIN_DIR))
  if (outside.length > 0) return `the pin commit also changes ${outside.join(', ')}`
  if (headFiles.length === 0) return 'the pin commit changes no file'
  if (pinVersion === null || binaryVersion === null || pinVersion !== binaryVersion) return `${PIN_DIR}VERSION is ${pinVersion}, PINNED_CODEX_VERSION is ${binaryVersion}`
  // Before the approval, so waldo reads it before he approves.
  if (foreign.length > 0) return `${PIN_DIR} holds what is not part of the pin: ${foreign.join(', ')}`
  if (approved !== true) return 'waldo approved neither the pin commit nor the commit before it'
  return null
}

/**
 * Is waldo's newest review that is not a comment an approval of the pin commit `head` (decision 2688) or of `parent`? The push of `head`
 * dismisses an approval of `parent` (dismiss_stale_reviews_on_push), so a review that exactly `head` dismissed while it was an approval still
 * counts. One waldo dismissed by hand, or another push dismissed, does not.
 */
export function approvedForPin({ reviews, dismissals, parent, head }) {
  const byPin = (id) => dismissals.some((d) => d.review_id === id && d.state === 'approved' && d.dismissal_commit_id === head)
  const read = reviews.map((r) => (r.state === 'DISMISSED' && byPin(r.id) ? { ...r, state: 'APPROVED' } : r))
  return [parent, head].some((commit) => approvedOnHead(read, STATUS_CREATOR, commit))
}

// ---------------------------------------------------------------- verdict

const TITLE = /^Agents: (Claude|Codex|Copilot) \S+ -> \S+$/

/**
 * `pr` is `{ number, headPulls, baseChanged, state, isCrossRepository, author, title, headRefName, baseRefName, headRefOid, files, argvDiff, contents, autoMergeRequest }`: the author's login, the
 * paths the head changes against main (both names of a rename), the full-context diff of argv.ts (null when it was not read) and the gated
 * files; on a Codex bump with a protocol pin also `pin`, what `acceptedPinRefusal` needs of the head commit.
 * `runs` are the Actions runs of the head, `{ id, path, event, pull_requests: [{ number, base }], head_branch, head_sha, status, conclusion, jobs }`,
 * with `jobs` (`{ name, status, conclusion }`) on those of `gateRuns`; `statuses` `{ id, context, state, creator }` (the login).
 */
export function mergeVerdict(pr, runs, statuses) {
  const sha = pr.headRefOid
  const provider = providerOf(pr.headRefName)
  const reasons = []
  if (pr.state !== 'OPEN') reasons.push(`the PR is not open (${pr.state})`)
  if (pr.isCrossRepository !== false) reasons.push('the PR comes from another repository')
  if (pr.author !== BUMP_BOT) reasons.push(`author ${pr.author} is not ${BUMP_BOT}`)
  if (provider === null) reasons.push(`branch ${pr.headRefName} is not a bump branch`)
  if (pr.baseRefName !== 'main') reasons.push(`base ${pr.baseRefName} is not main`)
  // It becomes the subject of the squash commit on main.
  if (!TITLE.test(pr.title)) reasons.push('the title is not "Agents: <Claude|Codex|Copilot> <from> -> <to>"')

  // A bump branch has exactly one PR (decision 987), whose base never changes. Another one can run workflow files that are not main's.
  const others = pr.headPulls.filter((n) => n !== pr.number)
  if (others.length > 0) reasons.push(`the branch ${pr.headRefName} has another PR: ${others.map((n) => `#${n}`).join(', ')}`)
  if (pr.baseChanged !== false) reasons.push('the base of the PR was changed')
  // GitHub's auto-merge would wait for `ci-mac` alone and land the PR past the gates of 2602. waldo turns it off.
  if (pr.autoMergeRequest !== null && pr.autoMergeRequest !== undefined) reasons.push('auto-merge is on; only the bump merge workflow merges a bump PR (decision 2601)')
  if (pr.files.length === 0) reasons.push('the PR changes no file')
  // Without a provider the branch is the reason: no list of files applies.
  if (provider) {
    const allowed = provider === 'claude' ? [...BUMP_FILES, ...PUSH_FILES] : BUMP_FILES
    // A protocol pin on a Codex bump is judged by its commit (decision 2657), not by the list of files.
    const pinned = provider === 'codex' ? pr.files.filter((f) => f.startsWith(PIN_DIR)) : []
    for (const file of pr.files) if (!allowed.includes(file) && !pinned.includes(file)) reasons.push(`${file} is not a file a ${provider} bump may change`)
    if (pinned.length > 0) {
      const refusal = pr.pin ? acceptedPinRefusal({ provider, ...pr.pin }) : 'the pin commit was not read'
      if (refusal !== null) reasons.push(refusal)
    }
    reasons.push(...contentRefusals(provider, pr.files, pr.contents))
  }
  if (provider === 'claude' && pr.files.includes(ARGV_FILE) && !(typeof pr.argvDiff === 'string' && argvChangeIsCommentOnly(pr.argvDiff))) {
    reasons.push(`${ARGV_FILE} changes more than comments`)
  }

  reasons.push(...jobReasons(gateRuns(runs, pr), REQUIRED_JOBS[provider] ?? CI_JOBS, sha))
  for (const r of runs) if (r.head_sha === sha && r.status !== 'completed') reasons.push(`${r.path} still ${r.status}`)

  if (provider === 'claude') {
    const status = newest(statuses.filter((s) => s.context === STATUS_CONTEXT))
    if (status?.creator !== STATUS_CREATOR) reasons.push(`${STATUS_CONTEXT} not set by ${STATUS_CREATOR}`)
    else if (status.state !== 'success') reasons.push(`${STATUS_CONTEXT} is ${status.state} on ${sha}`)
  }
  return { ok: reasons.length === 0, sha, provider, reasons: [...new Set(reasons)] }
}

// `failed`: the verdict job did not finish, so these are not yet the reasons of that head.
const marker = (sha, failed) => `<!-- dozer-bump-merge ${sha}${failed ? ' failed' : ''} -->`

/** The one comment of a head that was not merged. An `@` of a file or branch name gets a zero-width space, so it notifies nobody. */
export function commentBody(sha, reasons, failed = false) {
  const why = reasons.join('; ').replace(/\s+/g, ' ').replaceAll('@', '@\u200b')
  return `Not merged automatically (decision 2602): ${why}. Waiting for waldo.\n\n${marker(sha, failed)}`
}

export function alreadyReported(bodies, sha, failed = false) {
  return bodies.some((b) => b.includes(marker(sha, failed)))
}

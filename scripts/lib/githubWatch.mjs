// GitHub watch helpers (tools/github-watch). Pure functions: no process, no network, no file system (the imports are node:crypto's hash and comparePartIds of the slice queue).
// The CLI in scripts/github-watch.mjs wires them to git, gh, sandbox-exec and the state file.
import { createHash } from 'node:crypto'
import { comparePartIds } from './sliceQueue.mjs'

/** Marker at the end of every comment or review the watch posts, so a reader (and a later run) can tell them apart. */
export const MARKER = '<!-- dozer-watch -->'

/** The marker before the rename (slice 190e, rule 8): comments posted earlier still carry it, and both count as the watch's own. */
export const OLD_MARKER = '<!-- claunes-watch -->' // old name

/** Is this comment or review text one the watch posted (either marker)? */
export function isWatchComment(body) {
  const text = String(body ?? '')
  return text.includes(MARKER) || text.includes(OLD_MARKER)
}

/** The GitHub Actions bot that opens the agents-bump PRs. */
export const BUMP_BOT = 'app/github-actions'

/** First scan without a watermark looks back this far. */
export const FIRST_LOOKBACK_DAYS = 14

/** Rows asked per list; a full list means there may be more, and the watermark then stops at the last row seen. */
export const SCAN_LIMIT = 200

/** `done --at` refuses a time further than this in the future: a watermark ahead of now silences the watch. */
export const DONE_FUTURE_SLACK_MS = 60_000

/** Values of the ledger's `loop` key (close the loop) after which an issue is no longer offered as a follow-up. */
export const FOLLOW_UP_END = ['drafted', 'did-not-hold', 'closed']

/** The watermark stays this far behind the scan's start: GitHub's search index can trail an update by a moment. */
export const SCAN_OVERLAP_MS = 5 * 60_000

/**
 * Decision 2083: is the repo folder trusted by the account? Reads only `projects[<root>].hasTrustDialogAccepted` of the text of an account's
 * `.claude.json`, for each of the given paths (the repo root and its real path); true only for a literal `true`. Text that does not parse,
 * or has another shape, is not trusted. Nothing else of the file is returned.
 */
export function isFolderTrusted(claudeJsonText, paths) {
  let projects
  try {
    projects = JSON.parse(claudeJsonText)?.projects
  } catch {
    return false
  }
  if (!projects || typeof projects !== 'object') return false
  return paths.some((p) => Object.prototype.hasOwnProperty.call(projects, p) && projects[p]?.hasTrustDialogAccepted === true)
}

const NAME_RE = /^(pr|issue|stub)-([1-9][0-9]{0,6})$/
const ITEM_NAME_RE = /^((pr|issue|stub)-[1-9][0-9]{0,6}|flake-[0-9a-f]{12})$/
const SHA_RE = /^[0-9a-f]{40}$/
const FLAKE_RE = /^flake-[0-9a-f]{12}$/

/** `pr-12` (a ledger name only: PR code is never checked out), `issue-20`, `stub-20`. Throws on anything else. */
export function itemName(kind, number) {
  const name = `${kind}-${number}`
  parseItemName(name)
  return name
}

/**
 * Validates an item name; returns { kind, number }. The only way a path under .dozer-watch is formed.
 * `flake-<12 hex>` (slice 187) is a ledger name only: kind `flake`, no number.
 */
export function parseItemName(name) {
  const text = String(name)
  if (FLAKE_RE.test(text)) return { kind: 'flake' }
  const m = NAME_RE.exec(text)
  if (!m) throw new Error(`not an item name: ${JSON.stringify(name)} (expected pr-<n>, issue-<n>, stub-<n> or flake-<12 hex>)`)
  return { kind: m[1], number: Number(m[2]) }
}

/** A root that lies inside a watch worktree is a PR's copy of this script: refuse it. */
export function isWorktreeCopy(root) {
  return /[\\/]\.(dozer|claunes)-watch[\\/]wt[\\/]/.test(String(root).replace(/\\/g, '/') + '/')
}

export function emptyState() {
  return { version: 1, watermark: null, items: {}, stubRuns: {}, fixRuns: {}, mergeRuns: {}, list: [] }
}

/** `stubRuns` is an object of run time (the scan's doneAt) to a count; anything else, and any entry that is not a count, is dropped. */
function parseStubRuns(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return Object.fromEntries(Object.entries(value).filter(([, n]) => Number.isInteger(n) && n > 0))
}

/** `list` (slice 202a) is the item names of the last `needs-you`, in the order of its numbers; anything that is not an array of item names is dropped. */
function parseList(value) {
  if (!Array.isArray(value)) return []
  return value.filter((n) => typeof n === 'string' && ITEM_NAME_RE.test(n))
}

/** `fix` (slice 202b): `{ attempts: 0 to FIX_ATTEMPTS, startHead, pushedHead?, blockedHead? }`; anything else is dropped. */
function parseFix(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  if (!Number.isInteger(v.attempts) || v.attempts < 0 || v.attempts > FIX_ATTEMPTS) return null
  if (typeof v.startHead !== 'string' || !SHA_RE.test(v.startHead)) return null
  for (const key of ['pushedHead', 'blockedHead']) if (v[key] !== undefined && !(typeof v[key] === 'string' && SHA_RE.test(v[key]))) return null
  const out = { attempts: v.attempts, startHead: v.startHead }
  if (v.pushedHead !== undefined) out.pushedHead = v.pushedHead
  if (v.blockedHead !== undefined) out.blockedHead = v.blockedHead
  return out
}

/** The keys of a ledger entry that came with slices 202a, 202b and 250; a malformed value is dropped, the other keys stay as they are. */
function parseEntry(entry, name) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return entry
  const { needs, conflict, reruns, judgedHead, fix, fixFor, mainMerge, ...rest } = entry
  const out = { ...rest }
  const keptFix = parseFix(fix)
  if (keptFix) out.fix = keptFix
  if (typeof fixFor === 'string' && /^issue-[1-9][0-9]{0,6}$/.test(fixFor)) out.fixFor = fixFor
  // Slice 250 (rule 1): only a PR has a conflict question. A regex, not `parseItemName`: a throw here would make `parseState` give an empty state.
  const isPr = /^pr-[1-9][0-9]{0,6}$/.test(name)
  if (isPr && isConflict(conflict)) out.conflict = { text: conflict.text, since: conflict.since, ...(conflict.skipped === true ? { skipped: true } : {}) }
  if (isNeed(needs)) {
    // A conflict question of an old state file sits in `needs`: with no `conflict` stored it is read as that, so it is not reported again. With one stored
    // it stays a need (a question that only starts like one must not get lost), unless it is the stored text.
    const asConflict = isPr && needs.kind === 'question' && isConflictText(needs.text)
    if (asConflict && !out.conflict) out.conflict = { text: needs.text, since: needs.since }
    else if (!(asConflict && needs.text === out.conflict.text)) out.needs = { kind: needs.kind, text: needs.text, since: needs.since }
  }
  const keptReruns = Array.isArray(reruns) ? reruns.filter((r) => typeof r === 'string') : []
  if (keptReruns.length > 0) out.reruns = keptReruns
  if (typeof judgedHead === 'string' && SHA_RE.test(judgedHead)) out.judgedHead = judgedHead
  // `mainMerge` (slice 208b): the old and the new head of the watch's merge of main into the PR, only two 40-hex shas; `main` (slice 216) is the sha of main that was merged.
  if (mainMerge && typeof mainMerge === 'object' && !Array.isArray(mainMerge) && typeof mainMerge.from === 'string' && SHA_RE.test(mainMerge.from) && typeof mainMerge.to === 'string' && SHA_RE.test(mainMerge.to)) {
    out.mainMerge = { from: mainMerge.from, to: mainMerge.to }
    if (typeof mainMerge.main === 'string' && SHA_RE.test(mainMerge.main)) out.mainMerge.main = mainMerge.main
  }
  return out
}

function parseItems(items) {
  return Object.fromEntries(Object.entries(items).map(([name, entry]) => [name, parseEntry(entry, name)]))
}

/** Parses the state file text; unreadable or foreign content gives an empty state rather than a crash. */
export function parseState(text) {
  try {
    const s = JSON.parse(text)
    if (!s || typeof s !== 'object' || s.version !== 1 || typeof s.items !== 'object' || s.items === null) return emptyState()
    return { version: 1, watermark: typeof s.watermark === 'string' ? s.watermark : null, items: parseItems(s.items), stubRuns: parseStubRuns(s.stubRuns), fixRuns: parseStubRuns(s.fixRuns), mergeRuns: parseStubRuns(s.mergeRuns), list: parseList(s.list) }
  } catch {
    return emptyState()
  }
}

/** The `updated:>` bound of a scan: the watermark, or FIRST_LOOKBACK_DAYS before now. */
export function scanSince(state, now) {
  if (state.watermark) return state.watermark
  return new Date(now.getTime() - FIRST_LOOKBACK_DAYS * 86_400_000).toISOString()
}

/**
 * The time `done` may move the watermark to after this scan. Lists come oldest update first; a full list (limit rows)
 * may hide newer rows, so the watermark then stops at the last row of that list. Otherwise it is the scan's start minus
 * SCAN_OVERLAP_MS; items seen twice because of that margin are dropped by their ledger `seenUpdatedAt`.
 */
export function scanDoneAt(startedAt, lists, limit = SCAN_LIMIT) {
  let doneAt = new Date(Date.parse(startedAt) - SCAN_OVERLAP_MS).toISOString()
  let truncated = false
  for (const rows of lists) {
    if (rows.length < limit) continue
    truncated = true
    const last = new Date(rows[rows.length - 1].updatedAt).toISOString()
    if (Date.parse(last) < Date.parse(doneAt)) doneAt = last
  }
  return { doneAt, truncated }
}

/** True when `done --at <at>` is acceptable at time `now`. */
export function doneAtAllowed(at, now) {
  const t = Date.parse(at)
  return !Number.isNaN(t) && t <= now.getTime() + DONE_FUTURE_SLACK_MS
}

const LEDGER_KEYS = ['verdict', 'seenUpdatedAt', 'fixPr', 'slice', 'loop', 'note', 'needs', 'conflict', 'reruns', 'judgedHead', 'fix', 'fixFor', 'mainMerge']

/** Returns a new state with the patch merged into one item's ledger entry. Unknown keys are refused. */
export function applyLedger(state, name, patch) {
  parseItemName(name)
  for (const k of Object.keys(patch)) if (!LEDGER_KEYS.includes(k)) throw new Error(`unknown ledger key: ${k}`)
  const before = state.items[name] ?? {}
  return { ...state, items: { ...state.items, [name]: { ...before, ...patch } } }
}

function login(author) {
  return author && typeof author.login === 'string' ? author.login : ''
}

/** Decisions 2739 and 2740: an issue with a label `waits: ...` is Neo's, the watch leaves it alone. A row without labels has none. */
const neoLabel = (row) => (row.labels ?? []).map((l) => l.name).find((name) => name.startsWith('waits: '))

/**
 * Decides which open issues and PRs a run handles.
 * input: { issues, prs, state, self } where issues/prs are `gh ... list --json` rows
 * (number, title, url, author, updatedAt; PRs also isDraft).
 * Returns { items, skipped }: items carry kind, name, reason (new|updated; `scan` adds retry and checks finished, slice 189), lastVerdict and bump.
 * Our own posts are not guessed from comment text (anyone can write the marker): posting records the item's
 * `seenUpdatedAt` in the ledger, and only activity after that brings the item back.
 */
export function selectItems({ issues, prs, state, self }) {
  const items = []
  const skipped = []
  const since = state.watermark ? Date.parse(state.watermark) : -Infinity
  const consider = (kind, row) => {
    const name = itemName(kind, row.number)
    const entry = state.items[name]
    const updated = Date.parse(row.updatedAt)
    const author = login(row.author)
    const skip = (why) => skipped.push({ name, why })
    if (!(updated > since)) return skip('not updated since the watermark')
    const neo = kind === 'issue' ? neoLabel(row) : undefined
    if (neo !== undefined) return skip(`Neo has it (label ${neo})`)
    // The watch's own fix PR (`fixFor`, slice 202b) is judged like a collaborator's.
    if (kind === 'pr' && author === self && !entry?.fixFor) return skip('own PR (bypasses the ruleset; dozer-reviewer already ran)')
    // The bump bot opens its PRs as drafts and never marks them ready: those are reviewed as they are.
    if (kind === 'pr' && row.isDraft && author !== BUMP_BOT) return skip('draft PR (reviewed when it is marked ready)')
    if (entry?.seenUpdatedAt && !(updated > Date.parse(entry.seenUpdatedAt))) return skip('no activity since we handled it')
    items.push({
      kind,
      name,
      number: row.number,
      title: row.title,
      url: row.url,
      author,
      updatedAt: row.updatedAt,
      reason: entry ? (entry.verdict === 'FIXING' ? 'fix again' : 'updated') : 'new',
      lastVerdict: entry?.verdict ?? null,
      bump: kind === 'pr' && author === BUMP_BOT
    })
  }
  for (const r of issues ?? []) consider('issue', r)
  for (const r of prs ?? []) consider('pr', r)
  items.sort((a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt))
  return { items, skipped }
}

/**
 * Issues waiting for their fix to land (close the loop): a known fix PR, or a slice whose `Slice NN:` PR is still to
 * come. An issue leaves the list once its follow-up was drafted, failed or closed (the `loop` key, FOLLOW_UP_END), so
 * it is done once; a later verdict on new activity does not bring it back.
 */
export function followUps(state) {
  return Object.entries(state.items)
    .filter(([name, e]) => name.startsWith('issue-') && (e.fixPr || e.slice) && !FOLLOW_UP_END.includes(e.loop))
    .map(([name, e]) => ({ name, fixPr: e.fixPr ?? null, slice: e.slice ?? null, verdict: e.verdict ?? null }))
}

/**
 * The whole environment of a contained run: nothing of the caller's environment is passed on, so no token, no
 * config dir and no session variable reaches worktree code. HOME, TMPDIR, DOZER_HOME and the gh config are scratch folders.
 */
export function containedEnv({ pathDirs, scratch, cache, lang }) {
  return {
    PATH: [...new Set(pathDirs)].join(':'),
    HOME: `${scratch}/home`,
    TMPDIR: `${scratch}/t`,
    DOZER_HOME: `${scratch}/dozer`,
    GH_CONFIG_DIR: `${scratch}/gh`,
    GIT_CONFIG_NOSYSTEM: '1',
    LANG: lang || 'en_US.UTF-8',
    npm_config_cache: `${cache}/npm`,
    npm_config_logs_dir: `${scratch}/npm-logs`,
    npm_config_devdir: `${cache}/gyp`,
    npm_config_update_notifier: 'false',
    electron_config_cache: `${cache}/electron`,
    ELECTRON_CACHE: `${cache}/electron`
  }
}

/** System services every contained run may look up (user lookup, logging, file watching). */
export const MACH_ALLOWED = [
  'com.apple.system.opendirectoryd.libinfo',
  'com.apple.system.notification_center',
  'com.apple.system.logger',
  'com.apple.logd',
  'com.apple.diagnosticd',
  'com.apple.FSEvents'
]

/** Added for an install only: name lookup and certificate checks. Without them a test run cannot even resolve a name. */
export const MACH_ALLOWED_INSTALL = [
  'com.apple.dnssd.service',
  'com.apple.SystemConfiguration.DNSConfiguration',
  'com.apple.SystemConfiguration.configd',
  'com.apple.trustd',
  'com.apple.trustd.agent'
]

/** The helper's own path. A checkout holds a stub there, and its code can make no file of that name anywhere. */
export const HELPER_PATH = 'scripts/github-watch.mjs'

/** The text the helper puts at HELPER_PATH in every watch checkout. */
export const HELPER_STUB =
  "// Placed by the GitHub watch: a checkout's own copy of the helper never runs (decision 2023).\n" +
  "process.stderr.write('github-watch: this is a watch checkout; run the helper of the repo itself\\n')\n" +
  'process.exit(2)\n'

function sb(path) {
  const p = String(path)
  if (!p.startsWith('/') || /["\\\n]/.test(p)) throw new Error(`path cannot go into a sandbox profile: ${JSON.stringify(p)}`)
  return `"${p}"`
}

// The repo's tests make short-path scratch folders straight under /tmp (unix sockets), all named dozer-* or cl-*.
const TESTS_TMP = '(regex #"^/private/tmp/(dozer|cl)-")'
// Not the folders of a smoke run: a test copy of the app may be living there.
const SMOKE_TMP = '(regex #"^/private/tmp/dozer-smoke")'

// The helper's file name in any letter case (the volume ignores case), as a profile regex.
const HELPER_NAME_RE = HELPER_PATH.split('/')
  .pop()
  .replace(/[a-z]/g, (c) => `[${c}${c.toUpperCase()}]`)
  .replace(/\./g, '[.]')

/**
 * The macOS sandbox-exec profile of a contained run (decision 2023). Later rules win.
 * - writes: only inside the checkout and its scratch folder (and the download cache during an install); never the
 *   folders themselves (no rename or swap for a link), never the checkout's `.git`, never a file with the helper's
 *   name anywhere; the checkout's git folder only for the helper's own restore step (`gitWrite`);
 * - reads: nothing under the real home, the user's temp and cache folders, /tmp, other volumes, except the checkout,
 *   its own git folder (a one-commit clone, not the repo's), its scratch, the cache and the Node install;
 * - no system service beyond a short list: no keychain, no LaunchServices, no Apple events, no clipboard;
 * - signals only to its own processes; no terminal;
 * - unix sockets only its own; network: everything for an install (`network: true`), else 127.0.0.1 only and no name lookup.
 */
export function sandboxProfile({ worktree, gitDir, scratch, cache, home, readDirs = [], network, gitWrite = false }) {
  const own = `(subpath ${sb(worktree)}) (subpath ${sb(scratch)}) ${TESTS_TMP}`
  const lines = [
    '(version 1)',
    '(allow default)',
    '(deny file-write*)',
    `(allow file-write* ${own}${network ? ` (subpath ${sb(cache)})` : ''}${gitWrite ? ` (subpath ${sb(gitDir)})` : ''}`,
    // No /dev/tty: the terminal the helper was started from is not theirs. Pseudo-terminals are, for the terminal tests.
    '  (literal "/dev/null") (literal "/dev/zero") (literal "/dev/dtracehelper") (literal "/dev/ptmx")',
    // zsh keeps here-documents in /tmp/zsh*.
    '  (regex #"^/dev/ttys[0-9]+$") (regex #"^/dev/fd/[0-9]+$") (regex #"^/private/tmp/zsh[A-Za-z0-9]+$"))',
    `(deny file-write* (literal ${sb(worktree)}) (literal ${sb(scratch)}) (literal ${sb(cache)}) (literal ${sb(gitDir)})`,
    `  (literal ${sb(`${worktree}/.git`)}) (subpath ${sb(`${worktree}/.git`)})`,
    `  (literal ${sb(`${worktree}/scripts`)}) (regex #"/${HELPER_NAME_RE}$") ${SMOKE_TMP})`,
    `(deny file-read* (subpath ${sb(home)}) (subpath "/private/var/folders") (subpath "/private/tmp") (subpath "/Volumes") (subpath "/Users/Shared"))`,
    `(allow file-read-metadata (subpath ${sb(home)}) (subpath "/private/var/folders") (subpath "/private/tmp"))`,
    `(allow file-read* ${[worktree, gitDir, scratch, cache, ...readDirs].map((d) => `(subpath ${sb(d)})`).join(' ')} ${TESTS_TMP}`,
    '  (regex #"^/private/tmp/zsh[A-Za-z0-9]+$"))',
    `(deny file-read* ${SMOKE_TMP})`,
    '(deny mach-lookup)',
    `(allow mach-lookup ${[...MACH_ALLOWED, ...(network ? MACH_ALLOWED_INSTALL : [])].map((n) => `(global-name "${n}")`).join(' ')})`,
    '(deny appleevent-send)',
    '(deny job-creation)',
    '(deny signal)',
    '(allow signal (target same-sandbox))',
    '(deny process-info*)',
    '(allow process-info* (target same-sandbox))'
  ]
  if (network) {
    // Everything over IP, but of the unix sockets only its own and the name resolver: not the ssh agent, not another app.
    lines.push('(deny network* (regex #"^/"))', `(allow network* ${own} (literal "/private/var/run/mDNSResponder"))`, `(deny network* ${SMOKE_TMP})`)
  } else {
    lines.push(
      '(deny network*)',
      `(allow network-bind (local ip "localhost:*") ${own})`,
      `(allow network-inbound (local ip "localhost:*") ${own})`,
      `(allow network-outbound (remote ip "localhost:*") ${own})`,
      `(deny network* ${SMOKE_TMP})`
    )
  }
  return lines.join('\n') + '\n'
}

// --- Slice 187a: flaky tests on main and spec stubs ---

/** At most this many stubs are opened per run (decision 2116). */
export const STUB_CAP = 3

/** How many runs' stub counts the state keeps. */
const STUB_RUNS_KEPT = 20

/** The ledger name of a flaky test: one per file plus full test name (decision 2111). */
export function flakeKey(file, name) {
  return 'flake-' + createHash('sha256').update(`${file} > ${name}`).digest('hex').slice(0, 12)
}

const FAIL_LINE = / FAIL\s+(tests\/\S+\.test\.tsx?)\s+>\s+(.+)$/

// gh prints a colour code as ESC [ ... m in some places and as the characters ^ [ [ ... m (a caret and a bracket) in the real log (slice 189).
const COLOUR_CODE = /(?:\x1b|\^\[)\[[0-9;]*m/g

/** The distinct { file, name } of the vitest FAIL lines of a `gh run view --log-failed` log (colour codes stripped, both forms), in log order. */
export function parseFailedTests(log) {
  const seen = new Set()
  const out = []
  for (const line of String(log).replace(COLOUR_CODE, '').split('\n')) {
    const m = FAIL_LINE.exec(line.replace(/\r$/, ''))
    if (!m) continue
    const failure = { file: m[1], name: m[2].trim() }
    const id = `${failure.file}\n${failure.name}`
    if (seen.has(id)) continue
    seen.add(id)
    out.push(failure)
  }
  return out
}

/**
 * Decision 2120: main owns a failure when its file is not in the PR's diff and the same file and test name is in
 * the failures of main's last runs (`mainFailures` is the output of `main-failures`).
 */
export function mainOwnsFailure(failure, mainFailures, diffFiles) {
  if (diffFiles.includes(failure.file)) return false
  return mainFailures.failures.some((f) => f.file === failure.file && f.name === failure.name)
}

/** The file name part of a stub's title: lowercase, dashes between runs of other characters, 40 characters at most, no dash at either end. */
export function stubSlug(title) {
  return String(title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '')
}

/** Checks the text of an item's `stub.md` and returns { title }. Throws with the literal message when it is not a stub the run may open. */
export function parseStub(text) {
  const s = String(text)
  if (s.startsWith('---')) throw new Error('stub has frontmatter; the spec session adds it')
  const m = /^# Slice NN: (.{1,80})$/.exec(s.split('\n')[0].replace(/\r$/, ''))
  if (!m) throw new Error('the first line of the stub is not "# Slice NN: <title>" (title 1 to 80 characters)')
  return { title: m[1] }
}

/** Removes `seenUpdatedAt` from an item, so the next scan offers it again (P10). No other key changes. */
export function forgetSeen(state, name) {
  parseItemName(name)
  const entry = state.items[name]
  if (!entry) return state
  const { seenUpdatedAt: _gone, ...rest } = entry
  return { ...state, items: { ...state.items, [name]: rest } }
}

/** A new state with one more stub counted for the run `doneAt`; the 20 newest runs are kept. Keys are looked up as own keys only (`__proto__` is a key like any other). */
export function countStub(state, doneAt) {
  const before = stubsCounted(state, doneAt)
  const entries = Object.entries(state.stubRuns ?? {}).filter(([k]) => k !== doneAt)
  entries.push([doneAt, before + 1])
  return { ...state, stubRuns: Object.fromEntries(entries.slice(-STUB_RUNS_KEPT)) }
}

function stubsCounted(state, doneAt) {
  const runs = state.stubRuns ?? {}
  return Object.hasOwn(runs, doneAt) && Number.isInteger(runs[doneAt]) ? runs[doneAt] : 0
}

/** How many more stubs this run may open. */
export function stubsLeft(state, doneAt) {
  return Math.max(0, STUB_CAP - stubsCounted(state, doneAt))
}

// --- Slice 208a: the merge method (decision 2321) ---

/** `rebase` for a PR GitHub can rebase, `squash` for one it cannot (after a merge of main into the branch); null while GitHub has not computed it. */
export function mergeMethod(rebaseable) {
  if (rebaseable === true) return 'rebase'
  if (rebaseable === false) return 'squash'
  return null
}

// --- Slice 208b: merging main into a conflicting PR (decisions 2320-2330) ---

/** Rule 5 (P9): at most this many merges of main are pushed per run. */
export const CONFLICT_RUN_CAP = 5

/** Rule 6.3 (P3): the only files whose conflict the watch resolves. */
export const CONFLICT_RULE_FILES = ['DECISIONS.md', 'docs/slices/STATUS.md', 'docs/slices/README.md', 'package-lock.json']

/** A branch name goes into a refspec: plain characters only, no leading dash or dot. */
export const BRANCH_RE = /^[A-Za-z0-9_][A-Za-z0-9._/-]{0,199}$/

/** How many runs' merge counts the state keeps. */
const MERGE_RUNS_KEPT = 20

function mergeRunsCounted(state, doneAt) {
  const runs = state.mergeRuns ?? {}
  return Object.hasOwn(runs, doneAt) && Number.isInteger(runs[doneAt]) ? runs[doneAt] : 0
}

/** A new state with one more merge pushed in the run `doneAt`; the 20 newest runs are kept. */
export function countMergeRun(state, doneAt) {
  const before = mergeRunsCounted(state, doneAt)
  const entries = Object.entries(state.mergeRuns ?? {}).filter(([k]) => k !== doneAt)
  entries.push([doneAt, before + 1])
  return { ...state, mergeRuns: Object.fromEntries(entries.slice(-MERGE_RUNS_KEPT)) }
}

/** How many more merges this run may push. */
export function mergeRunsLeft(state, doneAt) {
  return Math.max(0, CONFLICT_RUN_CAP - mergeRunsCounted(state, doneAt))
}

const byNumber = (a, b) => Number(a) - Number(b)

// The key of a table row and how keys are ordered: the decision number, the part id, the slice number of the second cell.
const TABLE_RULES = {
  'DECISIONS.md': { key: /^\| ([0-9]+) \|/, order: byNumber },
  'docs/slices/STATUS.md': { key: /^\| ([0-9]{2,3}[a-z]?) /, order: comparePartIds },
  'docs/slices/README.md': { key: /^\|[^|]*\| \[([0-9]+) /, order: byNumber }
}

/**
 * Rule 6.4 (P3): the text of an append-only table file with git's conflict markers, resolved. Every hunk must hold only whole table rows (lines starting with `| `) on both sides;
 * the rows of both sides are joined, the same row twice is kept once, and they are sorted by their key. Throws `<path>: a conflict the rule does not resolve` for anything else:
 * a line that is not a row, a row without a key, the same key with different text, or markers that do not close.
 */
export function resolveTableConflict(path, text) {
  const rule = TABLE_RULES[path]
  if (!rule) throw new Error(`${path}: not a table file the watch resolves`)
  const refuse = () => new Error(`${path}: a conflict the rule does not resolve`)
  const lines = String(text).split('\n')
  const out = []
  let i = 0
  while (i < lines.length) {
    if (!lines[i].startsWith('<<<<<<<')) {
      out.push(lines[i++])
      continue
    }
    const ours = []
    const theirs = []
    let side = ours
    let inBase = false
    let split = false
    let closed = false
    for (i++; i < lines.length && !closed; i++) {
      const l = lines[i]
      if (l.startsWith('>>>>>>>')) closed = true
      else if (l.startsWith('<<<<<<<')) throw refuse()
      else if (l.startsWith('|||||||')) inBase = true
      else if (l === '=======') {
        inBase = false
        split = true
        side = theirs
      } else if (!inBase) side.push(l)
    }
    if (!closed || !split) throw refuse()
    const rows = new Map()
    for (const r of [...ours, ...theirs]) {
      const key = r.startsWith('| ') ? rule.key.exec(r)?.[1] : undefined
      if (key === undefined) throw refuse()
      if (rows.has(key) && rows.get(key) !== r) throw refuse()
      rows.set(key, r)
    }
    out.push(...[...rows.entries()].sort((a, b) => rule.order(a[0], b[0])).map(([, r]) => r))
  }
  return out.join('\n')
}

/**
 * Rules 4 (P7, P8, P10): which open PRs the watch merges main into. `rows` are `gh pr list --json number,author,baseRefName,isDraft,isCrossRepository,headRefName,headRefOid,mergeStateStatus`;
 * `trusted` says whether a login may be written to (the bump bot counts). Candidates are the numbers of the `DIRTY` PRs of base main, not draft, not cross-repository, of a trusted author, with a
 * branch name the watch pushes to, oldest number first. A Claude bump of the bot (`agents/claude-*`) is passed over: only a person merges main into it (decision 2683). One whose head is the watch's own last merge (`mainMerge.to`) is skipped while main is still the sha it merged (`mainMerge.main` is
 * `mainSha`): it conflicts again, and the watch does not loop. Once main moved, or when no main was recorded, it is a candidate again (slice 216).
 */
export function conflictCandidates(rows, state, trusted, mainSha) {
  const candidates = []
  const skipped = []
  for (const r of [...rows].sort((a, b) => a.number - b.number)) {
    if (r.mergeStateStatus !== 'DIRTY' || r.baseRefName !== 'main' || r.isDraft === true || r.isCrossRepository === true) continue
    if (!BRANCH_RE.test(String(r.headRefName))) continue
    if (!trusted(login(r.author))) continue
    // Slice 235: only a person merges main into a Claude bump. No `skipped` entry: that one would ask waldo a question.
    if (login(r.author) === BUMP_BOT && String(r.headRefName).startsWith('agents/claude-')) continue
    const merged = state.items[itemName('pr', r.number)]?.mainMerge
    if (merged && merged.to === r.headRefOid && merged.main === mainSha) {
      skipped.push({ pr: r.number, why: 'still conflicting after the watch merged main' })
      continue
    }
    candidates.push(r.number)
  }
  return { candidates, skipped }
}

/**
 * Slice 235 (decision 2685): why this npm may not rebuild package-lock.json, or null. `version` is what `npm --version` printed. npm 10 drops the `libc` lines
 * of the Linux packages, and the bump merge gate refuses that lock.
 */
export function lockNpmRefusal(version) {
  const v = String(version).trim()
  const major = v.split('.')[0]
  if (/^\d+$/.test(major) && Number(major) >= 11) return null
  return `npm 11 or newer is needed to rebuild package-lock.json (found ${v || 'no version'}; install Node 24)`
}

/**
 * Rule 7 (P4, P5): the ledger entry after the watch's merge of main (sha `main`) from head `from` to head `to`. `mainMerge` is always set (it stops a loop); the verdict (`judgedHead`) moves to `to`
 * only when it was judged on `from` and `filesOk` says the PR's diff against main still touches only files of its own diff.
 */
export function carryOver(entry, from, to, filesOk, main) {
  const next = { ...entry, mainMerge: { from, to, main } }
  if (filesOk && entry.judgedHead === from) next.judgedHead = to
  return next
}

// --- Slice 189: finished runs, rechecks, STUCK ---

/** The runs that finished with `success` or `failure`, in gh's order (newest first), the first `limit` of them. Cancelled and skipped runs do not count (decision 2132). */
export function finishedRuns(rows, limit) {
  return rows.filter((r) => r.conclusion === 'success' || r.conclusion === 'failure').slice(0, limit)
}

function isPending(check) {
  if (check.status !== undefined && check.status !== null && check.status !== '') return check.status !== 'COMPLETED'
  return check.state === 'PENDING' || check.state === 'EXPECTED'
}

/**
 * Decision 2134: is a bump PR that waited ready to be looked at again? `WAIT x64`: `CI x64` is there and green.
 * `WAIT CI`: there is a check and none is pending. `rollup` is `statusCheckRollup` of `gh pr view --json`.
 */
export function checksReady(verdict, rollup) {
  if (verdict === 'WAIT x64') {
    const x64 = rollup.filter((c) => c.workflowName === 'CI x64')
    return x64.length > 0 && x64.every((c) => c.status === 'COMPLETED' && c.conclusion === 'SUCCESS')
  }
  return rollup.length > 0 && !rollup.some(isPending)
}

/**
 * The `pr-` and `issue-` names of the ledger the scan reads one by one (decisions 2134, 2135 and 2155): not already in `items`, with a
 * verdict, and either without `seenUpdatedAt` or waiting (`WAIT ...`). The `loop` key plays no part here: `followUps` alone reads it,
 * so a handled follow-up never runs twice, while a STUCK or reset issue with `loop` set still comes back. Sorted by kind, then number.
 */
export function recheckNames(state, items) {
  const have = new Set(items.map((i) => i.name))
  return Object.entries(state.items)
    .filter(([name, e]) => /^(pr|issue)-[1-9][0-9]{0,6}$/.test(name) && !have.has(name) && e.verdict && (!e.seenUpdatedAt || e.verdict.startsWith('WAIT ') || e.verdict === 'FIXING'))
    .map(([name]) => ({ name, kind: name.startsWith('pr-') ? 0 : 1, number: Number(name.split('-')[1]) }))
    .sort((a, b) => a.kind - b.kind || a.number - b.number)
    .map((n) => n.name)
}

/**
 * Decides which rechecked rows (`gh pr|issue view`, with `kind`, `state` and, for a PR, `statusCheckRollup`) the scan returns. First match wins:
 * closed, own PR, draft that is not the bump bot's, no `seenUpdatedAt` (retry), `WAIT x64` / `WAIT CI` with finished checks (checks finished), else waiting.
 */
export function selectRechecks({ rows, state, self }) {
  const items = []
  const skipped = []
  for (const row of rows) {
    const name = itemName(row.kind, row.number)
    const entry = state.items[name]
    const author = login(row.author)
    const skip = (why) => skipped.push({ name, why })
    const item = (reason) =>
      items.push({
        kind: row.kind,
        name,
        number: row.number,
        title: row.title,
        url: row.url,
        author,
        updatedAt: row.updatedAt,
        reason,
        lastVerdict: entry?.verdict ?? null,
        bump: row.kind === 'pr' && author === BUMP_BOT
      })
    const neo = row.kind === 'issue' ? neoLabel(row) : undefined
    if (row.state !== 'OPEN') skip('closed')
    else if (neo !== undefined) skip(`Neo has it (label ${neo})`)
    else if (row.kind === 'pr' && author === self && !entry?.fixFor) skip('own PR (bypasses the ruleset; dozer-reviewer already ran)')
    else if (row.kind === 'pr' && row.isDraft && author !== BUMP_BOT) skip('draft PR (reviewed when it is marked ready)')
    else if (entry?.verdict === 'FIXING') item('fix again')
    else if (!entry?.seenUpdatedAt) item('retry')
    else if (entry.verdict?.startsWith('WAIT x64') && checksReady('WAIT x64', row.statusCheckRollup ?? [])) item('checks finished')
    else if (entry.verdict?.startsWith('WAIT CI') && checksReady('WAIT CI', row.statusCheckRollup ?? [])) item('checks finished')
    else skip('still waiting for its checks')
  }
  return { items, skipped }
}

/**
 * `ledger stuck` (decision 2135): an item whose session gave no verdict. The first time its `seenUpdatedAt` goes, so the next scan returns it once;
 * stuck again, `seenUpdatedAt` is `seen`, so it stays quiet until GitHub activity or `forget-seen`.
 */
export function markStuck(state, name, seen) {
  const { kind } = parseItemName(name)
  if (kind !== 'pr' && kind !== 'issue') throw new Error(`${name}: only a pr- or issue- item can be stuck`)
  const before = state.items[name] ?? {}
  const { seenUpdatedAt: _gone, ...rest } = before
  const entry = before.verdict === 'STUCK' ? { ...rest, verdict: 'STUCK', seenUpdatedAt: seen } : { ...rest, verdict: 'STUCK' }
  return { ...state, items: { ...state.items, [name]: entry } }
}

// --- Slice 202a: CI release and rerun, auto-merge, the list of what waits for waldo (decisions 2248-2265) ---

/** The files a bump of the agents touches (`scripts/bump-agents.mjs` PIN_FILES): `ci release` takes a PR with no other file. */
export const BUMP_FILES = ['package.json', 'package-lock.json', 'src/main/codex/binary.ts', 'src/main/copilot/runtime.ts']

/** Rule 5: a collaborator who may write. `read`, `triage` and every stranger are not trusted. */
export function isTrusted(permission) {
  return ['admin', 'maintain', 'write'].includes(permission)
}

/** Rule 1: why `ci release` may not release the runs of this PR, or null. `pr` is `gh pr view --json state,author,...` with the author's login and the file paths. */
export function releaseRefusal(pr) {
  if (pr.state !== 'OPEN') return `the PR is not open (${pr.state})`
  if (pr.author !== BUMP_BOT) return `the author is ${pr.author}, not ${BUMP_BOT}`
  if (pr.isCrossRepository) return 'the PR is cross-repository'
  if (!String(pr.headRefName).startsWith('agents/')) return `the branch ${pr.headRefName} does not start with agents/`
  if (pr.files.length === 0) return 'the PR changes no file'
  const other = pr.files.filter((f) => !BUMP_FILES.includes(f))
  if (other.length > 0) return `the PR changes ${other.join(', ')}, which a bump does not`
  return null
}

/** Rule 2: why `ci rerun` may not rerun this run, or null. `key` is `<workflow>@<head>`; `failed` is `parseFailedTests` of the run's failed log. */
export function rerunRefusal({ conclusion, failed, files, reruns, key }) {
  if (reruns.includes(key)) return 'already rerun'
  if (conclusion !== 'failure') return `the newest run did not fail (${conclusion || 'not finished'})`
  const inDiff = failed.filter((f) => files.includes(f.file))
  if (inDiff.length > 0) return `the failing test file ${[...new Set(inDiff.map((f) => f.file))].join(', ')} is in the PR's diff`
  return null
}

/** The reruns of a ledger entry are kept to the 10 newest. */
export const RERUNS_KEPT = 10

function isCheckNamed(check, name) {
  return check.name === name || check.context === name
}

/** Did a check named `ci-mac` finish with anything but SUCCESS? (A check still running or not there does not count: auto-merge waits for it.) */
export function ciMacFailed(rollup) {
  return rollup.some((c) => isCheckNamed(c, 'ci-mac') && !isPending(c) && c.conclusion !== 'SUCCESS' && c.state !== 'SUCCESS')
}

/** Did `ci-mac` finish with SUCCESS? At least one such check, and every one of them (a rerun leaves the older result in the rollup too). */
export function ciMacSucceeded(rollup) {
  const macs = rollup.filter((c) => isCheckNamed(c, 'ci-mac'))
  return macs.length > 0 && macs.every((c) => (c.status === 'COMPLETED' && c.conclusion === 'SUCCESS') || c.state === 'SUCCESS')
}

/**
 * Rule 3: may `merge auto` turn auto-merge on? `reviews` are `{ login, state, commit_id, submitted_at }`; `self` is the login the watch writes as; `trusted` is
 * `isTrusted` of the author's permission. waldo's own newest review that is not a comment must be an approval of exactly `headRefOid`.
 */
export function autoMergeReady(pr, reviews, self, trusted) {
  // Decision 2601: a bump PR is merged only by the bump merge workflow, never by auto-merge, which would wait for `ci-mac` alone.
  if (pr.author === BUMP_BOT) return false
  if (pr.author === self || !trusted || pr.isDraft || pr.isCrossRepository || pr.baseRefName !== 'main') return false
  if (pr.reviewDecision !== 'APPROVED' || pr.autoMergeRequest) return false
  if (ciMacFailed(pr.statusCheckRollup ?? [])) return false
  return approvedOnHead(reviews, self, pr.headRefOid)
}

/** Did `self` approve exactly `head`? Their newest review that is not a comment (or a pending one) must be an approval of that commit. */
export function approvedOnHead(reviews, self, head) {
  const own = reviews.filter((r) => r.login === self && r.state !== 'COMMENTED' && r.state !== 'PENDING').sort((a, b) => Date.parse(a.submitted_at) - Date.parse(b.submitted_at))
  const newest = own[own.length - 1]
  return newest !== undefined && newest.state === 'APPROVED' && newest.commit_id === head
}

const NEED_KINDS = ['approve', 'merge', 'question', 'post', 'spec']
const NEED_TEXT_MAX = 200

// A line break or another control character in a text could print a fake numbered entry in the list (text of a PR or an issue reaches it).
const NEED_TEXT_BAD = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/

function isNeed(v) {
  return (
    !!v &&
    typeof v === 'object' &&
    NEED_KINDS.includes(v.kind) &&
    typeof v.text === 'string' &&
    v.text.length >= 1 &&
    v.text.length <= NEED_TEXT_MAX &&
    !NEED_TEXT_BAD.test(v.text) &&
    typeof v.since === 'string' &&
    !Number.isNaN(Date.parse(v.since))
  )
}

/**
 * Rule 4: sets or (with `null`) clears what an item needs from waldo. `since` stays while the kind is the same, otherwise it is `now`.
 * Throws on a kind that is not one of NEED_KINDS or a text that is not 1 to 200 characters.
 */
export function setNeed(state, name, need, now) {
  parseItemName(name)
  const before = state.items[name] ?? {}
  if (need === null) {
    if (!state.items[name]) return state
    const { needs: _gone, ...rest } = before
    return { ...state, items: { ...state.items, [name]: rest } }
  }
  if (!NEED_KINDS.includes(need.kind)) throw new Error(`kind is one of ${NEED_KINDS.join(', ')}: ${need.kind}`)
  if (typeof need.text !== 'string' || need.text.length < 1 || need.text.length > NEED_TEXT_MAX) throw new Error(`text is 1 to ${NEED_TEXT_MAX} characters`)
  if (NEED_TEXT_BAD.test(need.text)) throw new Error('text holds a line break or another control character')
  const since = before.needs?.kind === need.kind ? before.needs.since : now
  return { ...state, items: { ...state.items, [name]: { ...before, needs: { kind: need.kind, text: need.text, since } } } }
}

/** The starts of the conflict questions of a run (SKILL.md, Turn 1 step 1; decisions 2330, 2487, 2715). */
const CONFLICT_PREFIXES = ['Conflicts with main in ', 'Still conflicting with main', 'Could not merge main into this PR: ']

function isConflictText(text) {
  return CONFLICT_PREFIXES.some((p) => text.startsWith(p))
}

function isConflict(v) {
  return !!v && typeof v === 'object' && isNeed({ kind: 'question', text: v.text, since: v.since }) && isConflictText(v.text)
}

/**
 * Slice 250 (rule 2, decision 2719): stores the conflict question of a PR, kept apart from `needs`, and returns `{ state, news }`. `news` is false, and the state
 * unchanged, while the same text is there (also a skipped one). A new text keeps `since` and is no longer skipped. Throws on a text that is not a conflict question.
 */
export function setConflict(state, name, text, now) {
  if (parseItemName(name).kind !== 'pr') throw new Error(`${name}: only a pr- item has a conflict question`)
  setNeed(state, name, { kind: 'question', text }, now) // the same checks of the text; its result is not used
  if (!isConflictText(text)) throw new Error(`text starts with one of: ${CONFLICT_PREFIXES.map((p) => JSON.stringify(p)).join(', ')}`)
  const before = state.items[name] ?? {}
  if (before.conflict?.text === text) return { state, news: false }
  return { state: { ...state, items: { ...state.items, [name]: { ...before, conflict: { text, since: before.conflict?.since ?? now } } } }, news: true }
}

/** The state without the conflict question of that item; the same state when it has none. */
export function clearConflict(state, name) {
  const entry = state.items[name]
  if (!entry?.conflict) return state
  const { conflict: _gone, ...rest } = entry
  return { ...state, items: { ...state.items, [name]: rest } }
}

/** waldo's `skip` (decision 2721): clears the need, and marks a conflict question as skipped (it stays away until its text changes or the conflict ended). */
export function skipItem(state, name, now) {
  const next = setNeed(state, name, null, now)
  const entry = next.items[name]
  if (!entry?.conflict) return next
  return { ...next, items: { ...next.items, [name]: { ...entry, conflict: { ...entry.conflict, skipped: true } } } }
}

const REPLY = { approve: (k) => `approve ${k}`, merge: (k) => `merge ${k}`, post: (k) => `post ${k}`, spec: () => 'grill it with dozer-spec' }

function ageText(since, now) {
  const days = Math.floor((Date.parse(now) - Date.parse(since)) / 86_400_000)
  return days >= 1 ? `${days} day${days === 1 ? '' : 's'}` : ''
}

/**
 * Rule 4: the markdown of `needs-you` and the item name of each number. Sorted by kind (approve, merge, question, post, spec), then the oldest `since`.
 * A line is `[k] <kind> <name>: <text>`, ` (<n> days)` from one day on (before a closing full stop of the text), ` (could not be read)` for an `unread` item,
 * and ` Reply: <reply>` for the kinds that have one. A `conflict` text stands behind the text of the need, which then ends in a full stop; it has no age of its own (slice 250, decision 2720).
 */
export function needsList(rows, now) {
  const sorted = [...rows].sort((a, b) => NEED_KINDS.indexOf(a.need.kind) - NEED_KINDS.indexOf(b.need.kind) || Date.parse(a.need.since) - Date.parse(b.need.since))
  const lines = sorted.map((row, i) => {
    const k = i + 1
    const age = ageText(row.need.since, now)
    const stop = row.need.text.endsWith('.')
    const body = stop ? row.need.text.slice(0, -1) : row.need.text
    const tail = row.conflict ? `. ${row.conflict}` : stop ? '.' : ''
    const text = `${body}${age ? ` (${age})` : ''}${tail}${row.unread ? ' (could not be read)' : ''}`
    const reply = REPLY[row.need.kind]
    return `[${k}] ${row.need.kind} ${row.name}: ${text}${reply ? ` Reply: ${reply(k)}` : ''}`
  })
  return { text: [`## Needs you (${sorted.length})`, ...lines].join('\n'), list: sorted.map((r) => r.name) }
}

/** `[...][...]` (a paged `gh api --paginate` that did not merge its pages) read as one array. */
export function parseJsonArrays(text) {
  return JSON.parse(String(text).trim().replace(/\]\s*\[/g, ','))
}

// --- Slice 202b: fixing by itself (decisions 2248-2271) ---

/** At most this many attempts per PR or issue, over all runs (P9), and this many fixes started per run (P10). */
export const FIX_ATTEMPTS = 3
export const FIX_RUN_CAP = 2

/** How many runs' fix counts the state keeps. */
const FIX_RUNS_KEPT = 20

/**
 * Rule 3: the `fix` of the next attempt, or null when the attempts are used. `fix` is the ledger's `{ attempts, startHead, pushedHead? }` (or undefined), `head` the PR's head now.
 * A head that is neither `startHead` nor `pushedHead` means the author pushed: the count (and a block) starts again at 1. A head the reviewer blocked (`blockedHead`) gets no attempt.
 * The next attempt always starts from `head`.
 */
export function nextAttempt(fix, head) {
  if (!fix) return { attempts: 1, startHead: head }
  const known = head === fix.startHead || (fix.pushedHead !== undefined && head === fix.pushedHead)
  if (!known) return { attempts: 1, startHead: head }
  if (fix.attempts >= FIX_ATTEMPTS) return null
  // The fix reviewer blocked this head (`fix block`): no further attempt on it. A new head from the author starts again above.
  if (fix.blockedHead === head) return null
  const next = { attempts: fix.attempts + 1, startHead: head }
  if (fix.pushedHead !== undefined) next.pushedHead = fix.pushedHead
  return next
}

function fixRunsCounted(state, doneAt) {
  const runs = state.fixRuns ?? {}
  return Object.hasOwn(runs, doneAt) && Number.isInteger(runs[doneAt]) ? runs[doneAt] : 0
}

/** A new state with one more fix started in the run `doneAt`; the 20 newest runs are kept. */
export function countFixRun(state, doneAt) {
  const before = fixRunsCounted(state, doneAt)
  const entries = Object.entries(state.fixRuns ?? {}).filter(([k]) => k !== doneAt)
  entries.push([doneAt, before + 1])
  return { ...state, fixRuns: Object.fromEntries(entries.slice(-FIX_RUNS_KEPT)) }
}

/** How many more fixes this run may start. */
export function fixRunsLeft(state, doneAt) {
  return Math.max(0, FIX_RUN_CAP - fixRunsCounted(state, doneAt))
}

const FIX_PATH_PREFIXES = ['src/', 'tests/', 'docs/user/']
const PATCH_FILES_MAX = 5
const PATCH_SRC_LINES_MAX = 150

function patchPathAllowed(path) {
  if (path.startsWith('/') || path.includes('\\') || path.split('/').some((part) => part === '' || part === '.' || part === '..')) return false
  if (path.startsWith('tests/watch-') || path === 'tests/argvSecrets.test.ts') return false
  return path === 'CHANGELOG.md' || FIX_PATH_PREFIXES.some((p) => path.startsWith(p))
}

/**
 * Rule 4: why a patch may not be pushed, or null. `entries` are `{ path, oldMode, newMode, added, deleted }` of the staged diff (`parseDiffEntries`); `added` and `deleted`
 * are null for a binary file. Only src/, tests/, docs/user/ and CHANGELOG.md, only plain files (100644, no mode change), at most 5 files and 150 added plus deleted
 * lines under src/ (tests, guide and changelog files and lines do not count), and at least one file under tests/.
 */
export function patchRefusal(entries) {
  if (entries.length === 0) return 'the patch is empty'
  for (const e of entries) {
    if (!patchPathAllowed(e.path)) return `${e.path} is not allowed (only src/, tests/, docs/user/ and CHANGELOG.md, and not tests/watch-* or tests/argvSecrets.test.ts)`
  }
  for (const e of entries) {
    for (const mode of [e.oldMode, e.newMode]) {
      if (mode !== '000000' && mode !== '100644') return `${e.path} has the mode ${mode}: only plain files (100644) with no mode change are allowed`
    }
  }
  const binary = entries.find((e) => e.path.startsWith('src/') && (e.added === null || e.deleted === null))
  if (binary) return `${binary.path} is a binary file under src/`
  // P6 (decision 2253): the 5 files and the 150 lines are those under src/; tests, guide and changelog do not count.
  const src = entries.filter((e) => e.path.startsWith('src/'))
  if (src.length > PATCH_FILES_MAX) return `the patch changes more than ${PATCH_FILES_MAX} files under src/ (${src.length})`
  const lines = src.reduce((n, e) => n + (e.added ?? 0) + (e.deleted ?? 0), 0)
  if (lines > PATCH_SRC_LINES_MAX) return `the patch changes more than ${PATCH_SRC_LINES_MAX} lines under src/ (${lines})`
  if (!entries.some((e) => e.path.startsWith('tests/'))) return 'no test file under tests/ changes: a fix comes with a test'
  return null
}

/** The staged diff as entries: `raw` is `git diff --raw -z --no-renames`, `numstat` is `git diff --numstat -z --no-renames`. A path without counts, and a binary file, get null counts. */
export function parseDiffEntries(raw, numstat) {
  const counts = new Map()
  for (const token of String(numstat).split('\0')) {
    if (token === '') continue
    const a = token.indexOf('\t')
    const b = token.indexOf('\t', a + 1)
    if (a === -1 || b === -1) continue
    const added = token.slice(0, a)
    const deleted = token.slice(a + 1, b)
    counts.set(token.slice(b + 1), { added: /^[0-9]+$/.test(added) ? Number(added) : null, deleted: /^[0-9]+$/.test(deleted) ? Number(deleted) : null })
  }
  const out = []
  const tokens = String(raw).split('\0')
  for (let i = 0; i + 1 < tokens.length; i += 2) {
    const meta = tokens[i]
    const path = tokens[i + 1]
    if (!meta.startsWith(':') || path === '') break
    const [oldMode, newMode] = meta.slice(1).split(' ')
    const c = counts.get(path) ?? { added: null, deleted: null }
    out.push({ path, oldMode, newMode, added: c.added, deleted: c.deleted })
  }
  return out
}

const FIX_NOTE_KEYS = ['title', 'problem', 'change', 'test']
const FIX_NOTE_MAX = 200

/** Rule 6: `fix.md` is exactly the four lines `title: `, `problem: `, `change: `, `test: `, each 1 to 200 characters without `@` or a control character. Throws with the reason. */
export function parseFixNote(text) {
  const lines = String(text).replace(/\n$/, '').split('\n')
  if (lines.length > FIX_NOTE_KEYS.length) throw new Error(`fix.md is exactly ${FIX_NOTE_KEYS.length} lines: ${FIX_NOTE_KEYS.map((k) => `${k}: `).join(', ')}`)
  const out = {}
  FIX_NOTE_KEYS.forEach((key, i) => {
    const line = lines[i] ?? ''
    if (!line.startsWith(`${key}: `)) throw new Error(`line ${i + 1} of fix.md must start with \`${key}: \``)
    const value = line.slice(key.length + 2)
    if (value.length < 1 || value.length > FIX_NOTE_MAX) throw new Error(`${key} is 1 to ${FIX_NOTE_MAX} characters`)
    if (value.includes('@')) throw new Error(`${key} must not hold an @`)
    if (NEED_TEXT_BAD.test(value)) throw new Error(`${key} holds a control character`)
    out[key] = value
  })
  return out
}

/**
 * Rule 13: why `approve check` (and so an approval card) may not go ahead, or null. `pr` is `gh pr view --json state,baseRefName,isCrossRepository,headRefOid`,
 * `entry` the ledger entry of the PR. Checked in this order, with these literal reasons.
 */
export function approveRefusal(pr, entry) {
  if (pr.state !== 'OPEN') return `the PR is not open (${pr.state})`
  if (pr.baseRefName !== 'main') return `the base is ${pr.baseRefName}, not main`
  if (pr.isCrossRepository) return 'the PR comes from another repository'
  if (entry.verdict !== 'LAND') return `the verdict is ${entry.verdict ?? 'none'}, not LAND`
  if (entry.judgedHead !== pr.headRefOid) return `pushed after the verdict: judged ${entry.judgedHead ?? 'no commit'}, head ${pr.headRefOid}`
  return null
}

/**
 * Rule 1 for a PR: `{ code, reason }` when the watch may not fix it (and so not check it out), or null. `code` is 9 (the author is not trusted) or 13.
 * `pr` is `{ state, author, isCrossRepository, headRefName, baseRefName }`, `entry` the ledger entry, `trusted` the author's write access (the bump bot counts),
 * `approved` whether waldo approved the head. Only a `FIX`, or a `BREAKS` of the bump bot's PR, is fixed; never a Claude bump (P5).
 */
export function fixPrRefusal(pr, entry, { trusted, approved }) {
  const no = (code, reason) => ({ code, reason })
  if (pr.state !== 'OPEN') return no(13, `the PR is not open (${pr.state})`)
  if (pr.isCrossRepository) return no(13, 'the PR comes from another repository: the code of a fork is never fetched or run')
  if (!trusted) return no(9, `${pr.author || 'the author'} is not trusted (no write access)`)
  if (String(pr.headRefName).startsWith('agents/claude-')) return no(13, `a Claude bump (${pr.headRefName}) is never fixed by the watch`)
  if (pr.baseRefName !== 'main') return no(13, `the base is ${pr.baseRefName}, not main`)
  if (approved) return no(13, 'waldo approved the PR on its head: an approved PR is never fixed')
  const verdict = entry.verdict
  const fixable = verdict === 'FIX' || (typeof verdict === 'string' && verdict.startsWith('BREAKS') && pr.author === BUMP_BOT)
  if (!fixable) return no(13, `the verdict is ${verdict ?? 'none'}, not FIX (or BREAKS of a bump)`)
  return null
}

/**
 * Rule 1 for an issue: an open issue of a trusted author whose ledger verdict is `CONFIRMED`. `CAUSE PROVEN` and `small fix: yes` (the verifier's line in verification.md)
 * are not checked here: the helper cannot read them from the ledger, so they stay with the skill (fix-flow.md, "When").
 */
export function fixIssueRefusal(issue, entry, trusted) {
  const no = (code, reason) => ({ code, reason })
  if (issue.state !== 'OPEN') return no(13, `the issue is not open (${issue.state})`)
  if (!trusted) return no(9, `${issue.author || 'the author'} is not trusted (no write access)`)
  // Decision 2739: one fixer per issue. Neo sets this label once its own PR is open.
  if (issue.labels.includes('waits: pr')) return no(13, 'an open pull request covers it (label waits: pr)')
  if (entry.verdict !== 'CONFIRMED') return no(13, `the verdict is ${entry.verdict ?? 'none'}, not CONFIRMED`)
  return null
}

/** Items with the reason `fix again` or `checks finished` first, then oldest first (rule 9). */
export function orderItems(items) {
  const first = (i) => (i.reason === 'fix again' || i.reason === 'checks finished' ? 0 : 1)
  return [...items].sort((a, b) => first(a) - first(b) || Date.parse(a.updatedAt) - Date.parse(b.updatedAt))
}

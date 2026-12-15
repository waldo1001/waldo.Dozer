// GitHub watch helpers (tools/github-watch). Pure functions: no process, no network, no file system.
// The CLI in scripts/github-watch.mjs wires them to git, gh, sandbox-exec and the state file.

/** Marker at the end of every comment or review the watch posts, so a reader (and a later run) can tell them apart. */
export const MARKER = '<!-- claunes-watch -->'

/** The GitHub Actions bot that opens the agents-bump PRs. */
export const BUMP_BOT = 'app/github-actions'

/** First scan without a watermark looks back this far. */
export const FIRST_LOOKBACK_DAYS = 14

/** Rows asked per list; a full list means there may be more, and the watermark then stops at the last row seen. */
export const SCAN_LIMIT = 200

/** `done --at` refuses a time further than this in the future: a watermark ahead of now silences the watch. */
export const DONE_FUTURE_SLACK_MS = 60_000

/** Ledger verdicts after which an issue is no longer offered as a follow-up. */
export const FOLLOW_UP_END = ['closed', 'fix-drafted', 'fix-did-not-hold']

const NAME_RE = /^(pr|issue|stub|base)-([1-9][0-9]{0,6})$/

/** `pr-12`, `issue-20`, `stub-20`, `base-12` (main, to compare PR 12 against). Throws on anything else. */
export function itemName(kind, number) {
  const name = `${kind}-${number}`
  parseItemName(name)
  return name
}

/** Validates a worktree item name; returns { kind, number }. The only way a path under .claunes-watch/wt is formed. */
export function parseItemName(name) {
  const m = NAME_RE.exec(String(name))
  if (!m) throw new Error(`not an item name: ${JSON.stringify(name)} (expected pr-<n>, issue-<n>, stub-<n> or base-<n>)`)
  return { kind: m[1], number: Number(m[2]) }
}

/** A root that lies inside a watch worktree is a PR's copy of this script: refuse it. */
export function isWorktreeCopy(root) {
  return /[\\/]\.claunes-watch[\\/]wt[\\/]/.test(String(root).replace(/\\/g, '/') + '/')
}

export function emptyState() {
  return { version: 1, watermark: null, items: {} }
}

/** Parses the state file text; unreadable or foreign content gives an empty state rather than a crash. */
export function parseState(text) {
  try {
    const s = JSON.parse(text)
    if (!s || typeof s !== 'object' || s.version !== 1 || typeof s.items !== 'object' || s.items === null) return emptyState()
    return { version: 1, watermark: typeof s.watermark === 'string' ? s.watermark : null, items: s.items }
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
 * may hide newer rows, so the watermark then stops at the last row of that list instead of the scan's start.
 */
export function scanDoneAt(startedAt, lists, limit = SCAN_LIMIT) {
  let doneAt = startedAt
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

const LEDGER_KEYS = ['verdict', 'seenUpdatedAt', 'fixPr', 'slice', 'note']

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

/**
 * Decides which open issues and PRs a run handles.
 * input: { issues, prs, state, self, trusted } where issues/prs are `gh ... list --json` rows
 * (number, title, url, author, updatedAt; PRs also isDraft).
 * Returns { items, skipped }: items carry kind, name, reason (new|updated), lastVerdict and mayRunCode.
 * Our own posts are not guessed from comment text (anyone can write the marker): posting records the item's
 * `seenUpdatedAt` in the ledger, and only activity after that brings the item back.
 */
export function selectItems({ issues, prs, state, self, trusted }) {
  const items = []
  const skipped = []
  const since = state.watermark ? Date.parse(state.watermark) : -Infinity
  const trustedSet = new Set([...(trusted ?? []), BUMP_BOT])
  const consider = (kind, row) => {
    const name = itemName(kind, row.number)
    const entry = state.items[name]
    const updated = Date.parse(row.updatedAt)
    const author = login(row.author)
    const skip = (why) => skipped.push({ name, why })
    if (!(updated > since)) return skip('not updated since the watermark')
    if (kind === 'pr' && author === self) return skip('own PR (bypasses the ruleset; claunes-reviewer already ran)')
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
      reason: entry ? 'updated' : 'new',
      lastVerdict: entry?.verdict ?? null,
      bump: kind === 'pr' && author === BUMP_BOT,
      mayRunCode: kind === 'issue' || trustedSet.has(author)
    })
  }
  for (const r of issues ?? []) consider('issue', r)
  for (const r of prs ?? []) consider('pr', r)
  items.sort((a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt))
  return { items, skipped }
}

/**
 * Issues waiting for their fix to land (close the loop): a known fix PR, or a slice whose `Slice NN:` PR is still to
 * come. An issue leaves the list once its follow-up was drafted, failed or closed (FOLLOW_UP_END), so it is done once.
 */
export function followUps(state) {
  return Object.entries(state.items)
    .filter(([name, e]) => name.startsWith('issue-') && (e.fixPr || e.slice) && !FOLLOW_UP_END.includes(e.verdict))
    .map(([name, e]) => ({ name, fixPr: e.fixPr ?? null, slice: e.slice ?? null, verdict: e.verdict ?? null }))
}

/** A path counts as a test when it lives under tests/. */
export function isTestPath(path) {
  return String(path).replace(/\\/g, '/').startsWith('tests/')
}

/**
 * From `git diff --name-status -z <base> HEAD` output (NUL separated, so no path is quoted), the steps that put the
 * base's non-test code back while keeping the branch's tests: { restore: paths to check out from base, remove: paths
 * the branch added }.
 */
export function baseSourcePlan(nameStatusZ) {
  const restore = []
  const remove = []
  const parts = String(nameStatusZ).split('\0')
  for (let i = 0; i < parts.length; ) {
    const status = parts[i++]
    if (!status) continue
    const code = status[0]
    if (code === 'R' || code === 'C') {
      const from = parts[i++]
      const to = parts[i++]
      if (!isTestPath(to)) remove.push(to)
      if (code === 'R' && !isTestPath(from)) restore.push(from)
    } else {
      const path = parts[i++]
      if (isTestPath(path)) continue
      if (code === 'A') remove.push(path)
      else restore.push(path)
    }
  }
  return { restore, remove }
}

/**
 * The whole environment of a contained run: nothing of the caller's environment is passed on, so no token, no
 * config dir and no session variable reaches PR code. HOME, TMPDIR, CLAUNES_HOME and the gh config are scratch folders.
 */
export function containedEnv({ pathDirs, scratch, cache, lang }) {
  return {
    PATH: [...new Set(pathDirs)].join(':'),
    HOME: `${scratch}/home`,
    TMPDIR: `${scratch}/t`,
    CLAUNES_HOME: `${scratch}/claunes`,
    GH_CONFIG_DIR: `${scratch}/gh`,
    GIT_CONFIG_NOSYSTEM: '1',
    LANG: lang || 'en_US.UTF-8',
    npm_config_cache: `${cache}/npm`,
    npm_config_devdir: `${cache}/gyp`,
    npm_config_update_notifier: 'false',
    electron_config_cache: `${cache}/electron`,
    ELECTRON_CACHE: `${cache}/electron`
  }
}

/** The only system services a contained run may look up (user lookup, logging, file watching, DNS and certificates for the install). */
export const MACH_ALLOWED = [
  'com.apple.system.opendirectoryd.libinfo',
  'com.apple.system.notification_center',
  'com.apple.system.logger',
  'com.apple.logd',
  'com.apple.diagnosticd',
  'com.apple.dnssd.service',
  'com.apple.SystemConfiguration.DNSConfiguration',
  'com.apple.SystemConfiguration.configd',
  'com.apple.FSEvents',
  'com.apple.trustd',
  'com.apple.trustd.agent'
]

function sb(path) {
  const p = String(path)
  if (!p.startsWith('/') || /["\\\n]/.test(p)) throw new Error(`path cannot go into a sandbox profile: ${JSON.stringify(p)}`)
  return `"${p}"`
}

/**
 * The macOS sandbox-exec profile of a contained run (decision 2023). Later rules win.
 * - writes: only the worktree, its scratch folder and the shared download cache; never the worktree's `.git`
 *   (a planted `.git` folder would make the helper's own git commands run its config);
 * - reads: nothing under the real home except the worktree, the repo's git folder and the Node install;
 * - no keychain;
 * - network: everything for an install (`network: true`), else only this Mac (127.0.0.1 and unix sockets).
 */
export function sandboxProfile({ worktree, scratch, cache, gitCommon, home, readDirs = [], network }) {
  const lines = [
    '(version 1)',
    '(allow default)',
    '(deny file-write*)',
    `(allow file-write* (subpath ${sb(worktree)}) (subpath ${sb(scratch)}) (subpath ${sb(cache)})`,
    '  (literal "/dev/null") (literal "/dev/zero") (literal "/dev/tty") (literal "/dev/ptmx") (literal "/dev/dtracehelper")',
    '  (regex #"^/dev/ttys[0-9]+$") (regex #"^/dev/fd/[0-9]+$")',
    // The repo's tests make short-path scratch folders straight under /tmp (unix sockets), all named claunes-* or cl-*.
    // zsh keeps here-documents in /tmp/zsh*.
    '  (regex #"^/private/tmp/(claunes|cl)-") (regex #"^/private/tmp/zsh[A-Za-z0-9]+$"))',
    `(deny file-write* (literal ${sb(`${worktree}/.git`)}) (subpath ${sb(`${worktree}/.git`)}))`,
    `(deny file-read* (subpath ${sb(home)}) (regex #"^/private/tmp/claude-"))`,
    `(allow file-read-metadata (subpath ${sb(home)}))`,
    `(allow file-read* ${[worktree, scratch, cache, gitCommon, ...readDirs].map((d) => `(subpath ${sb(d)})`).join(' ')})`,
    // No system service except the few a test run needs: this closes the keychain, LaunchServices (`open`), Apple
    // events, the pasteboard and preferences, through which sandboxed code could make an unsandboxed process act for it.
    '(deny mach-lookup)',
    `(allow mach-lookup ${MACH_ALLOWED.map((n) => `(global-name "${n}")`).join(' ')})`,
    '(deny appleevent-send)',
    '(deny job-creation)'
  ]
  if (!network) {
    lines.push(
      '(deny network*)',
      '(allow network-bind (local ip "localhost:*") (local unix-socket))',
      '(allow network-inbound (local ip "localhost:*") (local unix-socket))',
      '(allow network-outbound (remote ip "localhost:*") (remote unix-socket))'
    )
  }
  return lines.join('\n') + '\n'
}

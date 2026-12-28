#!/usr/bin/env node
// GitHub watch CLI (tools/github-watch; skill .claude/skills/github-watch). The one command the watch's sessions run
// without a card for state, checkouts and the few writes it may make itself (decisions 2248-2271, slice 202): `stub open`, `ci release`,
// `ci rerun`, `merge auto`, and `fix push` (one commit on the PR's own branch, or a branch and a PR for a proven bug).
// The code of a pull request is fetched and run only of a trusted author's PR in this repo, only in the sandbox, only through `wt` and `fix`. A fork's code is never fetched or run.
// A checkout is a clone of its own with one commit (main for an issue, the PR's head for a PR), its git folder kept outside the checkout. Its code
// (main or the PR, plus the test and the throwaway patch a session wrote) runs only inside a macOS sandbox, and so does every
// step of the helper that changes or removes files there afterwards.
//   node scripts/github-watch.mjs scan                 open issues and PRs updated since the watermark, plus the ones to look at again (reset, STUCK, waiting for checks), as JSON
//   node scripts/github-watch.mjs trust-check         diagnosis (decision 2084, not a step of a run): is this folder trusted by the account ($CLAUDE_CONFIG_DIR)? exit 0 `trusted`, else exit 1
//   node scripts/github-watch.mjs done --at <iso>      move the watermark (the scan's doneAt) after a finished run
//   node scripts/github-watch.mjs ledger get <name>
//   node scripts/github-watch.mjs ledger set <name> [--verdict <v>] [--fix-pr <n>] [--slice <NN>] [--loop <drafted|did-not-hold|closed>] [--seen <iso>] [--note <text>]
//   node scripts/github-watch.mjs ledger forget-seen <name>   remove seenUpdatedAt, so the next scan offers the item again
//   node scripts/github-watch.mjs ledger stuck <pr-<n>|issue-<n>> --seen <iso>   verdict STUCK: the next scan returns the item once; stuck again, it waits for GitHub activity or forget-seen
//   node scripts/github-watch.mjs main-failures --workflow <file.yml> [--limit <n>]   the failing tests of main's last finished push runs (default 20, max 50), as JSON; read-only
//   node scripts/github-watch.mjs stub open <issue-<n>|pr-<n>|flake-<key>> --run <doneAt> --source <https://github.com/...>   opens the item's stub.md as a slice stub PR
//   node scripts/github-watch.mjs ledger needs <name> --kind <approve|merge|question|post|spec> --text <1 to 200 characters> | --clear   what the item needs from waldo (slice 202a)
//   node scripts/github-watch.mjs ledger conflict pr-<n> --text <1 to 200 characters>   the conflict question of a PR, kept apart from its other need; prints {"news":true|false} (slice 250)
//   node scripts/github-watch.mjs ledger skip <name>   waldo's `skip`: clears the need; the conflict question stays away until its text changes or the conflict ended
//   node scripts/github-watch.mjs needs-you [--item <k>]   the markdown list of everything that waits for waldo; --item prints the item name of a number of the last list
//   node scripts/github-watch.mjs ci release pr-<n>   the bump bot's PR (agents/*, only the four pin files): approve its CI runs that wait (`action_required`), as JSON
//   node scripts/github-watch.mjs ci rerun pr-<n> --workflow <ci.yml|ci-x64.yml>   rerun the failed jobs of a failed run once per workflow and head, when no failing test file is in the diff
//   node scripts/github-watch.mjs merge auto   turn on auto-merge (rebase, bound to the head) of every open PR of a trusted author that waldo approved on its head
//   node scripts/github-watch.mjs merge check pr-<n>   prints the head and the merge method (rebase, or squash for a PR GitHub cannot rebase) when the PR was judged LAND or READY on it and ci-mac succeeded; else exit 13
//   node scripts/github-watch.mjs conflicts --run <doneAt>   merges main into every open conflicting PR of a trusted author but a Claude bump, only in DECISIONS.md, the two slice tables and package-lock.json, with main's .gitattributes and a push that carries a lease on the head it read (never overwriting a branch); carries a verdict and waldo's approval over the merge when the PR's files stay its own (slice 208b); prints {"merged","refused","waiting","skipped","cleared"}
//   node scripts/github-watch.mjs approve check pr-<n>   prints the head when the PR was judged LAND on it (the commit an approval card is bound to); else exit 13 (slice 202b)
//   node scripts/github-watch.mjs item archive-verdict <name> --run <doneAt>   renames an old items/<name>/verdict.md to verdict-<doneAt>.md (never overwrites, deletes nothing); prints the new name or none
//   node scripts/github-watch.mjs fix start <pr-<n>|issue-<n>> --run <doneAt>   counts an attempt (at most 3 per item, 2 starts per run), makes the checkout, prints {"attempt","of","dir"}
//   node scripts/github-watch.mjs fix diff <pr-<n>|issue-<n>>   the patch of the checkout on stdout and its sha256 on stderr; exit 12 when it is not allowed
//   node scripts/github-watch.mjs fix push <pr-<n>|issue-<n>> --sha256 <hex>   one commit from items/<name>/fix.md and that patch: onto the PR's branch, or a branch fix/watch-issue-<n> and a PR
//   node scripts/github-watch.mjs fix reset <pr-<n>|issue-<n>>   attempts back to 0 (and a block cleared)
//   node scripts/github-watch.mjs fix block <pr-<n>|issue-<n>>   the fix reviewer blocked the head of the last attempt: fix start refuses it (exit 11) until a new head or fix reset
//   node scripts/github-watch.mjs wt add <name> [--no-install]   issue-<n> (main, to reproduce an issue), pr-<n> (the head of a trusted author's PR that may be fixed), stub-<n> (a worktree for a spec file)
//   node scripts/github-watch.mjs wt test <name> [-- <vitest args>]   contained, 127.0.0.1 only
//   node scripts/github-watch.mjs wt typecheck <name>                 contained
//   node scripts/github-watch.mjs wt reset <name>      tracked files back to the commit as fetched; new files stay
//   node scripts/github-watch.mjs wt rm <name>
//   node scripts/github-watch.mjs wt list
// Exit codes: 2 wrong place to run from, 4 no sandbox on this platform,
// 5 a folder of the watch is not what the helper made (a link, moved, or still being written), 6 the stub cap of the run is
// reached, 7 the stub branch (or fix/watch-issue-<n>) exists on origin, 9 the author is not trusted (no write access), 10 the fix cap of the run (2), 11 the attempts of the item are used (3),
// 12 the patch or the tree is not allowed, 13 a condition of the command does not hold (the message says which). 8 a folder .claunes-watch (the name before the rename to Dozer) still holds checkouts
// under wt/, so it is not renamed to .dozer-watch; `wt list` and `wt rm` still work on it (slice 190e, rule 8, decision 2199).
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir, userInfo } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { comparePartIds, effectiveRow, globsOverlap, loadRepo } from './lib/sliceQueue.mjs'
import {
  BRANCH_RE,
  CONFLICT_RULE_FILES,
  FOLLOW_UP_END,
  HELPER_PATH,
  HELPER_STUB,
  MARKER,
  BUMP_BOT,
  FIX_ATTEMPTS,
  FIX_RUN_CAP,
  RERUNS_KEPT,
  SCAN_LIMIT,
  applyLedger,
  approveRefusal,
  approvedOnHead,
  autoMergeReady,
  carryOver,
  ciMacSucceeded,
  clearConflict,
  conflictCandidates,
  containedEnv,
  countFixRun,
  countMergeRun,
  countStub,
  doneAtAllowed,
  emptyState,
  finishedRuns,
  fixIssueRefusal,
  fixPrRefusal,
  fixRunsLeft,
  flakeKey,
  followUps,
  forgetSeen,
  isFolderTrusted,
  isTrusted,
  isWorktreeCopy,
  lockNpmRefusal,
  markStuck,
  mergeMethod,
  mergeRunsLeft,
  needsList,
  nextAttempt,
  orderItems,
  parseDiffEntries,
  parseFailedTests,
  parseFixNote,
  parseJsonArrays,
  parseItemName,
  parseState,
  parseStub,
  patchRefusal,
  recheckNames,
  releaseRefusal,
  rerunRefusal,
  resolveTableConflict,
  sandboxProfile,
  scanDoneAt,
  scanSince,
  selectItems,
  selectRechecks,
  setConflict,
  setNeed,
  skipItem,
  stubSlug,
  stubsLeft
} from './lib/githubWatch.mjs'

const ROOT = resolve(process.env.DOZER_WATCH_ROOT || join(dirname(fileURLToPath(import.meta.url)), '..'))
const GH = process.env.DOZER_WATCH_GH || 'gh'
let WATCH_DIR = join(ROOT, '.dozer-watch')
let STATE_FILE = join(WATCH_DIR, 'state.json')
let LOCK_DIR = join(WATCH_DIR, 'state.lock')
let WT_DIR = join(WATCH_DIR, 'wt')
let GIT_DIRS = join(WATCH_DIR, 'git')
let CACHE_DIR = join(WATCH_DIR, 'cache')
// Short on purpose: unix socket paths under TMPDIR must stay below 104 characters.
const SCRATCH_BASE = process.env.DOZER_WATCH_SCRATCH || `/private/tmp/ghwatch-${userInfo().uid}`
// Git commands on a checkout never take hooks or a file-system monitor from anywhere.
const SAFE_GIT = ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', '-c', 'core.attributesFile=/dev/null']
// And no configuration but the clone's own, which only the helper writes: a .gitconfig in the scratch home could name a filter.
const OWN_CONFIG_ONLY = { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }
const MAIN = 'refs/remotes/origin/main' // the full name: a tag `origin/main` would win over the short one (decision 2694)
function fail(message, code = 1) {
  process.stderr.write(`github-watch: ${message}\n`)
  process.exit(code)
}

if (isWorktreeCopy(ROOT)) fail(`refusing to run from a watch worktree (${ROOT}); run the repo's own copy`, 2)
if (!existsSync(join(ROOT, '.git'))) fail(`not a git checkout: ${ROOT}`, 2)

// Slice 190e (rule 8): the folder of the watch was `.claunes-watch`. It moves to `.dozer-watch` unless a checkout under wt/ would be carried along
// (a clone's git folder and scratch folders name the old path), and never when `.dozer-watch` exists already. Decision 2199 (P24): with a checkout in
// it the refusal exits 8, and `wt list` and `wt rm` skip it and work on the old folder, so the old checkouts can still be removed.
{
  const OLD_WATCH_DIR = join(ROOT, '.claunes-watch') // old name
  if (existsSync(OLD_WATCH_DIR) && !existsSync(WATCH_DIR)) {
    let checkouts = []
    try {
      checkouts = readdirSync(join(OLD_WATCH_DIR, 'wt'))
    } catch {
      checkouts = []
    }
    if (checkouts.length === 0) renameSync(OLD_WATCH_DIR, WATCH_DIR)
    else if (process.argv[2] === 'wt' && (process.argv[3] === 'list' || process.argv[3] === 'rm')) {
      WATCH_DIR = OLD_WATCH_DIR
      STATE_FILE = join(WATCH_DIR, 'state.json')
      LOCK_DIR = join(WATCH_DIR, 'state.lock')
      WT_DIR = join(WATCH_DIR, 'wt')
      GIT_DIRS = join(WATCH_DIR, 'git')
      CACHE_DIR = join(WATCH_DIR, 'cache')
    } else fail('the watch folder .claunes-watch still holds checkouts (wt/); remove the watch checkouts first (wt rm <item>), then run the watch again', 8) // old name
  }
}

/** Like `run`, but throws instead of exiting, for steps that must clean up after a failure. */
function runOrThrow(file, args, opts = {}) {
  try {
    return execFileSync(file, args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts })
  } catch (e) {
    const detail = String(e.stderr || e.message || '').trim().split('\n').slice(-3).join(' | ')
    throw new Error(`${file} ${args.slice(0, 3).join(' ')} failed: ${detail}`)
  }
}

function run(file, args, opts = {}) {
  try {
    return runOrThrow(file, args, opts)
  } catch (e) {
    return fail(e.message)
  }
}

// A fake gh for the tests is a Node script (it must also start on Windows).
function gh(args, opts) {
  return GH.endsWith('.mjs') ? run(process.execPath, [GH, ...args], opts) : run(GH, args, opts)
}

function ghOrThrow(args, opts) {
  return GH.endsWith('.mjs') ? runOrThrow(process.execPath, [GH, ...args], opts) : runOrThrow(GH, args, opts)
}

/** Git on the repo itself. */
function git(args) {
  return run('git', args)
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

function lstatOrNull(path) {
  try {
    return lstatSync(path)
  } catch {
    return null
  }
}

/** Makes `<parent>/<name>` when missing and returns its real path; refuses a link or anything that resolves elsewhere. */
function ownDir(parent, name, mode) {
  const path = join(parent, name)
  if (!lstatOrNull(path)) mkdirSync(path, mode ? { mode } : undefined)
  return checkedDir(parent, name)
}

/** The real path of `<parent>/<name>`, which must be a folder (not a link) directly inside the real parent. Exit 5 otherwise. */
function checkedDir(parent, name) {
  const path = join(parent, name)
  const st = lstatOrNull(path)
  if (!st || !st.isDirectory() || st.isSymbolicLink()) fail(`${path} is not a folder the watch made (a link, a file, or gone); remove it by hand after a look`, 5)
  const real = realpathSync(path)
  if (real !== join(realpathSync(parent), name)) fail(`${path} resolves to ${real}; refusing to use it`, 5)
  return real
}

function watchDir(...names) {
  mkdirSync(WATCH_DIR, { recursive: true })
  let dir = realpathSync(WATCH_DIR)
  for (const n of names) dir = ownDir(dir, n)
  return dir
}

function readState() {
  return existsSync(STATE_FILE) ? parseState(readFileSync(STATE_FILE, 'utf8')) : emptyState()
}

// Read, change and write under a lock folder, so two sessions of one run never lose each other's ledger line.
function updateState(change) {
  mkdirSync(WATCH_DIR, { recursive: true })
  let locked = false
  for (let i = 0; i < 100 && !locked; i++) {
    try {
      mkdirSync(LOCK_DIR)
      locked = true
    } catch {
      sleep(50)
    }
  }
  if (!locked) fail(`the state is locked (${LOCK_DIR}); remove that folder when no watch command is running`)
  try {
    const next = change(readState())
    const tmp = `${STATE_FILE}.${process.pid}.tmp`
    writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n')
    renameSync(tmp, STATE_FILE)
    return next
  } finally {
    rmdirSync(LOCK_DIR)
  }
}

function option(args, name) {
  const i = args.indexOf(name)
  if (i === -1) return undefined
  if (i + 1 >= args.length) fail(`${name} needs a value`)
  return args[i + 1]
}

function isoArg(value, name) {
  if (value === undefined) return undefined
  if (Number.isNaN(Date.parse(value))) fail(`${name} is not a date: ${value}`)
  return new Date(value).toISOString()
}

const VIEW_FIELDS = {
  pr: 'number,title,url,author,updatedAt,isDraft,state,statusCheckRollup',
  issue: 'number,title,url,author,updatedAt,state,labels'
}

/** Slice 189: adds the items the watermark would lose (a reset or STUCK ledger entry, a bump PR that waited for a check). One unreadable item never ends the scan. */
function withRechecks({ items, skipped }, state, self) {
  const names = recheckNames(state, items)
  const rows = []
  const lost = []
  for (const name of names) {
    const { kind, number } = parseItemName(name)
    try {
      rows.push({ ...JSON.parse(ghOrThrow([kind, 'view', String(number), '--json', VIEW_FIELDS[kind]])), kind })
    } catch (e) {
      lost.push({ name, why: `could not be read: ${e.message}` })
    }
  }
  const rechecked = selectRechecks({ rows, state, self })
  const back = new Set(rechecked.items.map((i) => i.name))
  const known = new Set([...rechecked.skipped, ...lost].map((s) => s.name))
  return {
    items: orderItems([...items, ...rechecked.items]),
    skipped: [...skipped.filter((s) => !known.has(s.name) && !back.has(s.name)), ...rechecked.skipped, ...lost]
  }
}

function scan() {
  const startedAt = new Date().toISOString()
  const state = readState()
  const since = scanSince(state, new Date(startedAt))
  const base = ['--state', 'open', '--search', `updated:>${since} sort:updated-asc`, '--limit', String(SCAN_LIMIT)]
  const issues = JSON.parse(gh(['issue', 'list', ...base, '--json', 'number,title,url,author,updatedAt,labels']))
  const prs = JSON.parse(gh(['pr', 'list', ...base, '--json', 'number,title,url,author,updatedAt,isDraft']))
  const self = gh(['api', 'user', '--jq', '.login']).trim()
  const selected = selectItems({ issues, prs, state: { ...state, watermark: since }, self })
  const { items, skipped } = withRechecks(selected, state, self)
  const { doneAt, truncated } = scanDoneAt(startedAt, [issues, prs])
  process.stdout.write(JSON.stringify({ startedAt, since, doneAt, truncated, items, skipped, followUps: followUps(state) }, null, 2) + '\n')
}

/**
 * Decisions 2083 and 2084, a diagnosis (not a step of a run: in an untrusted folder its own allow rule is ignored): reads (never writes) `$CLAUDE_CONFIG_DIR/.claude.json` and looks only at
 * `projects[<repo root>].hasTrustDialogAccepted`, also under the real path. Prints `trusted` (exit 0) or the not-trusted text (exit 1).
 * Nothing else of the file is printed: it is parsed in memory and only that one flag leaves the function.
 */
function trustCheck() {
  const config = process.env.CLAUDE_CONFIG_DIR
  if (!config) {
    process.stdout.write('not trusted: CLAUDE_CONFIG_DIR is not set\n')
    process.exit(1)
  }
  let text = ''
  try {
    text = readFileSync(join(config, '.claude.json'), 'utf8')
  } catch {
    text = ''
  }
  let real = ROOT
  try {
    real = realpathSync(ROOT)
  } catch {
    // the root exists (checked at start); keep the given path
  }
  if (isFolderTrusted(text, [ROOT, real])) {
    process.stdout.write('trusted\n')
    return
  }
  process.stdout.write(`not trusted: ${ROOT} for ${config}\n`)
  process.exit(1)
}

function itemArg(name) {
  try {
    return parseItemName(name)
  } catch (e) {
    return fail(e.message)
  }
}

/** The checked folders of an existing issue or PR checkout (one `wt add` made): the checkout and its git folder. */
function checkout(name) {
  const { kind } = itemArg(name)
  if (kind === 'stub') fail(`${name} is a stub worktree for a spec file; no code runs there`)
  if (!lstatOrNull(join(WT_DIR, name))) fail(`no checkout ${name}; run: wt add ${name}`)
  return { dir: checkedDir(watchDir('wt'), name), gitDir: checkedDir(watchDir('git'), name) }
}

/** Git on a checkout that no code has run in yet: the git folder is named here, never taken from the checkout's `.git`. */
function gitW(co, args, opts = {}) {
  return run('git', [...SAFE_GIT, `--git-dir=${co.gitDir}`, `--work-tree=${co.dir}`, ...args], { cwd: co.dir, env: { ...process.env, ...OWN_CONFIG_ONLY }, ...opts })
}

/** Puts the stub at the helper's own path in a checkout. Code of the checkout can neither write that file nor move its folder. */
function stubHelper(co) {
  const scripts = join(co.dir, 'scripts')
  const st = lstatOrNull(scripts)
  if (!st) return
  if (!st.isDirectory() || st.isSymbolicLink() || realpathSync(scripts) !== scripts) fail(`${scripts} is not a plain folder; refusing to go on`, 5)
  const file = join(co.dir, HELPER_PATH)
  const fst = lstatOrNull(file)
  if (fst && !fst.isFile()) fail(`${file} is not a plain file; refusing to go on`, 5)
  writeFileSync(file, HELPER_STUB)
}

function which(name) {
  for (const d of String(process.env.PATH || '').split(delimiter)) {
    if (d && existsSync(join(d, name))) return join(d, name)
  }
  return fail(`${name} is not on PATH`)
}

function scratchBase() {
  if (!lstatOrNull(SCRATCH_BASE)) mkdirSync(SCRATCH_BASE, { recursive: true, mode: 0o700 })
  const st = lstatSync(SCRATCH_BASE)
  if (!st.isDirectory() || st.isSymbolicLink() || st.uid !== userInfo().uid) fail(`${SCRATCH_BASE} is not a folder of this user; refusing to use it`, 5)
  return realpathSync(SCRATCH_BASE)
}

/**
 * Ends what a contained run left behind outside its process group: orphaned processes (parent 1) whose working folder
 * lies in the checkout or its scratch. Best effort: a process that also left those folders, or that is not an orphan
 * yet when we look, is not found; it stays inside its sandbox (decision 2023).
 */
function sweep(folders) {
  const r = spawnSync('/usr/sbin/lsof', ['-a', '-d', 'cwd', '-FpRn'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  let pid = 0
  let orphan = false
  for (const line of String(r.stdout || '').split('\n')) {
    if (line[0] === 'p') pid = Number(line.slice(1))
    else if (line[0] === 'R') orphan = line.slice(1) === '1'
    else if (line[0] === 'n' && orphan && pid > 1 && pid !== process.pid) {
      const cwd = line.slice(1)
      if (folders.some((f) => cwd === f || cwd.startsWith(f + '/'))) {
        try {
          process.kill(pid, 'SIGKILL')
        } catch {
          // already gone
        }
      }
    }
  }
}

/**
 * Runs a command inside the sandbox of a checkout and returns its exit code. `network` only for an install; `gitWrite`
 * only for the helper's own restore step. Whatever the command left running in its process group is ended afterwards.
 * Everything that changes or removes files of a checkout after its code ran goes through here too: a process that got
 * away could swap a folder for a link while we work, and inside the sandbox such a lost race cannot land outside.
 */
function contained(co, name, cmd, args, { network = false, gitWrite = false, cwd = co.dir, quiet = false, toStderr = false, extraEnv = {} } = {}) {
  if (process.platform !== 'darwin') fail('checkout code runs only on macOS (sandbox-exec); nothing was run', 4)
  const scratch = ownDir(scratchBase(), name, 0o700)
  for (const d of ['home', 't', 'dozer', 'gh', 'npm-logs']) ownDir(scratch, d, 0o700)
  // A PR's install gets a cache of its own: its code could plant something there that main's checkout would then use (slice 202b).
  const cache = watchDir(name.startsWith('pr-') || name.startsWith('conflict-pr-') ? 'cache-pr' : 'cache')
  for (const d of ['npm', 'gyp', 'electron']) ownDir(cache, d)
  const gitconfig = join(scratch, 'home', '.gitconfig')
  const gst = lstatOrNull(gitconfig)
  if (gst && !gst.isFile()) fail(`${gitconfig} is not a plain file; refusing to go on`, 5)
  // 'wx' never writes through a link.
  if (!gst) writeFileSync(gitconfig, '[user]\n\tname = dozer-watch\n\temail = dozer-watch@localhost\n[init]\n\tdefaultBranch = main\n', { flag: 'wx' })
  const node = realpathSync(which('node'))
  const npm = which('npm')
  const profile = sandboxProfile({
    worktree: co.dir,
    gitDir: co.gitDir,
    scratch,
    cache,
    home: realpathSync(homedir()),
    readDirs: [dirname(dirname(node)), dirname(dirname(realpathSync(npm)))],
    network,
    gitWrite
  })
  const env = containedEnv({
    pathDirs: [dirname(which('node')), dirname(npm), dirname(which('git')), '/usr/bin', '/bin', '/usr/sbin', '/sbin'],
    scratch,
    cache,
    lang: process.env.LANG
  })
  // perl makes the command the leader of a process group of its own, so the group can be ended when it returns.
  const r = spawnSync('/usr/bin/sandbox-exec', ['-p', profile, '/usr/bin/perl', '-e', 'setpgrp(0, 0); exec { $ARGV[0] } @ARGV or exit 127', cmd, ...args], {
    cwd,
    // `toStderr`: a command whose caller reads the helper's stdout as JSON (fix start) gets the install's output on stderr.
    stdio: quiet ? ['ignore', 'ignore', 'pipe'] : toStderr ? ['ignore', 2, 2] : ['ignore', 'inherit', 'inherit'],
    env: { ...env, ...extraEnv }
  })
  if (r.error) fail(`sandbox-exec failed to start: ${r.error.message}`)
  try {
    process.kill(-r.pid, 'SIGKILL')
  } catch {
    // nothing was left in the group
  }
  // Twice: a process that left the group is an orphan only once its parent is gone, a moment after the kill.
  sweep([co.dir, scratch])
  sleep(250)
  sweep([co.dir, scratch])
  return r.status ?? 1
}

/** Tracked files of a checkout back to the commit as fetched (new files stay), done by git inside the sandbox. */
function restore(co, name) {
  const status = contained(
    co,
    name,
    'git',
    [...SAFE_GIT, `--git-dir=${co.gitDir}`, `--work-tree=${co.dir}`, 'restore', '--source=refs/watch/head', '--staged', '--worktree', '--', '.', `:(exclude)${HELPER_PATH}`],
    { gitWrite: true, quiet: true, extraEnv: OWN_CONFIG_ONLY }
  )
  stubHelper(co)
  if (status !== 0) fail(`could not put ${name} back to its commit (git exit ${status}); wt rm ${name} and add it again`)
}

/**
 * Makes the checkout of `name`: a clone of its own with one commit, its git folder outside the checkout. `issue-<n>`: `sha` (or origin/main). `pr-<n>`: the fetched head of
 * the PR, which must be `head` (13), and a tree with a link or a submodule is refused before any checkout (12). Returns the checkout and the commit; the install is `{ install }`.
 */
function makeCheckout(name, { install = true, head, sha: wanted, toStderr = false } = {}) {
  const { kind, number } = itemArg(name)
  const wtRoot = watchDir('wt')
  const dir = join(wtRoot, name)
  const gitRoot = watchDir('git')
  const gitDir = join(gitRoot, name)
  if (lstatOrNull(dir) || lstatOrNull(gitDir)) fail(`checkout ${name} exists; wt rm ${name} first`)
  const headRef = `refs/dozer-watch/${name}-head`
  const dropRef = () => spawnSync('git', ['update-ref', '-d', headRef], { cwd: ROOT })
  let sha
  if (kind === 'pr') {
    git(['fetch', '--quiet', 'origin', `+refs/pull/${number}/head:${headRef}`])
    sha = git(['rev-parse', headRef]).trim()
    if (sha !== head) {
      dropRef()
      fail(`the head of ${name} is ${sha} after the fetch, not ${head}: it moved while the watch read it`, 13)
    }
    const tree = run('git', ['ls-tree', '-r', headRef], { maxBuffer: 256 * 1024 * 1024 })
    const bad = /^(120000|160000) [a-z]+ [0-9a-f]+\t(.*)$/m.exec(tree)
    if (bad) {
      dropRef()
      fail(`${name} holds a symlink or a submodule (${bad[2]}): no checkout`, 12)
    }
  } else {
    git(['update-ref', headRef, wanted ?? MAIN])
    sha = git(['rev-parse', headRef]).trim()
  }
  // A clone of its own with one commit: the checkout's code never sees the repo's git folder.
  const source = pathToFileURL(realpathSync(git(['rev-parse', '--path-format=absolute', '--git-common-dir']).trim())).href
  run('git', ['init', '--quiet', `--separate-git-dir=${gitDir}`, dir])
  const co = { dir: checkedDir(wtRoot, name), gitDir: checkedDir(gitRoot, name) }
  gitW(co, ['fetch', '--quiet', '--depth', '1', source, `+${headRef}:refs/watch/head`])
  gitW(co, ['checkout', '--quiet', '--detach', 'refs/watch/head'])
  dropRef()
  stubHelper(co)
  if (!install) return { co, dir, sha, status: 0 }
  const ci = contained(co, name, 'npm', ['ci', '--no-audit', '--no-fund'], { network: true, toStderr })
  if (ci !== 0) return { co, dir, sha, status: ci }
  // Electron fetches its binary on first use; do it now, while the network is open, so the tests can run without it.
  if (existsSync(join(dir, 'node_modules/electron/install.js'))) return { co, dir, sha, status: contained(co, name, 'node', ['node_modules/electron/install.js'], { network: true, toStderr }) }
  return { co, dir, sha, status: 0 }
}

function wtAdd(name, args) {
  const { kind, number } = itemArg(name)
  if (kind === 'stub') {
    const wtRoot = watchDir('wt')
    const dir = join(wtRoot, name)
    git(['fetch', '--quiet', 'origin', `+refs/heads/main:${MAIN}`])
    git(['worktree', 'prune'])
    if (lstatOrNull(dir)) fail(`worktree ${name} exists; wt rm ${name} first`)
    git(['worktree', 'add', '--quiet', '-B', `docs/slice-stub-issue-${number}`, dir, MAIN])
    process.stdout.write(`${dir}\n`)
    return
  }
  let head
  if (kind === 'pr') head = fixablePr(number).head // rule 2: only a PR that rule 1 allows
  else git(['fetch', '--quiet', 'origin', `+refs/heads/main:${MAIN}`])
  const made = makeCheckout(name, { install: !args.includes('--no-install'), head })
  process.stdout.write(`${made.dir}\n`)
  if (made.status !== 0) process.exit(made.status)
}

/** Removes a plain file or an empty folder by its exact, expected path; never follows a link. */
function removeExact(path) {
  const st = lstatOrNull(path)
  if (!st) return
  if (st.isDirectory()) rmdirSync(path)
  else unlinkSync(path)
}

/**
 * Removes a folder tree, also one that holds a git repository. Git marks its objects and packs read-only, which Windows refuses to unlink
 * (EPERM, so `wt rm` exited 1 there): on win32 the read-only bit is cleared first. Elsewhere the plain `rmSync` runs alone. A link is never followed.
 */
function rmTree(path) {
  if (process.platform === 'win32') clearReadOnly(path)
  rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
}

function clearReadOnly(path) {
  const st = lstatOrNull(path)
  if (!st || st.isSymbolicLink()) return
  try {
    chmodSync(path, 0o666)
  } catch {
    // best effort: rmSync reports what is left
  }
  if (st.isDirectory()) for (const entry of readdirSync(path)) clearReadOnly(join(path, entry))
}

function wtRm(name, { quiet = false } = {}) {
  const { kind } = itemArg(name)
  const dir = join(WT_DIR, name)
  const say = (text) => {
    if (!quiet) process.stdout.write(text)
  }
  if (kind === 'stub') {
    if (lstatOrNull(dir)) git(['worktree', 'remove', '--force', dir])
    git(['worktree', 'prune'])
    say(`removed ${name}\n`)
    return
  }
  const gitDir = join(GIT_DIRS, name)
  const scratch = join(SCRATCH_BASE, name)
  const st = lstatOrNull(dir)
  if (st?.isSymbolicLink()) unlinkSync(dir)
  else if (st && process.platform === 'darwin') {
    // What the checkout's code could write is emptied inside its own sandbox; what it could not write we remove by exact path.
    const co = { dir: checkedDir(watchDir('wt'), name), gitDir: lstatOrNull(gitDir) ? checkedDir(watchDir('git'), name) : checkedDir(watchDir('wt'), name) }
    contained(co, name, '/usr/bin/find', ['.', '-mindepth', '1', '-delete'], { quiet: true })
    const scratchSt = lstatOrNull(scratch)
    if (scratchSt?.isDirectory() && !scratchSt.isSymbolicLink()) contained(co, name, '/usr/bin/find', ['.', '-mindepth', '1', '-delete'], { quiet: true, cwd: realpathSync(scratch) })
    try {
      for (const p of [join(dir, '.git'), join(dir, HELPER_PATH), join(dir, 'scripts'), dir]) removeExact(p)
    } catch (e) {
      fail(`could not remove ${dir} (${e.code}): something is still writing there; look at it by hand`, 5)
    }
  } else if (st) rmTree(dir) // no code ever ran in it: there is no sandbox on this platform
  const scratchSt = lstatOrNull(scratch)
  if (scratchSt?.isSymbolicLink()) unlinkSync(scratch)
  else if (scratchSt) {
    try {
      rmdirSync(scratch)
    } catch {
      if (process.platform !== 'darwin') rmTree(scratch)
      else fail(`could not remove ${scratch}: something is still writing there; look at it by hand`, 5)
    }
  }
  // The git folder was never writable for the checkout's code.
  const gitSt = lstatOrNull(gitDir)
  if (gitSt?.isSymbolicLink()) unlinkSync(gitDir)
  else if (gitSt) rmTree(gitDir)
  say(`removed ${name}\n`)
}

const WORKFLOW_RE = /^[a-z0-9-]+\.yml$/
const MAIN_FAILURES_MAX = 50

/** The failing tests of the last finished push runs of main of one workflow (decisions 2120, 2132), as JSON. Read-only. */
function mainFailures(args) {
  const workflow = option(args, '--workflow') ?? fail('main-failures needs --workflow <file.yml>')
  if (!WORKFLOW_RE.test(workflow)) fail(`--workflow is not a workflow file name: ${workflow}`)
  const limitText = option(args, '--limit') ?? '20'
  const limit = /^[0-9]{1,3}$/.test(limitText) ? Number(limitText) : 0
  if (limit < 1 || limit > MAIN_FAILURES_MAX) fail(`--limit is a number from 1 to ${MAIN_FAILURES_MAX}: ${limitText}`)
  // gh lists 100 completed runs; a cancelled one does not count, and a "successful" Windows run can hold failed tests (continue-on-error), so every finished run is read.
  const listed = JSON.parse(gh(['run', 'list', '--workflow', workflow, '--branch', 'main', '--event', 'push', '--status', 'completed', '--limit', '100', '--json', 'databaseId,conclusion']))
  const runs = finishedRuns(listed, limit)
  const byTest = new Map()
  for (const r of [...runs].sort((a, b) => a.databaseId - b.databaseId)) {
    // A failed log can be large: lift the default buffer.
    const log = gh(['run', 'view', String(r.databaseId), '--log-failed'], { maxBuffer: 512 * 1024 * 1024 })
    for (const t of parseFailedTests(log)) {
      const key = `${t.file}\n${t.name}`
      if (!byTest.has(key)) byTest.set(key, { file: t.file, name: t.name, key: flakeKey(t.file, t.name), runIds: [] })
      byTest.get(key).runIds.push(r.databaseId)
    }
  }
  const failures = [...byTest.values()].sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  process.stdout.write(JSON.stringify({ workflow, runs: runs.length, failures }, null, 2) + '\n')
}

/** Git in a folder of its own (a worktree the helper made, where only the stub file was written), with the same safe options. */
function gitIn(dir, args) {
  return runOrThrow('git', [...SAFE_GIT, ...args], { cwd: dir })
}

/** The text of `.dozer-watch/items/<item>/stub.md`; refuses a link, and a folder that is not the helper's (exit 5). */
function readStub(item) {
  const itemsDir = join(WATCH_DIR, 'items')
  if (!lstatOrNull(join(itemsDir, item))) fail(`no stub for ${item}: .dozer-watch/items/${item}/stub.md is missing`)
  const dir = checkedDir(checkedDir(WATCH_DIR, 'items'), item)
  const file = join(dir, 'stub.md')
  const st = lstatOrNull(file)
  if (!st) fail(`no stub for ${item}: .dozer-watch/items/${item}/stub.md is missing`)
  if (!st.isFile() || st.isSymbolicLink()) fail(`${file} is not a plain file; refusing to read it`, 5)
  return readFileSync(file, 'utf8')
}

const GITHUB_URL_START = 'https://github.com/'

/** Slice 208a (P12): the first part (by comparePartIds) of docs/slices on origin/main whose owns match the file and whose effective row is not done; null when none does. */
function coveringPart(file) {
  git(['fetch', '--quiet', 'origin', `+refs/heads/main:${MAIN}`])
  const tmp = mkdtempSync(join(tmpdir(), 'dozer-watch-slices-'))
  try {
    const tar = spawnSync('git', [...SAFE_GIT, 'archive', MAIN, 'docs/slices'], { cwd: ROOT, env: { ...process.env, ...OWN_CONFIG_ONLY }, maxBuffer: 64 * 1024 * 1024 })
    if (tar.status !== 0) fail(`git archive origin/main docs/slices failed: ${String(tar.stderr).trim()}`)
    const un = spawnSync('tar', ['-x', '-C', tmp], { input: tar.stdout })
    if (un.status !== 0) fail(`could not extract docs/slices: ${String(un.stderr).trim()}`)
    const repo = loadRepo(join(tmp, 'docs/slices'))
    const parts = repo.specs.flatMap((spec) => spec.parts.filter((id) => (spec.owns[id] ?? []).some((glob) => globsOverlap(glob, file))))
    for (const id of parts.sort(comparePartIds)) {
      const row = effectiveRow(repo, id)
      if (row && row.state !== 'done') return { id, state: row.state }
    }
    return null
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

/** Opens one slice stub (Behaviour 4 of slice 187): number from `reserve`, branch `docs/slice-stub-<item>`, one PR. */
function stubOpen(args) {
  const item = args[0] ?? fail('stub open needs an item name')
  const { kind } = itemArg(item)
  if (kind !== 'issue' && kind !== 'pr' && kind !== 'flake') fail(`${item}: a stub is opened for issue-<n>, pr-<n> or flake-<key>`)
  const doneAt = isoArg(option(args, '--run') ?? fail('stub open needs --run <doneAt>'), '--run')
  const source = option(args, '--source') ?? fail('stub open needs --source <url>')
  if (!source.startsWith(GITHUB_URL_START)) fail(`--source must start with ${GITHUB_URL_START}: ${source}`)
  // 1. Already opened.
  const state = readState()
  const known = state.items[item]?.slice
  if (known) {
    process.stdout.write(JSON.stringify({ slice: known, already: true }) + '\n')
    return
  }
  // 1b. Slice 208a (P12): a flake stub names its test file; a part of origin/main that is not done and owns that file means no stub.
  const text = readStub(item)
  if (kind === 'flake') {
    const file = /^Test file: (tests\/[^\s]+\.test\.tsx?)$/m.exec(text)?.[1]
    if (!file) fail('a flake stub needs a line "Test file: tests/<file>"')
    const covered = coveringPart(file)
    if (covered) {
      process.stdout.write(JSON.stringify({ covered: covered.id, state: covered.state }) + '\n')
      fail(`${file} is owned by slice ${covered.id} (${covered.state}): no stub`, 14)
    }
  }
  // 2. The cap of the run.
  if (stubsLeft(state, doneAt) === 0) fail('cap of 3 stubs for this run reached', 6)
  // 3. The stub text (read above).
  let title
  try {
    ;({ title } = parseStub(text))
  } catch (e) {
    return fail(e.message)
  }
  const slug = stubSlug(title) || 'stub'
  // 4. The branch must not be on origin yet.
  const branch = `docs/slice-stub-${item}`
  if (git(['ls-remote', '--heads', 'origin', branch]).trim() !== '') fail(`branch ${branch} exists on origin`, 7)
  // 5. The number.
  const number = run(process.execPath, ['scripts/slice-queue.mjs', 'reserve', title]).trim()
  if (!/^[0-9]{2,3}$/.test(number)) fail(`slice-queue reserve printed ${JSON.stringify(number)}`)
  // 6. Count it now: a later failure leaves a gap in the numbers, which is allowed.
  updateState((s) => countStub(s, doneAt))
  // 7-9. Worktree, commit, push, PR, ledger.
  git(['worktree', 'prune'])
  const dir = join(watchDir('wt'), `open-${item}`)
  if (lstatOrNull(dir)) git(['worktree', 'remove', '--force', dir])
  const cleanup = () => {
    try {
      if (lstatOrNull(dir)) runOrThrow('git', ['worktree', 'remove', '--force', dir])
      runOrThrow('git', ['worktree', 'prune'])
    } catch {
      // best effort: the next run prunes and removes it again
    }
    try {
      runOrThrow('git', ['branch', '-D', branch])
    } catch {
      // the branch may not exist yet
    }
  }
  let url
  let bodyDir
  try {
    runOrThrow('git', ['fetch', '--quiet', 'origin', `+refs/heads/main:${MAIN}`])
    runOrThrow('git', ['worktree', 'add', '--quiet', '-B', branch, dir, MAIN])
    const wt = checkedDir(watchDir('wt'), `open-${item}`)
    const file = `docs/slices/${number}-${slug}.md`
    const [first, ...tail] = text.split('\n')
    writeFileSync(join(wt, file), [first.replace(/NN/g, number), ...tail].join('\n'))
    const subject = `Slice ${number} spec stub from ${item} (not approved)`
    gitIn(wt, ['add', '--', file])
    gitIn(wt, ['commit', '--quiet', '-m', subject])
    gitIn(wt, ['push', '--quiet', '-u', 'origin', branch])
    bodyDir = mkdtempSync(join(tmpdir(), 'dozer-stub-'))
    const body = join(bodyDir, 'body.md')
    writeFileSync(
      body,
      `Spec stub opened by the GitHub watch from ${source}. Not approved.\n\n` +
        'waldo grills it with `dozer-spec` before it is approved; until then the dev-loop does not take it (the stub has no frontmatter).\n\n' +
        '🤖 Generated with [Claude Code](https://claude.com/claude-code)\n'
    )
    const printed = ghOrThrow(['pr', 'create', '--base', 'main', '--head', branch, '--title', subject, '--body-file', body])
    url = printed.trim().split('\n').filter(Boolean).pop() ?? ''
    if (!url.startsWith(GITHUB_URL_START)) throw new Error(`gh pr create printed no PR url: ${JSON.stringify(printed.trim())}`)
  } catch (e) {
    cleanup()
    if (bodyDir) rmSync(bodyDir, { recursive: true, force: true })
    return fail(e.message)
  }
  rmSync(bodyDir, { recursive: true, force: true })
  updateState((s) => applyLedger(s, item, { slice: number, note: url }))
  cleanup()
  process.stdout.write(JSON.stringify({ slice: number, pr: url }) + '\n')
}

// --- Slice 202a: CI release and rerun, auto-merge, the list of what waits for waldo (decisions 2248-2265) ---

const SHA_RE = /^[0-9a-f]{40}$/
const LOGIN_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/
const NEED_KINDS = ['approve', 'merge', 'question', 'post', 'spec']
const RERUN_WORKFLOWS = ['ci.yml', 'ci-x64.yml']

function authorLogin(author) {
  return author && typeof author.login === 'string' ? author.login : ''
}

/** The PR number of a `pr-<n>` argument; anything else (an issue, a stub, a bad name) is exit 1. */
function prNumber(name, command) {
  const parsed = itemArg(name ?? fail(`${command} needs a pr-<n> name`))
  if (parsed.kind !== 'pr') fail(`${name}: ${command} takes a pr-<n> name`)
  return parsed.number
}

function checkedHead(head) {
  if (!SHA_RE.test(String(head))) fail(`the head of the PR is not a commit id: ${JSON.stringify(head)}`)
  return head
}

/** Rule 5: the author's permission on this repo from GitHub (`admin`, `maintain`, `write` are trusted). A failed call, or a login that is no login, is not trusted. */
function trustedAuthor(login, cache = new Map()) {
  if (cache.has(login)) return cache.get(login)
  let trusted = false
  if (LOGIN_RE.test(login)) {
    try {
      trusted = isTrusted(ghOrThrow(['api', `repos/{owner}/{repo}/collaborators/${login}/permission`, '--jq', '.permission']).trim())
    } catch {
      trusted = false
    }
  }
  cache.set(login, trusted)
  return trusted
}

/** Rule 1: the bump bot's PR, approve the CI runs of its head that wait for approval (`action_required`). */
function ciRelease(args) {
  const number = prNumber(args[0], 'ci release')
  const pr = JSON.parse(gh(['pr', 'view', String(number), '--json', 'state,author,isCrossRepository,headRefName,headRefOid,files']))
  const refusal = releaseRefusal({
    state: pr.state,
    author: authorLogin(pr.author),
    isCrossRepository: pr.isCrossRepository === true,
    headRefName: pr.headRefName,
    files: (pr.files ?? []).map((f) => f.path)
  })
  if (refusal) fail(refusal, 13)
  const head = checkedHead(pr.headRefOid)
  const listed = JSON.parse(gh(['api', `repos/{owner}/{repo}/actions/runs?head_sha=${head}&per_page=100`]))
  const ids = (listed.workflow_runs ?? []).filter((r) => r.conclusion === 'action_required' && Number.isInteger(r.id)).map((r) => r.id)
  const released = []
  for (const id of ids) {
    try {
      ghOrThrow(['api', '-X', 'POST', `repos/{owner}/{repo}/actions/runs/${id}/approve`])
    } catch (e) {
      fail(`${e.message} (released so far: ${JSON.stringify(released)})`)
    }
    released.push(id)
  }
  process.stdout.write(JSON.stringify({ released }) + '\n')
}

/** Every file of the PR's diff, also past the first 100 (`gh pr view --json files` stops there), and the old name of a renamed one. */
function changedFiles(number) {
  const rows = parseJsonArrays(gh(['api', `repos/{owner}/{repo}/pulls/${number}/files`, '--paginate'], { maxBuffer: 64 * 1024 * 1024 }))
  return [...new Set(rows.flatMap((r) => [r.filename, r.previous_filename]).filter((f) => typeof f === 'string'))]
}

/** Rule 2: rerun the failed jobs of the newest run of one workflow on the head, once per workflow and head, never when a failing test file is in the diff. */
function ciRerun(args) {
  const number = prNumber(args[0], 'ci rerun')
  const workflow = option(args, '--workflow') ?? fail('ci rerun needs --workflow <ci.yml|ci-x64.yml>')
  if (!RERUN_WORKFLOWS.includes(workflow)) fail(`--workflow is one of ${RERUN_WORKFLOWS.join(', ')}: ${workflow}`)
  const name = `pr-${number}`
  const pr = JSON.parse(gh(['pr', 'view', String(number), '--json', 'state,author,headRefOid']))
  const author = authorLogin(pr.author)
  if (author !== BUMP_BOT && !trustedAuthor(author)) fail(`${author || 'the author'} is not trusted (no write access)`, 9)
  if (pr.state !== 'OPEN') fail(`the PR is not open (${pr.state})`, 13)
  const head = checkedHead(pr.headRefOid)
  const key = `${workflow}@${head}`
  const reruns = readState().items[name]?.reruns ?? []
  const runs = JSON.parse(gh(['run', 'list', '--workflow', workflow, '--commit', head, '--limit', '20', '--json', 'databaseId,conclusion']))
  const newest = [...runs].filter((r) => Number.isInteger(r.databaseId)).sort((a, b) => b.databaseId - a.databaseId)[0]
  if (!newest) fail(`no run of ${workflow} on ${head}`, 13)
  // A failed log can be large: lift the default buffer. Only a failed run that was not rerun yet needs it.
  const failed = newest.conclusion === 'failure' && !reruns.includes(key) ? parseFailedTests(gh(['run', 'view', String(newest.databaseId), '--log-failed'], { maxBuffer: 512 * 1024 * 1024 })) : []
  const refusal = rerunRefusal({ conclusion: newest.conclusion, failed, files: changedFiles(number), reruns, key })
  if (refusal) fail(refusal, 13)
  // Written before the rerun: a second call never reruns the same head twice.
  updateState((s) => applyLedger(s, name, { reruns: [...(s.items[name]?.reruns ?? []), key].slice(-RERUNS_KEPT) }))
  gh(['run', 'rerun', String(newest.databaseId), '--failed'])
  process.stdout.write(JSON.stringify({ rerun: newest.databaseId }) + '\n')
}

/** Slice 208a (P2): `rebaseable` of a PR, read from the REST API (`gh pr view --json` has no such field); null while GitHub computes it: one more read after a wait. */
function readMergeMethod(number) {
  const read = () => {
    const text = ghOrThrow(['api', `repos/{owner}/{repo}/pulls/${number}`, '--jq', '.rebaseable']).trim()
    return mergeMethod(text === 'true' ? true : text === 'false' ? false : null)
  }
  const first = read()
  if (first !== null) return first
  sleep(Number(process.env.DOZER_WATCH_RETRY_MS) || 5000)
  return read()
}

/** Rule 3: auto-merge on, bound to the head, for every PR waldo approved on that head. */
function mergeAuto() {
  const self = gh(['api', 'user', '--jq', '.login']).trim()
  const prs = JSON.parse(
    gh(['pr', 'list', '--state', 'open', '--limit', '200', '--json', 'number,author,baseRefName,isDraft,isCrossRepository,reviewDecision,autoMergeRequest,headRefOid,statusCheckRollup'])
  )
  const enabled = []
  const failed = []
  const trust = new Map()
  for (const row of prs) {
    const author = authorLogin(row.author)
    // The cheap checks first: no permission or review call for a PR that cannot be ready anyway.
    if (author === self || row.isDraft || row.reviewDecision !== 'APPROVED' || row.autoMergeRequest) continue
    try {
      const reviews = parseJsonArrays(ghOrThrow(['api', `repos/{owner}/{repo}/pulls/${row.number}/reviews`, '--paginate'])).map((r) => ({
        login: r.user?.login ?? '',
        state: r.state,
        commit_id: r.commit_id,
        submitted_at: r.submitted_at
      }))
      const pr = { author, baseRefName: row.baseRefName, isDraft: row.isDraft, isCrossRepository: row.isCrossRepository, reviewDecision: row.reviewDecision, autoMergeRequest: row.autoMergeRequest, headRefOid: checkedHead(row.headRefOid), statusCheckRollup: row.statusCheckRollup ?? [] }
      if (!autoMergeReady(pr, reviews, self, trustedAuthor(author, trust))) continue
      const method = readMergeMethod(row.number)
      if (method === null) {
        failed.push({ pr: row.number, why: 'rebaseable unknown' })
        continue
      }
      ghOrThrow(['pr', 'merge', String(row.number), '--auto', `--${method}`, '--match-head-commit', pr.headRefOid])
      enabled.push(row.number)
    } catch (e) {
      failed.push({ pr: row.number, why: String(e.message).slice(0, 300) })
    }
  }
  process.stdout.write(JSON.stringify({ enabled, failed }) + '\n')
}

/** Rule 6: the commit a "merge k" may land: judged LAND or READY on exactly this head, with ci-mac green on it. */
function mergeCheck(args) {
  const number = prNumber(args[0], 'merge check')
  const pr = JSON.parse(gh(['pr', 'view', String(number), '--json', 'state,baseRefName,headRefOid,statusCheckRollup']))
  if (pr.state !== 'OPEN') fail(`the PR is not open (${pr.state})`, 13)
  if (pr.baseRefName !== 'main') fail(`the base is ${pr.baseRefName}, not main`, 13)
  const head = checkedHead(pr.headRefOid)
  if (!ciMacSucceeded(pr.statusCheckRollup ?? [])) fail(`ci-mac has not succeeded on ${head}`, 13)
  const entry = readState().items[`pr-${number}`] ?? {}
  // The ledger holds the bare word (the first field of verdict.md): anything longer is not a verdict this command trusts.
  const verdict = entry.verdict
  if (verdict !== 'LAND' && verdict !== 'READY') fail(`the verdict is ${entry.verdict ?? 'none'}, not LAND or READY`, 13)
  if (entry.judgedHead !== head) fail(`the verdict was judged on ${entry.judgedHead ?? 'no commit'}, the head is ${head}`, 13)
  let method
  try {
    method = readMergeMethod(number)
  } catch (e) {
    return fail(e.message)
  }
  if (method === null) fail(`GitHub has not computed whether pr-${number} can be rebased; try again`, 13)
  process.stdout.write(JSON.stringify({ head, method }) + '\n')
}

/**
 * Rule 4: every item with `needs` or an open (not skipped) conflict question, read from GitHub: what is no longer open drops out (and is cleared); what cannot be
 * read stays. A `spec` need waits for its stub's PR, so the conflict question beside it is checked on the PR itself (slice 250).
 */
function needsYou(args) {
  const item = option(args, '--item')
  if (item !== undefined) {
    const name = /^[1-9][0-9]{0,3}$/.test(item) ? readState().list[Number(item) - 1] : undefined
    if (!name) fail(`no item ${item} in the last list`, 13)
    process.stdout.write(`${name}\n`)
    return
  }
  const now = new Date().toISOString()
  const rows = []
  const needGone = []
  const conflictGone = []
  for (const [name, entry] of Object.entries(readState().items)) {
    const conflict = entry.conflict?.skipped ? undefined : entry.conflict
    let need = entry.needs
    if (!need && !conflict) continue
    const parsed = parseItemName(name)
    const self = ['pr', 'issue'].includes(parsed.kind) ? parsed : undefined
    let unread = false
    // What cannot be read counts as open, and the line says so.
    const isOpen = (target) => {
      try {
        return ghOrThrow([target.kind, 'view', String(target.number), '--json', 'state', '--jq', '.state']).trim() === 'OPEN'
      } catch {
        unread = true
        return true
      }
    }
    // A spec item waits for its stub's PR, not for the issue itself.
    const stub = need?.kind === 'spec' ? /\/pull\/([1-9][0-9]{0,6})$/.exec(String(entry.note ?? '')) : null
    const target = need?.kind === 'spec' ? (stub ? { kind: 'pr', number: Number(stub[1]) } : null) : need ? self : undefined
    if (target === null) unread = true
    else if (target && !isOpen(target)) {
      needGone.push(name)
      // A PR that is not open loses both, a skipped question too.
      if (target === self) {
        conflictGone.push(name)
        continue
      }
      need = undefined
    }
    let question = conflict
    if (question && self && target !== self && !isOpen(self)) {
      conflictGone.push(name)
      question = undefined
    }
    if (need) rows.push({ name, need, unread, conflict: question?.text })
    else if (question) rows.push({ name, need: { kind: 'question', text: question.text, since: question.since }, unread })
  }
  const { text, list } = needsList(rows, now)
  updateState((s) => {
    const cleared = needGone.reduce((acc, n) => setNeed(acc, n, null, now), s)
    return { ...conflictGone.reduce((acc, n) => clearConflict(acc, n), cleared), list }
  })
  process.stdout.write(text + '\n')
}

// --- Slice 202b: fixing by itself (decisions 2248-2271) ---

const PR_FIELDS = 'state,author,isCrossRepository,headRefName,baseRefName,headRefOid,url,updatedAt'

/** Refusal that an `updateState` change throws: the lock is released, then the command exits with its code. */
class Refusal extends Error {
  constructor(message, code) {
    super(message)
    this.code = code
  }
}

/** The login the watch writes as; throws (never exits), so the callers' safe answers apply (slice 216). */
function waldoLogin() {
  const login = ghOrThrow(['api', 'user', '--jq', '.login']).trim()
  if (!login) throw new Error('gh api user gave no login')
  return login
}

/** Did waldo (the login the watch writes as) approve exactly this head? A review list that cannot be read counts as approved: the safe answer is not to fix. */
function approvedByWaldo(number, head) {
  try {
    const reviews = parseJsonArrays(ghOrThrow(['api', `repos/{owner}/{repo}/pulls/${number}/reviews`, '--paginate'], { maxBuffer: 64 * 1024 * 1024 })).map((r) => ({
      login: r.user?.login ?? '',
      state: r.state,
      commit_id: r.commit_id,
      submitted_at: r.submitted_at
    }))
    return approvedOnHead(reviews, waldoLogin(), head)
  } catch {
    return true
  }
}

/** Rule 1 for a PR: its row (with `head`) when the watch may fix it and check it out; else exit 9 (trust) or 13. */
function fixablePr(number) {
  const pr = JSON.parse(gh(['pr', 'view', String(number), '--json', PR_FIELDS]))
  const author = authorLogin(pr.author)
  const head = checkedHead(pr.headRefOid)
  const trusted = author === BUMP_BOT || trustedAuthor(author)
  const approved = pr.state === 'OPEN' ? approvedByWaldo(number, head) : false
  const refusal = fixPrRefusal({ state: pr.state, author, isCrossRepository: pr.isCrossRepository === true, headRefName: pr.headRefName, baseRefName: pr.baseRefName }, readState().items[`pr-${number}`] ?? {}, { trusted, approved })
  if (refusal) fail(refusal.reason, refusal.code)
  if (!BRANCH_RE.test(String(pr.headRefName))) fail(`the branch name ${JSON.stringify(pr.headRefName)} is not one the watch pushes to`, 13)
  return { ...pr, author, head }
}

/** Rule 1 for an issue: its row when the watch may fix it. */
function fixableIssue(number) {
  const issue = JSON.parse(gh(['issue', 'view', String(number), '--json', 'state,author,url,labels']))
  const author = authorLogin(issue.author)
  const labels = (issue.labels ?? []).map((l) => l.name)
  const refusal = fixIssueRefusal({ state: issue.state, author, labels }, readState().items[`issue-${number}`] ?? {}, trustedAuthor(author))
  if (refusal) fail(refusal.reason, refusal.code)
  return { ...issue, author }
}

function fixItem(name, command) {
  const parsed = itemArg(name ?? fail(`${command} needs a pr-<n> or issue-<n> name`))
  if (parsed.kind !== 'pr' && parsed.kind !== 'issue') fail(`${name}: ${command} takes a pr-<n> or issue-<n> name`)
  return parsed
}

/** The ledger name that holds the attempts of an item: a fix PR counts on its issue (rule 3). */
function counterName(name) {
  return readState().items[name]?.fixFor ?? name
}

/** Rule 3. */
function fixStart(args) {
  const name = args[0]
  const { kind, number } = fixItem(name, 'fix start')
  const doneAt = isoArg(option(args, '--run') ?? fail('fix start needs --run <doneAt>'), '--run')
  const counter = counterName(name)
  let head
  let mainSha
  if (kind === 'pr') head = fixablePr(number).head
  else {
    fixableIssue(number)
    git(['fetch', '--quiet', 'origin', `+refs/heads/main:${MAIN}`])
    mainSha = git(['rev-parse', MAIN]).trim()
  }
  let attempt
  try {
    updateState((s) => {
      if (fixRunsLeft(s, doneAt) === 0) throw new Refusal(`the cap of ${FIX_RUN_CAP} fixes for this run is reached`, 10)
      const before = s.items[counter]?.fix
      // An issue has no head of its own: its count goes on over all runs, whatever main did meanwhile.
      const next = nextAttempt(before, head ?? before?.startHead ?? mainSha)
      if (!next) throw new Refusal(before?.blockedHead === (head ?? before?.startHead) && before?.attempts < FIX_ATTEMPTS ? `${counter}: the fix reviewer blocked this head: no further attempt on it` : `${counter}: the ${FIX_ATTEMPTS} attempts are used`, 11)
      attempt = head === undefined ? { ...next, startHead: mainSha } : next
      return applyLedger(countFixRun(s, doneAt), counter, { fix: attempt })
    })
  } catch (e) {
    if (e instanceof Refusal) fail(e.message, e.code)
    throw e
  }
  // The attempt is counted: whatever fails from here on has used it.
  if (lstatOrNull(join(WT_DIR, name)) || lstatOrNull(join(GIT_DIRS, name))) wtRm(name, { quiet: true })
  const made = makeCheckout(name, { head, sha: mainSha, toStderr: true })
  if (made.status !== 0) process.exit(made.status)
  process.stdout.write(JSON.stringify({ attempt: attempt.attempts, of: FIX_ATTEMPTS, dir: made.dir }) + '\n')
}

/** Rule 4: stages the checkout (inside the sandbox) and returns the patch against the commit as fetched; exit 12 when it is not allowed. */
function buildPatch(name) {
  const co = checkout(name)
  stubHelper(co)
  const status = contained(co, name, 'git', [...SAFE_GIT, `--git-dir=${co.gitDir}`, `--work-tree=${co.dir}`, 'add', '-A', '--', '.', `:(exclude)${HELPER_PATH}`], {
    gitWrite: true,
    quiet: true,
    extraEnv: OWN_CONFIG_ONLY
  })
  if (status !== 0) fail(`could not stage ${name} (git exit ${status})`)
  const big = { maxBuffer: 256 * 1024 * 1024 }
  const diff = (...flags) => gitW(co, ['diff', '--cached', ...flags, '--no-renames', 'refs/watch/head'], big)
  const refusal = patchRefusal(parseDiffEntries(diff('--raw', '-z'), diff('--numstat', '-z')))
  if (refusal) fail(`the patch of ${name} is not allowed: ${refusal}`, 12)
  const patch = diff('--binary', '--no-ext-diff', '--no-textconv')
  return { patch, hash: createHash('sha256').update(patch).digest('hex') }
}

function fixDiff(args) {
  const name = args[0]
  fixItem(name, 'fix diff')
  const { patch, hash } = buildPatch(name)
  process.stdout.write(patch)
  process.stderr.write(`sha256 ${hash}\n`)
}

/** The text of `.dozer-watch/items/<item>/<file>`; refuses a link, and a folder that is not the helper's (exit 5). */
function readItemFile(item, file) {
  const itemsDir = join(WATCH_DIR, 'items')
  if (!lstatOrNull(join(itemsDir, item))) fail(`.dozer-watch/items/${item}/${file} is missing`)
  const dir = checkedDir(checkedDir(WATCH_DIR, 'items'), item)
  const path = join(dir, file)
  const st = lstatOrNull(path)
  if (!st) fail(`.dozer-watch/items/${item}/${file} is missing`)
  if (!st.isFile() || st.isSymbolicLink()) fail(`${path} is not a plain file; refusing to read it`, 5)
  return readFileSync(path, 'utf8')
}

const FIX_COMMENT = (commitUrl, note) =>
  [
    '**Dozer triage** (automatic, not yet reviewed by waldo)',
    '',
    `I pushed a fix to this branch: ${commitUrl}`,
    '',
    `- Problem: ${note.problem}`,
    `- Change: ${note.change}`,
    `- Test: ${note.test}`,
    '',
    'Pull before you continue. If you disagree, revert the commit or say so here; I will not push it again.',
    '',
    MARKER,
    ''
  ].join('\n')

const FIX_PR_BODY = (number, note) =>
  [
    `Fixes #${number}`,
    '',
    `- Problem: ${note.problem}`,
    `- Change: ${note.change}`,
    `- Test: ${note.test}`,
    '',
    'Opened by the GitHub watch, reviewed by an independent Opus agent; waldo decides.',
    '',
    '🤖 Generated with [Claude Code](https://claude.com/claude-code)',
    ''
  ].join('\n')

const FIX_COMMIT_MESSAGE = (note) =>
  `${note.title}\n\nProblem: ${note.problem}\nChange: ${note.change}\nTest: ${note.test}\n\nFix from the GitHub watch.\n\nCo-Authored-By: Claude <noreply@anthropic.com>\n`

/** Rules 6 to 8. Every refusal happens before the first write. */
function fixPush(args) {
  const name = args[0]
  const { kind, number } = fixItem(name, 'fix push')
  const wanted = option(args, '--sha256') ?? fail('fix push needs --sha256 <hex>')
  if (!/^[0-9a-f]{64}$/.test(wanted)) fail(`--sha256 is not a sha256 hash: ${wanted}`)
  const counter = counterName(name)
  const fix = readState().items[counter]?.fix
  if (!fix) fail(`no fix was started for ${name}: run fix start first`, 13)
  const { patch, hash } = buildPatch(name)
  if (hash !== wanted) fail(`the patch of ${name} is not the one that was reviewed (sha256 ${hash}, not ${wanted})`, 12)
  let note
  try {
    note = parseFixNote(readItemFile(name, 'fix.md'))
  } catch (e) {
    return fail(e.message)
  }
  let pr
  let branch
  if (kind === 'pr') {
    pr = fixablePr(number)
    if (pr.head !== fix.startHead) fail(`the author pushed meanwhile: the head of ${name} is ${pr.head}, the fix was made on ${fix.startHead}`, 13)
    branch = pr.headRefName
  } else {
    fixableIssue(number)
    branch = `fix/watch-issue-${number}`
    if (git(['ls-remote', '--heads', 'origin', branch]).trim() !== '') fail(`branch ${branch} exists on origin`, 7)
  }
  // The commit is made in a detached worktree of the commit the fix was made on; no code runs there.
  const base = fix.startHead
  const fetched = `refs/dozer-watch/push-${name}`
  if (kind === 'pr') {
    git(['fetch', '--quiet', 'origin', `+refs/pull/${number}/head:${fetched}`])
    const got = git(['rev-parse', fetched]).trim()
    spawnSync('git', ['update-ref', '-d', fetched], { cwd: ROOT })
    if (got !== base) fail(`the head of ${name} moved while the watch read it (${got}, not ${base})`, 13)
  } else if (spawnSync('git', ['cat-file', '-e', `${base}^{commit}`], { cwd: ROOT }).status !== 0) fail(`the commit ${base} of ${name} is not in this repository any more`, 13)
  const wtRoot = watchDir('wt')
  const dir = join(wtRoot, `push-${name}`)
  git(['worktree', 'prune'])
  if (lstatOrNull(dir)) git(['worktree', 'remove', '--force', dir])
  const scratch = mkdtempSync(join(tmpdir(), 'dozer-fixpush-'))
  let sha
  try {
    runOrThrow('git', [...SAFE_GIT, 'worktree', 'add', '--detach', '--quiet', dir, base])
    const wt = checkedDir(wtRoot, `push-${name}`)
    writeFileSync(join(scratch, 'fix.patch'), patch)
    writeFileSync(join(scratch, 'message.txt'), FIX_COMMIT_MESSAGE(note))
    gitIn(wt, ['apply', '--index', '--binary', join(scratch, 'fix.patch')])
    gitIn(wt, ['-c', 'commit.gpgsign=false', 'commit', '--quiet', '--no-verify', '-F', join(scratch, 'message.txt')])
    sha = gitIn(wt, ['rev-parse', 'HEAD']).trim()
    // A PR's branch is pushed with a lease on the head the fix was made on: a branch that moved or is gone is never overwritten or made again (slice 216).
    const lease = kind === 'pr' ? [`--force-with-lease=refs/heads/${branch}:${fix.startHead}`] : []
    try {
      gitIn(wt, ['push', '--quiet', ...lease, 'origin', `HEAD:refs/heads/${branch}`])
    } catch (e) {
      if (kind !== 'pr' || !/rejected|stale info|non-fast-forward|fetch first/i.test(e.message)) throw e
      cleanupPush(dir, scratch)
      return fail(`the branch of ${name} moved or is gone since ${fix.startHead.slice(0, 7)}: nothing pushed`, 13)
    }
  } catch (e) {
    cleanupPush(dir, scratch)
    return fail(e.message)
  }
  cleanupPush(dir, scratch)
  const pushed = { ...fix, pushedHead: sha }
  if (kind === 'pr') {
    const repoUrl = String(pr.url).replace(/\/pull\/[0-9]+$/, '')
    const body = join(mkdtempSync(join(tmpdir(), 'dozer-fixcomment-')), 'comment.md')
    writeFileSync(body, FIX_COMMENT(`${repoUrl}/commit/${sha}`, note))
    let commentFailed = false
    try {
      ghOrThrow(['pr', 'comment', String(number), '--body-file', body])
    } catch {
      commentFailed = true
    }
    rmSync(dirname(body), { recursive: true, force: true })
    const seen = readUpdatedAt('pr', number)
    updateState((s) => applyLedger(applyLedger(s, counter, { fix: pushed }), name, { verdict: 'WAIT CI', ...(seen ? { seenUpdatedAt: seen } : {}) }))
    process.stdout.write(JSON.stringify({ pushed: sha, pr: pr.url, ...(commentFailed ? { comment: 'failed' } : {}) }) + '\n')
    return
  }
  // An issue: a PR to main (rule 8).
  const bodyDir = mkdtempSync(join(tmpdir(), 'dozer-fixpr-'))
  let url
  try {
    writeFileSync(join(bodyDir, 'body.md'), FIX_PR_BODY(number, note))
    const printed = ghOrThrow(['pr', 'create', '--base', 'main', '--head', branch, '--title', note.title, '--body-file', join(bodyDir, 'body.md')])
    url = printed.trim().split('\n').filter(Boolean).pop() ?? ''
  } catch (e) {
    rmSync(bodyDir, { recursive: true, force: true })
    return fail(`the branch ${branch} is pushed but the PR was not opened: ${e.message}`)
  }
  rmSync(bodyDir, { recursive: true, force: true })
  const m = /^https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/pull\/([1-9][0-9]{0,6})$/.exec(url)
  if (!m) fail(`gh pr create printed no PR url: ${JSON.stringify(url)} (the branch ${branch} is pushed)`)
  const prNumber = Number(m[1])
  const seen = readUpdatedAt('pr', prNumber)
  updateState((s) => applyLedger(applyLedger(s, name, { fixPr: prNumber, fix: pushed }), `pr-${prNumber}`, { fixFor: name, verdict: 'WAIT CI', ...(seen ? { seenUpdatedAt: seen } : {}) }))
  process.stdout.write(JSON.stringify({ pushed: sha, pr: url }) + '\n')
}

/** The push worktree and the scratch folder of a fix push go, also after a failure. Neither ever held code that ran. */
function cleanupPush(dir, scratch) {
  try {
    if (lstatOrNull(dir)) runOrThrow('git', ['worktree', 'remove', '--force', dir])
    runOrThrow('git', ['worktree', 'prune'])
  } catch {
    // best effort: the next fix push prunes and removes it again
  }
  rmSync(scratch, { recursive: true, force: true })
}

function readUpdatedAt(kind, number) {
  try {
    const text = ghOrThrow([kind, 'view', String(number), '--json', 'updatedAt', '--jq', '.updatedAt']).trim()
    return Number.isNaN(Date.parse(text)) ? undefined : new Date(text).toISOString()
  } catch {
    return undefined
  }
}

function fixReset(args) {
  const name = args[0]
  fixItem(name, 'fix reset')
  const counter = counterName(name)
  const next = updateState((s) => {
    const fix = s.items[counter]?.fix
    if (!fix) return s
    const { blockedHead: _cleared, ...rest } = fix
    return applyLedger(s, counter, { fix: { ...rest, attempts: 0 } })
  })
  process.stdout.write(JSON.stringify(next.items[counter]?.fix ?? null) + '\n')
}

/** Rule 5.5: the fix reviewer said `BLOCK` on the head the attempt started from: `fix start` refuses that head from now on (exit 11). A new head from the author, or `fix reset`, clears it. */
function fixBlock(args) {
  const name = args[0]
  fixItem(name, 'fix block')
  const counter = counterName(name)
  if (!readState().items[counter]?.fix) fail(`no fix was started for ${name}: nothing to block`, 13)
  const next = updateState((s) => {
    const fix = s.items[counter]?.fix
    return fix ? applyLedger(s, counter, { fix: { ...fix, blockedHead: fix.startHead } }) : s
  })
  process.stdout.write(JSON.stringify(next.items[counter]?.fix ?? null) + '\n')
}

/** Rule 13: the commit an approval card may be bound to. Writes nothing. */
function approveCheck(args) {
  const number = prNumber(args[0], 'approve check')
  const pr = JSON.parse(gh(['pr', 'view', String(number), '--json', 'state,baseRefName,isCrossRepository,headRefOid']))
  const refusal = approveRefusal(pr, readState().items[`pr-${number}`] ?? {})
  if (refusal) fail(refusal, 13)
  process.stdout.write(JSON.stringify({ head: checkedHead(pr.headRefOid) }) + '\n')
}

/** Rule 15b: an old `verdict.md` of an earlier run is renamed to `verdict-<doneAt>.md` (`:` as `-`; `-2`, `-3` when taken) before an item session starts. Nothing is deleted. */
function archiveVerdict(args) {
  const name = args[0] ?? fail('item archive-verdict needs an item name')
  itemArg(name)
  const doneAt = isoArg(option(args, '--run') ?? fail('item archive-verdict needs --run <doneAt>'), '--run')
  if (!lstatOrNull(join(WATCH_DIR, 'items', name))) {
    process.stdout.write('none\n')
    return
  }
  const dir = checkedDir(checkedDir(WATCH_DIR, 'items'), name)
  const file = join(dir, 'verdict.md')
  const st = lstatOrNull(file)
  if (!st) {
    process.stdout.write('none\n')
    return
  }
  if (!st.isFile() || st.isSymbolicLink()) fail(`${file} is not a plain file; refusing to move it`, 5)
  const base = `verdict-${doneAt.replace(/:/g, '-')}`
  let target = `${base}.md`
  for (let n = 2; lstatOrNull(join(dir, target)); n++) {
    if (n > 99) fail(`too many archived verdicts for ${doneAt} in ${dir}`)
    target = `${base}-${n}.md`
  }
  renameSync(file, join(dir, target))
  process.stdout.write(`${target}\n`)
}

// --- Slice 208b: main into a conflicting PR, carried verdicts and approvals (decisions 2320-2330) ---

const CONFLICT_PR_FIELDS = 'number,author,baseRefName,isDraft,isCrossRepository,headRefName,headRefOid,mergeStateStatus'

/** The commit identity of the repo itself, as the environment of a commit made with no other configuration (OWN_CONFIG_ONLY); an identity already in the environment wins. */
function identityEnv() {
  const env = {}
  for (const [suffix, key] of [['NAME', 'user.name'], ['EMAIL', 'user.email']]) {
    const value = String(spawnSync('git', ['config', '--get', key], { cwd: ROOT, encoding: 'utf8' }).stdout ?? '').trim()
    if (value) {
      env[`GIT_AUTHOR_${suffix}`] = value
      env[`GIT_COMMITTER_${suffix}`] = value
    }
  }
  return env
}

const nameLines = (text) => String(text).split('\0').filter(Boolean)

/** True when the file is a plain file (no link): a table file or the lock of a PR is written only then. */
function isPlainFile(path) {
  const st = lstatOrNull(path)
  return !!st && st.isFile() && !st.isSymbolicLink()
}

/**
 * Rule 6: merges main into the branch of one conflicting PR and pushes it (with a lease on the head it read, never overwriting a branch); returns `{ merged }` or `{ refused }`,
 * a refusal with `retry` true when the next run can do it by itself. Only git runs (SAFE_GIT, no hook), and, for a conflict in
 * package-lock.json, `npm install --package-lock-only --ignore-scripts` inside the sandbox. The worktree, its scratch and the fetched ref go afterwards in every case.
 */
function conflictMerge(pr, doneAt) {
  const number = pr.number
  const name = `conflict-pr-${number}`
  const branch = pr.headRefName
  const from = checkedHead(pr.headRefOid)
  const refuse = (why, files = [], retry = false) => ({ refused: { pr: number, files, why, retry } })
  const ref = `refs/dozer-watch/${name}`
  const dropRef = () => spawnSync('git', ['update-ref', '-d', ref], { cwd: ROOT })
  let fetched
  let mainSha
  try {
    runOrThrow('git', [...SAFE_GIT, 'fetch', '--quiet', 'origin', `+refs/heads/main:${MAIN}`, `+refs/pull/${number}/head:${ref}`])
    fetched = runOrThrow('git', ['rev-parse', ref]).trim()
    mainSha = runOrThrow('git', ['rev-parse', MAIN]).trim()
  } catch (e) {
    dropRef()
    return refuse(`could not fetch the PR and main: ${String(e.message).slice(0, 200)}`)
  }
  dropRef()
  if (fetched !== from) return refuse('the head moved while the watch read it', [], true)

  const wtRoot = watchDir('wt')
  const dir = join(wtRoot, name)
  const scratch = mkdtempSync(join(tmpdir(), 'dozer-conflict-'))
  const env = { ...identityEnv(), ...process.env, ...OWN_CONFIG_ONLY }
  // Attributes come from main, never from the PR: a `merge=union` in the PR's .gitattributes would glue a conflict past the file list (slice 216).
  const mergeGit = [...SAFE_GIT, `--attr-source=${mainSha}`]
  const gitM = (wt, args, opts = {}) => runOrThrow('git', [...mergeGit, ...args], { cwd: wt, env, ...opts })
  const cleanup = () => {
    try {
      if (lstatOrNull(dir)) runOrThrow('git', [...SAFE_GIT, 'worktree', 'remove', '--force', dir])
      runOrThrow('git', [...SAFE_GIT, 'worktree', 'prune'])
    } catch {
      // best effort: the next run prunes and removes it again
    }
    rmSync(scratch, { recursive: true, force: true })
    const npmScratch = join(SCRATCH_BASE, name)
    if (lstatOrNull(npmScratch)) rmTree(npmScratch)
  }
  let to
  let files
  try {
    const base = runOrThrow('git', [...SAFE_GIT, 'merge-base', from, mainSha], { env }).trim()
    // --no-renames: a .gitattributes moved away is a change of it too.
    if (nameLines(runOrThrow('git', [...SAFE_GIT, 'diff', '--name-only', '--no-renames', '-z', base, from], { env })).some((f) => f === '.gitattributes' || f.endsWith('/.gitattributes'))) {
      return refuse('the PR changes .gitattributes; the watch does not merge main into it')
    }
    runOrThrow('git', [...SAFE_GIT, 'worktree', 'prune'])
    if (lstatOrNull(dir)) runOrThrow('git', [...SAFE_GIT, 'worktree', 'remove', '--force', dir])
    runOrThrow('git', [...SAFE_GIT, 'worktree', 'add', '--detach', '--quiet', dir, from])
    const wt = checkedDir(wtRoot, name)
    const merge = spawnSync('git', [...mergeGit, 'merge', '--no-ff', '--no-commit', '--no-edit', mainSha], { cwd: wt, encoding: 'utf8', env })
    if (merge.status !== 0 && merge.status !== 1) return refuse(`git merge failed: ${String(merge.stderr || merge.stdout).trim().split('\n').slice(-2).join(' | ').slice(0, 200)}`)
    const unmerged = nameLines(gitM(wt, ['diff', '--name-only', '--diff-filter=U', '-z']))
    const others = unmerged.filter((f) => !CONFLICT_RULE_FILES.includes(f))
    if (others.length > 0) return refuse('conflicts in a file the watch does not resolve', others)
    const hasMergeHead = spawnSync('git', [...mergeGit, 'rev-parse', '-q', '--verify', 'MERGE_HEAD'], { cwd: wt, env }).status === 0
    if (!hasMergeHead) return refuse('main is already in the branch')
    // Rule 6.4: the table files, resolved by their rule; rule 6.5: the lock is main's, regenerated.
    for (const f of unmerged.filter((x) => x !== 'package-lock.json')) {
      const path = join(wt, f)
      if (!isPlainFile(path)) return refuse(`${f}: a conflict the rule does not resolve`, [f])
      const text = readFileSync(path, 'utf8')
      let resolved
      try {
        if (!/^<{7}/m.test(text)) throw new Error(`${f}: a conflict the rule does not resolve`)
        resolved = resolveTableConflict(f, text)
      } catch (e) {
        return refuse(e.message, [f])
      }
      writeFileSync(path, resolved)
      gitM(wt, ['add', '--', f])
    }
    if (unmerged.includes('package-lock.json')) {
      const lock = join(wt, 'package-lock.json')
      const failed = () => refuse('npm could not regenerate package-lock.json', ['package-lock.json'])
      if (process.platform !== 'darwin') return failed()
      // Slice 235: npm 10 drops the libc lines, and the merge gate refuses that lock. Asked from the repo root, never from the PR's checkout.
      // The npm that was asked is the one that runs: a bare `npm` in the sandbox would be the one beside node. Absolute, since the two run in different folders.
      const npm = resolve(which('npm'))
      const npmRefusal = lockNpmRefusal(runOrThrow(npm, ['--version']))
      if (npmRefusal) return refuse(npmRefusal)
      gitM(wt, ['checkout', '--theirs', '--', 'package-lock.json'])
      if (!isPlainFile(lock)) return failed()
      const status = contained({ dir: wt, gitDir: gitM(wt, ['rev-parse', '--absolute-git-dir']).trim() }, name, npm, ['install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund'], { network: true, toStderr: true })
      if (status !== 0 || !isPlainFile(lock)) return failed()
      gitM(wt, ['add', '--', 'package-lock.json'])
    }
    if (nameLines(gitM(wt, ['diff', '--name-only', '--diff-filter=U', '-z'])).length > 0) return refuse('a conflict is left after the rules', unmerged)
    files = unmerged
    writeFileSync(join(scratch, 'message.txt'), `Merge main into ${branch} (GitHub watch)\n\nResolved: ${files.join(', ') || 'none'}.\n`)
    gitM(wt, ['-c', 'commit.gpgsign=false', 'commit', '--quiet', '--no-verify', '-F', join(scratch, 'message.txt')])
    to = gitM(wt, ['rev-parse', 'HEAD']).trim()
    // The lease: a branch that moved since the fetch, or was deleted (a plain push would make it again), is refused.
    const push = spawnSync('git', [...SAFE_GIT, 'push', '--quiet', `--force-with-lease=refs/heads/${branch}:${from}`, 'origin', `HEAD:refs/heads/${branch}`], { cwd: wt, encoding: 'utf8' })
    if (push.status !== 0) {
      const stderr = String(push.stderr ?? '')
      if (/rejected|non-fast-forward|fetch first|stale info/i.test(stderr)) return refuse('the branch moved; the next run tries again', [], true)
      return refuse(`push failed: ${stderr.trim().split('\n').slice(-2).join(' | ').slice(0, 200)}`)
    }
  } catch (e) {
    return refuse(String(e.message).slice(0, 300))
  } finally {
    cleanup()
  }
  updateState((s) => countMergeRun(s, doneAt))
  return { merged: carryAfterMerge(number, from, to, mainSha, files) }
}

/** Rule 7: after a pushed merge, whether the PR's diff against main still touches only its own files; the verdict and waldo's approval then carry to the new head. */
function carryAfterMerge(number, from, to, mainSha, files) {
  const name = `pr-${number}`
  const names = (...range) => nameLines(runOrThrow('git', [...SAFE_GIT, 'diff', '--name-only', '-z', ...range], { env: { ...process.env, ...OWN_CONFIG_ONLY } }))
  let filesOk = false
  try {
    const own = names(runOrThrow('git', [...SAFE_GIT, 'merge-base', from, mainSha], { env: { ...process.env, ...OWN_CONFIG_ONLY } }).trim(), from)
    filesOk = names(mainSha, to).every((f) => own.includes(f))
  } catch {
    filesOk = false
  }
  const before = readState().items[name] ?? {}
  const verdict = filesOk && before.judgedHead === from ? 'carried' : 'none'
  let approval = 'none'
  if (filesOk) {
    try {
      const reviews = parseJsonArrays(ghOrThrow(['api', `repos/{owner}/{repo}/pulls/${number}/reviews`, '--paginate'], { maxBuffer: 64 * 1024 * 1024 })).map((r) => ({
        login: r.user?.login ?? '',
        state: r.state,
        commit_id: r.commit_id,
        submitted_at: r.submitted_at
      }))
      if (approvedOnHead(reviews, waldoLogin(), from)) {
        const bodyDir = mkdtempSync(join(tmpdir(), 'dozer-carry-'))
        try {
          writeFileSync(
            join(bodyDir, 'body.md'),
            `**Dozer triage** (automatic, by the GitHub watch)\n\nApproved again on ${to.slice(0, 7)}: the approved ${from.slice(0, 7)} plus a merge of main (${files.join(', ') || 'no conflicting file'}). The diff against main still touches only this PR's files.\n\n${MARKER}\n`
          )
          ghOrThrow(['api', `repos/{owner}/{repo}/pulls/${number}/reviews`, '-X', 'POST', '-f', 'event=APPROVE', '-f', `commit_id=${to}`, '-F', `body=@${join(bodyDir, 'body.md')}`])
          approval = 'carried'
        } finally {
          rmSync(bodyDir, { recursive: true, force: true })
        }
      }
    } catch {
      approval = 'none'
    }
  }
  // The merge is our own activity: a PR that was handled before is not judged again for it alone (a PR never handled keeps waiting for its first look).
  const seen = before.seenUpdatedAt ? readUpdatedAt('pr', number) : undefined
  updateState((s) => applyLedger(s, name, { ...carryOver(s.items[name] ?? {}, from, to, filesOk, mainSha), ...(seen ? { seenUpdatedAt: seen } : {}) }))
  return { pr: number, from, to, files, verdict, approval }
}

/** Rules 4 to 8: merges main into every open conflicting PR of a trusted author but a Claude bump, 5 per run at most, and prints what it did. */
function conflicts(args) {
  const doneAt = isoArg(option(args, '--run') ?? fail('conflicts needs --run <doneAt>'), '--run')
  const rows = JSON.parse(gh(['pr', 'list', '--state', 'open', '--limit', String(SCAN_LIMIT), '--json', CONFLICT_PR_FIELDS]))
  // Main as it is now says whether a PR the watch merged before is worth another merge; nothing is written before this.
  let mainSha
  try {
    runOrThrow('git', [...SAFE_GIT, 'fetch', '--quiet', 'origin', `+refs/heads/main:${MAIN}`])
    mainSha = runOrThrow('git', ['rev-parse', MAIN]).trim()
  } catch (e) {
    fail(`could not fetch main: ${String(e.message).slice(0, 200)}`)
  }
  const trust = new Map()
  const { candidates, skipped } = conflictCandidates(rows, readState(), (login) => login === BUMP_BOT || trustedAuthor(login, trust), mainSha)
  const merged = []
  const refused = []
  const waiting = []
  for (const number of candidates) {
    if (mergeRunsLeft(readState(), doneAt) === 0) {
      waiting.push(number)
      continue
    }
    const result = conflictMerge(rows.find((r) => r.number === number), doneAt)
    if (result.merged) merged.push(result.merged)
    else refused.push(result.refused)
  }
  // A conflict question of a PR that conflicts no longer (resolved by its author, or merged just now) goes, a skipped one too. While GitHub answers
  // UNKNOWN it stays (decision 2714): cleared then, the next run would take it for a new question. Another need of the PR is not touched (slice 250).
  const dirty = new Set(rows.filter((r) => r.mergeStateStatus === 'DIRTY' || r.mergeStateStatus === 'UNKNOWN').map((r) => r.number))
  for (const m of merged) dirty.delete(m.pr)
  const cleared = Object.entries(readState().items)
    .filter(([name, e]) => /^pr-[1-9][0-9]{0,6}$/.test(name) && e.conflict && !dirty.has(Number(name.slice(3))))
    .map(([name]) => name)
  if (cleared.length > 0) updateState((s) => cleared.reduce((acc, name) => clearConflict(acc, name), s))
  process.stdout.write(JSON.stringify({ merged, refused, waiting, skipped, cleared: cleared.map((n) => Number(n.slice(3))) }) + '\n')
}

const [command, sub, ...rest] = process.argv.slice(2)
const all = process.argv.slice(3)

switch (command) {
  case 'scan':
    scan()
    break
  case 'trust-check':
    trustCheck()
    break
  case 'main-failures':
    mainFailures(process.argv.slice(3))
    break
  case 'ci':
    if (sub === 'release') ciRelease(rest)
    else if (sub === 'rerun') ciRerun(rest)
    else fail('ci release pr-<n> | ci rerun pr-<n> --workflow <ci.yml|ci-x64.yml>')
    break
  case 'merge':
    if (sub === 'auto') mergeAuto()
    else if (sub === 'check') mergeCheck(rest)
    else fail('merge auto | merge check pr-<n>')
    break
  case 'conflicts':
    conflicts(process.argv.slice(3))
    break
  case 'needs-you':
    needsYou(process.argv.slice(3))
    break
  case 'approve':
    if (sub === 'check') approveCheck(rest)
    else fail('approve check pr-<n>')
    break
  case 'item':
    if (sub === 'archive-verdict') archiveVerdict(rest)
    else fail('item archive-verdict <name> --run <doneAt>')
    break
  case 'fix':
    if (sub === 'start') fixStart(rest)
    else if (sub === 'diff') fixDiff(rest)
    else if (sub === 'push') fixPush(rest)
    else if (sub === 'reset') fixReset(rest)
    else if (sub === 'block') fixBlock(rest)
    else fail('fix start <item> --run <doneAt> | fix diff <item> | fix push <item> --sha256 <hex> | fix reset <item> | fix block <item>')
    break
  case 'stub':
    if (sub !== 'open') fail('stub open <item> --run <doneAt> --source <url>')
    stubOpen(rest)
    break
  case 'done': {
    const at = isoArg(option(all, '--at'), '--at') ?? fail('done needs --at <iso> (the scan doneAt)')
    if (!doneAtAllowed(at, new Date())) fail(`--at lies in the future: ${at}`)
    updateState((s) => ({ ...s, watermark: at }))
    process.stdout.write(`watermark ${at}\n`)
    break
  }
  case 'ledger': {
    const name = rest[0] ?? fail('ledger needs an item name')
    itemArg(name)
    if (sub === 'get') {
      process.stdout.write(JSON.stringify(readState().items[name] ?? null) + '\n')
    } else if (sub === 'set') {
      const patch = {}
      const verdict = option(rest, '--verdict')
      const fixPr = option(rest, '--fix-pr')
      const seen = isoArg(option(rest, '--seen'), '--seen')
      const note = option(rest, '--note')
      const slice = option(rest, '--slice')
      const loop = option(rest, '--loop')
      const judgedHead = option(rest, '--judged-head')
      if (judgedHead !== undefined && !SHA_RE.test(judgedHead)) fail(`--judged-head is not a 40 character commit id: ${judgedHead}`)
      if (judgedHead !== undefined) patch.judgedHead = judgedHead
      if (slice !== undefined && !/^[1-9][0-9]{0,3}[a-z]?$/.test(slice)) fail(`--slice is not a slice number: ${slice}`)
      if (loop !== undefined && !FOLLOW_UP_END.includes(loop)) fail(`--loop is one of ${FOLLOW_UP_END.join(', ')}`)
      if (slice !== undefined) patch.slice = slice
      if (loop !== undefined) patch.loop = loop
      if (verdict !== undefined) patch.verdict = verdict
      if (fixPr !== undefined) patch.fixPr = Number(fixPr) > 0 ? Number(fixPr) : fail(`--fix-pr is not a PR number: ${fixPr}`)
      if (seen !== undefined) patch.seenUpdatedAt = seen
      if (note !== undefined) patch.note = note
      const next = updateState((s) => applyLedger(s, name, patch))
      process.stdout.write(JSON.stringify(next.items[name]) + '\n')
    } else if (sub === 'forget-seen') {
      const next = updateState((st) => forgetSeen(st, name))
      process.stdout.write(JSON.stringify(next.items[name] ?? null) + '\n')
    } else if (sub === 'stuck') {
      if (!['pr', 'issue'].includes(itemArg(name).kind)) fail(`${name}: only a pr- or issue- item can be stuck`)
      const seen = isoArg(option(rest, '--seen'), '--seen') ?? fail('ledger stuck needs --seen <iso>')
      const next = updateState((st) => markStuck(st, name, seen))
      process.stdout.write(JSON.stringify(next.items[name]) + '\n')
    } else if (sub === 'needs') {
      const now = new Date().toISOString()
      if (rest.includes('--clear')) updateState((st) => setNeed(st, name, null, now))
      else {
        const kind = option(rest, '--kind') ?? fail(`ledger needs <name> needs --kind <${NEED_KINDS.join('|')}> and --text <text>, or --clear`)
        const text = option(rest, '--text') ?? fail('ledger needs <name> needs --text <1 to 200 characters>')
        try {
          updateState((st) => setNeed(st, name, { kind, text }, now))
        } catch (e) {
          fail(e.message)
        }
      }
      process.stdout.write(JSON.stringify(readState().items[name] ?? null) + '\n')
    } else if (sub === 'conflict') {
      const text = option(rest, '--text') ?? fail('ledger conflict pr-<n> needs --text <1 to 200 characters>')
      let news
      try {
        updateState((st) => {
          const result = setConflict(st, name, text, new Date().toISOString())
          news = result.news
          return result.state
        })
      } catch (e) {
        fail(e.message)
      }
      process.stdout.write(JSON.stringify({ news }) + '\n')
    } else if (sub === 'skip') {
      const next = updateState((st) => skipItem(st, name, new Date().toISOString()))
      process.stdout.write(JSON.stringify(next.items[name] ?? null) + '\n')
    } else fail('ledger get|set|forget-seen|stuck|needs|conflict|skip')
    break
  }
  case 'wt': {
    if (sub === 'list') {
      const names = existsSync(WT_DIR) ? readdirSync(WT_DIR) : []
      process.stdout.write(names.join('\n') + (names.length ? '\n' : ''))
      break
    }
    const name = rest[0] ?? fail(`wt ${sub ?? ''} needs an item name`)
    if (itemArg(name).kind === 'flake') fail(`${name}: not a checkout name (a flake- name is a ledger name only)`)
    if (sub === 'add') wtAdd(name, rest.slice(1))
    else if (sub === 'test' || sub === 'typecheck') {
      const co = checkout(name)
      stubHelper(co)
      const i = rest.indexOf('--')
      const args = sub === 'test' ? ['test', ...(i === -1 ? [] : ['--', ...rest.slice(i + 1)])] : ['run', 'typecheck']
      process.exit(contained(co, name, 'npm', args))
    } else if (sub === 'reset') {
      restore(checkout(name), name)
      process.stdout.write(`reset ${name}\n`)
    } else if (sub === 'rm') wtRm(name)
    else fail('wt add|test|typecheck|reset|rm|list')
    break
  }
  default:
    fail(
      'usage: scan | trust-check | done --at <iso> | ledger get|set|forget-seen|stuck|needs|conflict|skip <name> | needs-you [--item <k>] | ci release|rerun pr-<n> | merge auto|check | conflicts --run <doneAt> | approve check pr-<n> | item archive-verdict <name> --run <doneAt> | fix start|diff|push|reset|block <item> | main-failures --workflow <file.yml> | stub open <item> --run <doneAt> --source <url> | wt add|test|typecheck|reset|rm|list <name>'
    )
}

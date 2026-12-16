#!/usr/bin/env node
// GitHub watch CLI (tools/github-watch; skill .claude/skills/github-watch). The one command the watch's sessions run
// without a card for state and checkouts. It never writes to GitHub.
// A watch checkout (pr-, issue-, base-) is a minimal clone of its own: one commit of the branch and one of main, its
// git folder kept outside the checkout. Its code runs only inside a macOS sandbox (decision 2023), and the helper
// trusts nothing a checkout contains: its git commands name the git folder themselves, and its own path in the
// checkout holds a stub.
//   node scripts/github-watch.mjs scan                 open issues and PRs updated since the watermark, as JSON
//   node scripts/github-watch.mjs done --at <iso>      move the watermark (the scan's doneAt) after a finished run
//   node scripts/github-watch.mjs ledger get <name>
//   node scripts/github-watch.mjs ledger set <name> [--verdict <v>] [--fix-pr <n>] [--slice <NN>] [--loop <drafted|did-not-hold|closed>] [--seen <iso>] [--note <text>]
//   node scripts/github-watch.mjs wt add <name> [--no-install]   pr-<n> (collaborators and the bump bot only), issue-<n>, base-<n> (main, to compare with), stub-<n>
//   node scripts/github-watch.mjs wt test <name> [-- <vitest args>]   contained, 127.0.0.1 only
//   node scripts/github-watch.mjs wt typecheck <name>                 contained
//   node scripts/github-watch.mjs wt base-src <name>   main's code back, the branch's tests kept (V1 and the mutation)
//   node scripts/github-watch.mjs wt reset <name>      tracked files back to the branch as fetched; new files stay
//   node scripts/github-watch.mjs wt rm <name>
//   node scripts/github-watch.mjs wt list
// Exit codes: 2 wrong place to run from, 3 a PR whose code may not run here, 4 no sandbox on this platform,
// 5 a folder of the watch is not what the helper made (a link, or moved).
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, rmdirSync, writeFileSync } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { delimiter, dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  BUMP_BOT,
  FOLLOW_UP_END,
  HELPER_PATH,
  HELPER_STUB,
  SCAN_LIMIT,
  applyLedger,
  baseSourcePlan,
  containedEnv,
  doneAtAllowed,
  emptyState,
  followUps,
  isWorktreeCopy,
  parseItemName,
  parseState,
  sandboxProfile,
  scanDoneAt,
  scanSince,
  selectItems
} from './lib/githubWatch.mjs'

const ROOT = resolve(process.env.CLAUNES_WATCH_ROOT || join(dirname(fileURLToPath(import.meta.url)), '..'))
const GH = process.env.CLAUNES_WATCH_GH || 'gh'
const WATCH_DIR = join(ROOT, '.claunes-watch')
const STATE_FILE = join(WATCH_DIR, 'state.json')
const LOCK_DIR = join(WATCH_DIR, 'state.lock')
const WT_DIR = join(WATCH_DIR, 'wt')
const GIT_DIRS = join(WATCH_DIR, 'git')
const CACHE_DIR = join(WATCH_DIR, 'cache')
// Short on purpose: unix socket paths under TMPDIR must stay below 104 characters.
const SCRATCH_BASE = process.env.CLAUNES_WATCH_SCRATCH || `/private/tmp/ghwatch-${userInfo().uid}`
// Git commands the helper runs on a checkout never take hooks or a file-system monitor from anywhere.
const SAFE_GIT = ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null']

function fail(message, code = 1) {
  process.stderr.write(`github-watch: ${message}\n`)
  process.exit(code)
}

if (isWorktreeCopy(ROOT)) fail(`refusing to run from a watch worktree (${ROOT}); run the repo's own copy`, 2)
if (!existsSync(join(ROOT, '.git'))) fail(`not a git checkout: ${ROOT}`, 2)

function run(file, args, opts = {}) {
  try {
    return execFileSync(file, args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts })
  } catch (e) {
    const detail = String(e.stderr || e.message || '').trim().split('\n').slice(-3).join(' | ')
    return fail(`${file} ${args.slice(0, 3).join(' ')} failed: ${detail}`)
  }
}

// A fake gh for the tests is a Node script (it must also start on Windows).
function gh(args) {
  return GH.endsWith('.mjs') ? run(process.execPath, [GH, ...args]) : run(GH, args)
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

// People who can push to this repo; with the bump bot, the only authors whose PR code runs here (contained).
function trustedLogins() {
  const nwo = gh(['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner']).trim()
  return gh(['api', `repos/${nwo}/collaborators`, '--paginate', '--jq', '.[] | select(.permissions.push) | .login'])
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
}

function scan() {
  const startedAt = new Date().toISOString()
  const state = readState()
  const since = scanSince(state, new Date(startedAt))
  const base = ['--state', 'open', '--search', `updated:>${since} sort:updated-asc`, '--limit', String(SCAN_LIMIT)]
  const issues = JSON.parse(gh(['issue', 'list', ...base, '--json', 'number,title,url,author,updatedAt']))
  const prs = JSON.parse(gh(['pr', 'list', ...base, '--json', 'number,title,url,author,updatedAt,isDraft']))
  const self = gh(['api', 'user', '--jq', '.login']).trim()
  const { items, skipped } = selectItems({ issues, prs, state: { ...state, watermark: since }, self, trusted: trustedLogins() })
  const { doneAt, truncated } = scanDoneAt(startedAt, [issues, prs])
  process.stdout.write(JSON.stringify({ startedAt, since, doneAt, truncated, items, skipped, followUps: followUps(state) }, null, 2) + '\n')
}

function itemArg(name) {
  try {
    return parseItemName(name)
  } catch (e) {
    return fail(e.message)
  }
}

/** The checked folders of an existing watch checkout (not a stub): the checkout and its git folder. */
function checkout(name) {
  const { kind } = itemArg(name)
  if (kind === 'stub') fail(`${name} is a stub worktree for a spec file; no code runs there`)
  if (!lstatOrNull(join(WT_DIR, name))) fail(`no checkout ${name}; run: wt add ${name}`)
  return { dir: checkedDir(watchDir('wt'), name), gitDir: checkedDir(watchDir('git'), name) }
}

/** Git on a watch checkout: the git folder is named here, never taken from the checkout's own `.git`. */
function gitW(co, args) {
  return run('git', [...SAFE_GIT, `--git-dir=${co.gitDir}`, `--work-tree=${co.dir}`, ...args], { cwd: co.dir })
}

/** Puts the stub at the helper's own path in a checkout, so that path never holds code a session could start by mistake. */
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

/** Runs a command of a checkout inside the sandbox. `network` only for an install. Returns the exit code. */
function contained(name, cmd, args, { network }) {
  if (process.platform !== 'darwin') fail('worktree code runs only on macOS (sandbox-exec); nothing was run', 4)
  const co = checkout(name)
  stubHelper(co)
  const scratch = ownDir(scratchBase(), name, 0o700)
  for (const d of ['home', 't', 'claunes', 'gh', 'npm-logs']) ownDir(scratch, d, 0o700)
  const cache = watchDir('cache')
  for (const d of ['npm', 'gyp', 'electron']) ownDir(cache, d)
  const gitconfig = join(scratch, 'home', '.gitconfig')
  const gst = lstatOrNull(gitconfig)
  if (gst && !gst.isFile()) fail(`${gitconfig} is not a plain file; refusing to go on`, 5)
  // 'wx' never writes through a link.
  if (!gst) writeFileSync(gitconfig, '[user]\n\tname = claunes-watch\n\temail = claunes-watch@localhost\n[init]\n\tdefaultBranch = main\n', { flag: 'wx' })
  const node = realpathSync(which('node'))
  const npm = which('npm')
  const profile = sandboxProfile({
    worktree: co.dir,
    gitDir: co.gitDir,
    scratch,
    cache,
    home: realpathSync(homedir()),
    readDirs: [dirname(dirname(node)), dirname(dirname(realpathSync(npm)))],
    network
  })
  const env = containedEnv({
    pathDirs: [dirname(which('node')), dirname(npm), dirname(which('git')), '/usr/bin', '/bin', '/usr/sbin', '/sbin'],
    scratch,
    cache,
    lang: process.env.LANG
  })
  const r = spawnSync('/usr/bin/sandbox-exec', ['-p', profile, cmd, ...args], { cwd: co.dir, stdio: 'inherit', env })
  if (r.error) fail(`sandbox-exec failed to start: ${r.error.message}`)
  return r.status ?? 1
}

function wtAdd(name, args) {
  const { kind, number } = itemArg(name)
  const wtRoot = watchDir('wt')
  const dir = join(wtRoot, name)
  if (kind === 'stub') {
    git(['worktree', 'prune'])
    if (lstatOrNull(dir)) fail(`worktree ${name} exists; wt rm ${name} first`)
    git(['fetch', '--quiet', 'origin', 'main'])
    git(['worktree', 'add', '--quiet', '-B', `docs/slice-stub-issue-${number}`, dir, 'origin/main'])
    process.stdout.write(`${dir}\n`)
    return
  }
  const gitRoot = watchDir('git')
  const gitDir = join(gitRoot, name)
  if (lstatOrNull(dir) || lstatOrNull(gitDir)) fail(`checkout ${name} exists; wt rm ${name} first`)
  const headRef = `refs/claunes-watch/${name}-head`
  const baseRef = `refs/claunes-watch/${name}-base`
  git(['fetch', '--quiet', 'origin', 'main'])
  if (kind === 'pr') {
    const pr = JSON.parse(gh(['pr', 'view', String(number), '--json', 'author,state']))
    const author = pr.author?.login ?? ''
    if (pr.state !== 'OPEN') fail(`PR #${number} is ${String(pr.state).toLowerCase()}, not open: nothing to verify`, 3)
    const trusted = new Set([...trustedLogins(), BUMP_BOT])
    if (!trusted.has(author)) fail(`PR #${number} is by ${author || 'unknown'}, not a collaborator or the bump bot: its code is not run here (CI only)`, 3)
    git(['fetch', '--quiet', '--force', 'origin', `pull/${number}/head:${headRef}`])
    git(['update-ref', baseRef, git(['merge-base', 'origin/main', headRef]).trim()])
  } else {
    git(['update-ref', headRef, 'origin/main'])
    git(['update-ref', baseRef, 'origin/main'])
  }
  // A clone of its own with just those two commits: the checkout's code never sees the repo's git folder.
  const source = pathToFileURL(realpathSync(git(['rev-parse', '--path-format=absolute', '--git-common-dir']).trim())).href
  run('git', ['init', '--quiet', `--separate-git-dir=${gitDir}`, dir])
  const co = { dir: checkedDir(wtRoot, name), gitDir: checkedDir(gitRoot, name) }
  gitW(co, ['fetch', '--quiet', '--depth', '1', source, `+${headRef}:refs/watch/head`, `+${baseRef}:refs/watch/base`])
  gitW(co, ['checkout', '--quiet', '--detach', 'refs/watch/head'])
  stubHelper(co)
  process.stdout.write(`${dir}\n`)
  if (args.includes('--no-install')) return
  const ci = contained(name, 'npm', ['ci', '--no-audit', '--no-fund'], { network: true })
  if (ci !== 0) process.exit(ci)
  // Electron fetches its binary on first use; do it now, while the network is open, so the tests can run without it.
  if (existsSync(join(dir, 'node_modules/electron/install.js'))) process.exit(contained(name, 'node', ['node_modules/electron/install.js'], { network: true }))
}

function wtBaseSrc(name) {
  const co = checkout(name)
  const plan = baseSourcePlan(gitW(co, ['diff', '--name-status', '-z', '-M', 'refs/watch/base', 'refs/watch/head']))
  if (plan.restore.length) gitW(co, ['checkout', 'refs/watch/base', '--', ...plan.restore])
  for (const p of plan.remove) {
    const abs = resolve(co.dir, p)
    if (relative(co.dir, abs).startsWith('..')) fail(`path escapes the checkout: ${p}`, 5)
    if (!lstatOrNull(abs)) continue
    // The folder that holds it must really lie inside the checkout: a link put in its place would move the delete elsewhere.
    const parent = realpathSync(dirname(abs))
    if (parent !== co.dir && !parent.startsWith(co.dir + sep)) fail(`${p} is reached through a link out of the checkout; refusing to remove it`, 5)
    rmSync(abs, { force: true })
  }
  stubHelper(co)
  process.stdout.write(JSON.stringify(plan, null, 2) + '\n')
}

function wtRm(name) {
  const { kind } = itemArg(name)
  if (kind === 'stub') {
    const dir = join(WT_DIR, name)
    if (lstatOrNull(dir)) git(['worktree', 'remove', '--force', dir])
    git(['worktree', 'prune'])
  } else {
    // rmSync removes a link itself, never what it points to; no git command runs on what the checkout holds.
    for (const path of [join(WT_DIR, name), join(GIT_DIRS, name), join(SCRATCH_BASE, name)]) rmSync(path, { recursive: true, force: true })
    for (const ref of [`refs/claunes-watch/${name}-head`, `refs/claunes-watch/${name}-base`]) spawnSync('git', ['update-ref', '-d', ref], { cwd: ROOT })
  }
  process.stdout.write(`removed ${name}\n`)
}

const [command, sub, ...rest] = process.argv.slice(2)
const all = process.argv.slice(3)

switch (command) {
  case 'scan':
    scan()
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
    } else fail('ledger get|set')
    break
  }
  case 'wt': {
    if (sub === 'list') {
      const names = existsSync(WT_DIR) ? readdirSync(WT_DIR) : []
      process.stdout.write(names.join('\n') + (names.length ? '\n' : ''))
      break
    }
    const name = rest[0] ?? fail(`wt ${sub ?? ''} needs an item name`)
    itemArg(name)
    if (sub === 'add') wtAdd(name, rest.slice(1))
    else if (sub === 'test') {
      const i = rest.indexOf('--')
      process.exit(contained(name, 'npm', ['test', ...(i === -1 ? [] : ['--', ...rest.slice(i + 1)])], { network: false }))
    } else if (sub === 'typecheck') process.exit(contained(name, 'npm', ['run', 'typecheck'], { network: false }))
    else if (sub === 'base-src') wtBaseSrc(name)
    else if (sub === 'reset') {
      const co = checkout(name)
      gitW(co, ['reset', '--quiet', '--hard', 'refs/watch/head'])
      stubHelper(co)
      process.stdout.write(`reset ${name}\n`)
    } else if (sub === 'rm') wtRm(name)
    else fail('wt add|test|typecheck|base-src|reset|rm|list')
    break
  }
  default:
    fail('usage: scan | done --at <iso> | ledger get|set <name> | wt add|test|typecheck|base-src|reset|rm|list <name>')
}

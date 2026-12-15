#!/usr/bin/env node
// GitHub watch CLI (tools/github-watch; skill .claude/skills/github-watch). The one command the watch's sessions run
// without a card for state and worktrees. It never writes to GitHub. Code from a worktree (a PR, or main plus what a
// session wrote there) runs only inside a macOS sandbox (decision 2023): its own environment, scratch HOME and
// CLAUNES_HOME, no read of the real home, no keychain, writes only in the worktree and its scratch folder.
//   node scripts/github-watch.mjs scan                 open issues and PRs updated since the watermark, as JSON
//   node scripts/github-watch.mjs done --at <iso>      move the watermark (the scan's doneAt) after a finished run
//   node scripts/github-watch.mjs ledger get <name>
//   node scripts/github-watch.mjs ledger set <name> [--verdict <v>] [--fix-pr <n>] [--slice <NN>] [--seen <iso>] [--note <text>]
//   node scripts/github-watch.mjs wt add <name> [--no-install]   pr-<n> (collaborators and the bump bot only), issue-<n>, stub-<n>, base-<n> (main, to compare with)
//   node scripts/github-watch.mjs wt test <name> [-- <vitest args>]   contained, network of this Mac only
//   node scripts/github-watch.mjs wt typecheck <name>                 contained
//   node scripts/github-watch.mjs wt base-src <name>   main's code back, the branch's tests kept (V1 and the mutation)
//   node scripts/github-watch.mjs wt reset <name>      tracked files back to the branch as fetched; new files stay
//   node scripts/github-watch.mjs wt rm <name>
//   node scripts/github-watch.mjs wt list
// Exit codes: 2 wrong place to run from, 3 a PR whose code may not run here, 4 no sandbox on this platform.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, rmdirSync, writeFileSync } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { delimiter, dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  BUMP_BOT,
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
const CACHE_DIR = join(WATCH_DIR, 'cache')
// Short on purpose: unix socket paths under TMPDIR must stay below 104 characters.
const SCRATCH_BASE = process.env.CLAUNES_WATCH_SCRATCH || `/private/tmp/ghwatch-${userInfo().uid}`
// Git commands the helper itself runs in a worktree never take hooks or a file-system monitor from anywhere.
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
    fail(`${file} ${args.slice(0, 3).join(' ')} failed: ${detail}`)
  }
}

// A fake gh for the tests is a Node script (it must also start on Windows).
function gh(args) {
  return GH.endsWith('.mjs') ? run(process.execPath, [GH, ...args]) : run(GH, args)
}

function git(args) {
  return run('git', args)
}

function gitIn(dir, args) {
  return run('git', [...SAFE_GIT, '-C', dir, ...args])
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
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

function wtPath(name) {
  parseItemName(name)
  const dir = join(WT_DIR, name)
  const rel = relative(WT_DIR, dir)
  if (rel.startsWith('..') || rel.includes(sep)) fail(`bad worktree path for ${name}`)
  return dir
}

function needWorktree(name) {
  const dir = wtPath(name)
  if (!existsSync(dir)) fail(`no worktree ${name}; run: wt add ${name}`)
  return dir
}

function which(name) {
  for (const d of String(process.env.PATH || '').split(delimiter)) {
    if (d && existsSync(join(d, name))) return join(d, name)
  }
  return fail(`${name} is not on PATH`)
}

/** Runs a command of a worktree inside the sandbox. `network` only for an install. Returns the exit code. */
function contained(name, cmd, args, { network }) {
  if (process.platform !== 'darwin') fail('worktree code runs only on macOS (sandbox-exec); nothing was run', 4)
  const worktree = realpathSync(needWorktree(name))
  const scratch = join(SCRATCH_BASE, name)
  for (const d of ['home', 't', 'claunes', 'gh']) mkdirSync(join(scratch, d), { recursive: true, mode: 0o700 })
  for (const d of ['npm', 'gyp', 'electron']) mkdirSync(join(CACHE_DIR, d), { recursive: true })
  const gitconfig = join(scratch, 'home', '.gitconfig')
  if (!existsSync(gitconfig)) writeFileSync(gitconfig, '[user]\n\tname = claunes-watch\n\temail = claunes-watch@localhost\n[init]\n\tdefaultBranch = main\n')
  const scratchReal = realpathSync(scratch)
  const cacheReal = realpathSync(CACHE_DIR)
  const node = realpathSync(which('node'))
  const npm = which('npm')
  const gitCommon = realpathSync(git(['rev-parse', '--path-format=absolute', '--git-common-dir']).trim())
  const profile = sandboxProfile({
    worktree,
    scratch: scratchReal,
    cache: cacheReal,
    gitCommon,
    home: realpathSync(homedir()),
    readDirs: [dirname(dirname(node)), dirname(dirname(realpathSync(npm)))],
    network
  })
  const env = containedEnv({
    pathDirs: [dirname(which('node')), dirname(npm), dirname(which('git')), '/usr/bin', '/bin', '/usr/sbin', '/sbin'],
    scratch: scratchReal,
    cache: cacheReal,
    lang: process.env.LANG
  })
  const r = spawnSync('/usr/bin/sandbox-exec', ['-p', profile, cmd, ...args], { cwd: worktree, stdio: 'inherit', env })
  if (r.error) fail(`sandbox-exec failed to start: ${r.error.message}`)
  return r.status ?? 1
}

function wtAdd(name, args) {
  const { kind, number } = parseItemName(name)
  const dir = wtPath(name)
  git(['worktree', 'prune'])
  if (existsSync(dir)) fail(`worktree ${name} exists; wt rm ${name} first`)
  mkdirSync(WT_DIR, { recursive: true })
  if (kind === 'pr') {
    const pr = JSON.parse(gh(['pr', 'view', String(number), '--json', 'author,state']))
    const author = pr.author?.login ?? ''
    if (pr.state !== 'OPEN') fail(`PR #${number} is ${String(pr.state).toLowerCase()}, not open: nothing to verify`, 3)
    const trusted = new Set([...trustedLogins(), BUMP_BOT])
    if (!trusted.has(author)) fail(`PR #${number} is by ${author || 'unknown'}, not a collaborator or the bump bot: its code is not run here (CI only)`, 3)
    git(['fetch', '--quiet', '--force', 'origin', `pull/${number}/head:refs/claunes-watch/pr-${number}`])
    git(['worktree', 'add', '--quiet', '--detach', dir, `refs/claunes-watch/pr-${number}`])
  } else {
    git(['fetch', '--quiet', 'origin', 'main'])
    if (kind !== 'stub') git(['worktree', 'add', '--quiet', '--detach', dir, 'origin/main'])
    else git(['worktree', 'add', '--quiet', '-B', `docs/slice-stub-issue-${number}`, dir, 'origin/main'])
  }
  process.stdout.write(`${dir}\n`)
  if (kind === 'stub' || args.includes('--no-install')) return
  const ci = contained(name, 'npm', ['ci', '--no-audit', '--no-fund'], { network: true })
  if (ci !== 0) process.exit(ci)
  // Electron fetches its binary on first use; do it now, while the network is open, so the tests can run without it.
  if (existsSync(join(dir, 'node_modules/electron/install.js'))) process.exit(contained(name, 'node', ['node_modules/electron/install.js'], { network: true }))
}

function wtBaseSrc(name) {
  const dir = needWorktree(name)
  const base = gitIn(dir, ['merge-base', 'origin/main', 'HEAD']).trim()
  const plan = baseSourcePlan(gitIn(dir, ['diff', '--name-status', '-z', '-M', base, 'HEAD']))
  if (plan.restore.length) gitIn(dir, ['checkout', base, '--', ...plan.restore])
  for (const p of plan.remove) {
    const abs = resolve(dir, p)
    if (relative(dir, abs).startsWith('..')) fail(`path escapes the worktree: ${p}`)
    rmSync(abs, { force: true })
  }
  process.stdout.write(JSON.stringify({ base, ...plan }, null, 2) + '\n')
}

function wtRm(name) {
  const { kind, number } = parseItemName(name)
  const dir = wtPath(name)
  if (existsSync(dir)) git(['worktree', 'remove', '--force', dir])
  git(['worktree', 'prune'])
  rmSync(join(SCRATCH_BASE, name), { recursive: true, force: true })
  if (kind === 'pr') spawnSync('git', ['update-ref', '-d', `refs/claunes-watch/pr-${number}`], { cwd: ROOT })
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
    try {
      parseItemName(name)
    } catch (e) {
      fail(e.message)
    }
    if (sub === 'get') {
      process.stdout.write(JSON.stringify(readState().items[name] ?? null) + '\n')
    } else if (sub === 'set') {
      const patch = {}
      const verdict = option(rest, '--verdict')
      const fixPr = option(rest, '--fix-pr')
      const seen = isoArg(option(rest, '--seen'), '--seen')
      const note = option(rest, '--note')
      const slice = option(rest, '--slice')
      if (slice !== undefined && !/^[1-9][0-9]{0,3}[a-z]?$/.test(slice)) fail(`--slice is not a slice number: ${slice}`)
      if (slice !== undefined) patch.slice = slice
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
    try {
      parseItemName(name)
    } catch (e) {
      fail(e.message)
    }
    if (sub === 'add') wtAdd(name, rest.slice(1))
    else if (sub === 'test') {
      const i = rest.indexOf('--')
      process.exit(contained(name, 'npm', ['test', ...(i === -1 ? [] : ['--', ...rest.slice(i + 1)])], { network: false }))
    } else if (sub === 'typecheck') process.exit(contained(name, 'npm', ['run', 'typecheck'], { network: false }))
    else if (sub === 'base-src') wtBaseSrc(name)
    else if (sub === 'reset') {
      gitIn(needWorktree(name), ['reset', '--quiet', '--hard', 'HEAD'])
      process.stdout.write(`reset ${name}\n`)
    } else if (sub === 'rm') wtRm(name)
    else fail('wt add|test|typecheck|base-src|reset|rm|list')
    break
  }
  default:
    fail('usage: scan | done --at <iso> | ledger get|set <name> | wt add|test|typecheck|base-src|reset|rm|list <name>')
}

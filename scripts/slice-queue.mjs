#!/usr/bin/env node
// Slice queue CLI (slice 26a). Reads docs/slices/*.md frontmatter and STATUS.md; only `reserve` writes, and only into its registry.
//   node scripts/slice-queue.mjs validate [--dir <slicesDir>] [--claims <file>]
//   node scripts/slice-queue.mjs next [--slice N] [--parallel N] [--running id,id] [--dir <slicesDir>] [--claims <file>] [--json] [--today YYYY-MM-DD]
//   node scripts/slice-queue.mjs reserve "<title>" [--dir <slicesDir>] [--registry <dir>]
//   node scripts/slice-queue.mjs claim <id> --branch <branch> [--who <who>] [--today YYYY-MM-DD] [--repo <dir>]
//   node scripts/slice-queue.mjs release <id> [--blocked "<why>"] [--force] [--who <who>] [--repo <dir>]
//   node scripts/slice-queue.mjs unblock <id> [--who <who>] [--repo <dir>]
//   node scripts/slice-queue.mjs claims-init [--repo <dir>]
// claim, release, unblock and claims-init (slice 181) write claims.md on the branch slice-claims of origin, never main; the push is the lock.
import { spawnSync, execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { hostname } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  claimInClaims,
  claimsFromStatus,
  loadRepo,
  nextParts,
  parseFrontmatter,
  releaseInClaims,
  renderClaims,
  reserveNumber,
  resolveRowId,
  unblockInClaims,
  validate
} from './lib/sliceQueue.mjs'

const USAGE = `usage: node scripts/slice-queue.mjs validate [--dir <slicesDir>] [--claims <file>]
       node scripts/slice-queue.mjs next [--slice N] [--parallel N] [--running id,id] [--dir <slicesDir>] [--claims <file>] [--json] [--today YYYY-MM-DD]
       node scripts/slice-queue.mjs reserve "<title>" [--dir <slicesDir>] [--registry <dir>]
       node scripts/slice-queue.mjs claim <id> --branch <branch> [--who <who>] [--today YYYY-MM-DD] [--repo <dir>]
       node scripts/slice-queue.mjs release <id> [--blocked "<why>"] [--force] [--who <who>] [--repo <dir>]
       node scripts/slice-queue.mjs unblock <id> [--who <who>] [--repo <dir>]
       node scripts/slice-queue.mjs claims-init [--repo <dir>]
`

function usage(message) {
  if (message) process.stderr.write(`${message}\n`)
  process.stderr.write(USAGE)
  process.exit(64)
}

const COMMANDS = ['validate', 'next', 'reserve', 'claim', 'release', 'unblock', 'claims-init']
const [command, ...args] = process.argv.slice(2)
if (!COMMANDS.includes(command ?? '')) usage(command ? `unknown command: ${command}` : undefined)

// reserve takes a title, claim, release and unblock a part id: the first argument when it is not an option.
const positional = command === 'reserve' || command === 'claim' || command === 'release' || command === 'unblock'
const firstArg = positional && args[0] && !args[0].startsWith('--') ? args[0].trim() : ''
if (positional && !firstArg) usage(command === 'reserve' ? 'reserve needs a title' : `${command} needs a part id`)
const title = command === 'reserve' ? firstArg : ''
const partId = command === 'claim' || command === 'release' || command === 'unblock' ? firstArg : ''
const rest = positional ? args.slice(1) : args

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const defaultDir = join(repoRoot, 'docs/slices')
let dir = defaultDir
let dirGiven = false
let claimsFile = ''
let registry = ''
let parallel = 1
let slice = ''
let running = []
let json = false
let branch = ''
let who = ''
let today = ''
let blocked
let force = false
let repoDir = repoRoot
const ALLOWED = {
  validate: ['--dir', '--claims'],
  next: ['--dir', '--claims', '--slice', '--parallel', '--running', '--json', '--today'],
  reserve: ['--dir', '--registry'],
  claim: ['--branch', '--who', '--today', '--repo'],
  release: ['--blocked', '--force', '--who', '--repo'],
  unblock: ['--who', '--repo'],
  'claims-init': ['--repo']
}
const allowed = ALLOWED[command]
for (let i = 0; i < rest.length; i++) {
  const opt = rest[i]
  if (!allowed.includes(opt)) usage(`unknown option: ${opt}`)
  if (opt === '--json') {
    json = true
    continue
  }
  if (opt === '--force') {
    force = true
    continue
  }
  const value = rest[++i]
  if (value === undefined || (value.startsWith('--') && opt !== '--blocked')) usage(`missing value for ${opt}`)
  if (opt === '--dir') {
    dir = resolve(value)
    dirGiven = true
  } else if (opt === '--claims') claimsFile = resolve(value)
  else if (opt === '--registry') registry = resolve(value)
  else if (opt === '--running') running = value.split(',').map((s) => s.trim()).filter(Boolean)
  else if (opt === '--branch') branch = value
  else if (opt === '--who') who = value
  else if (opt === '--blocked') blocked = value
  else if (opt === '--repo') repoDir = resolve(value)
  else if (opt === '--slice') {
    if (!/^\d{2,3}$/.test(value)) usage(`--slice needs a slice number, got: ${value}`)
    slice = value
  } else if (opt === '--today') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) usage(`--today needs YYYY-MM-DD, got: ${value}`)
    today = value
  } else {
    if (!/^-?\d+$/.test(value)) usage(`--parallel needs a whole number, got: ${value}`)
    parallel = Number(value)
  }
}
if (command === 'claim' && !branch) usage('claim needs --branch')
// The claim line is `in progress (since D, <who>, branch <branch>)` inside a table cell: these characters would break it.
const badWho = (v) => /[,)|\r\n]/.test(v)
if (who && badWho(who)) usage(`invalid --who: ${who}`)
if (branch && /[)|\s]/.test(branch)) usage(`invalid --branch: ${branch}`)
if (blocked !== undefined && /[|\r\n]/.test(blocked)) usage(`invalid --blocked: ${blocked}`)

const git = (...gitArgs) => execFileSync('git', gitArgs, { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })

/** Spec file names on a ref; a ref this clone does not have counts as empty. */
function namesOn(ref) {
  try {
    return git('ls-tree', '--name-only', ref, 'docs/slices/').split('\n').map((p) => basename(p))
  } catch {
    return []
  }
}

if (command === 'reserve') {
  try {
    // The git common dir is one folder for the main checkout and all its worktrees, and git never tracks it.
    const registryDir = registry || join(resolve(repoRoot, git('rev-parse', '--git-common-dir').trim()), 'claunes-slice-numbers')
    const otherNames = dir === defaultDir ? ['refs/heads/main', 'refs/remotes/origin/main'].flatMap(namesOn) : []
    process.stdout.write(`${reserveNumber({ slicesDir: dir, registryDir, title, otherNames })}\n`)
    process.exit(0)
  } catch (e) {
    process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`)
    process.exit(1)
  }
}

/** Run git in `cwd`; returns { ok, out, err } and never throws. `input` goes to stdin. */
function gitIn(cwd, input, ...gitArgs) {
  const r = spawnSync('git', gitArgs, { cwd, encoding: 'utf8', input })
  return { ok: r.status === 0, out: r.stdout ?? '', err: (r.stderr ?? '').trim() }
}

/** <git user.name>@<short host>; null when git has no user.name. */
function defaultWho(cwd) {
  const name = gitIn(cwd, undefined, 'config', 'user.name').out.trim()
  return name ? `${name}@${hostname().split('.')[0]}` : null
}

const STATUS_PATH = 'docs/slices/STATUS.md'
const CLAIMS_PATH = 'claims.md'
const CLAIMS_REF = 'refs/heads/slice-claims'
const NO_BRANCH_WRITE = 'claims: origin/slice-claims not found; run node scripts/slice-queue.mjs claims-init'
const NO_BRANCH_READ = 'claims: origin/slice-claims not found; run git fetch origin, or pass --claims <file>'

/**
 * One commit with claims.md as its only file, made without a worktree: the text becomes a blob, the blob a tree, the tree a commit.
 * `parent` null makes a root commit. Returns the commit sha, or { error }.
 */
function commitClaims(cwd, markdown, parent, message) {
  const blob = gitIn(cwd, markdown, 'hash-object', '-w', '--stdin')
  if (!blob.ok) return { error: `git hash-object failed: ${blob.err}` }
  const tree = gitIn(cwd, `100644 blob ${blob.out.trim()}\t${CLAIMS_PATH}\n`, 'mktree')
  if (!tree.ok) return { error: `git mktree failed: ${tree.err}` }
  const commit = gitIn(cwd, undefined, 'commit-tree', tree.out.trim(), ...(parent ? ['-p', parent] : []), '-m', message)
  if (!commit.ok) return { error: `git commit failed: ${commit.err}` }
  return { sha: commit.out.trim() }
}

/**
 * Change claims.md on origin/slice-claims with one commit: fetch, decide on the fetched texts, commit without a worktree, plain push;
 * a rejected push starts again (3 tries). `decide(claims, status, specs)` returns { stop } to end, or { markdown, message, stdout }.
 */
function changeClaims(decide) {
  let lastError = ''
  for (let attempt = 1; attempt <= 3; attempt++) {
    const fetched = gitIn(repoDir, undefined, 'fetch', 'origin')
    if (!fetched.ok) return fail(`git fetch origin failed: ${fetched.err}`)
    const main = gitIn(repoDir, undefined, 'rev-parse', '--verify', '--quiet', 'refs/remotes/origin/main')
    if (!main.ok) return fail('origin/main not found')
    const branchSha = gitIn(repoDir, undefined, 'rev-parse', '--verify', '--quiet', 'refs/remotes/origin/slice-claims')
    if (!branchSha.ok) return fail(NO_BRANCH_WRITE)
    const base = main.out.trim()
    const parent = branchSha.out.trim()
    const status = gitIn(repoDir, undefined, 'show', `${base}:${STATUS_PATH}`)
    if (!status.ok) return fail(`${STATUS_PATH} not found on origin/main: ${status.err}`)
    const claims = gitIn(repoDir, undefined, 'show', `${parent}:${CLAIMS_PATH}`)
    if (!claims.ok) return fail(`${CLAIMS_PATH} not found on origin/slice-claims: ${claims.err}`)
    let decision
    try {
      decision = decide(claims.out, status.out, specsOn(base))
    } catch (e) {
      // renderClaims throws on a hand-made claims.md with a duplicate part id: a clean exit 1, no push.
      return fail(e instanceof Error ? e.message : String(e))
    }
    if (decision.stop) return decision.stop
    // Same claim again on the same day: nothing to commit, the claim already holds.
    if (decision.markdown === claims.out) return { code: 0, stdout: decision.stdout }
    const made = commitClaims(repoDir, decision.markdown, parent, decision.message)
    if (made.error) return fail(made.error)
    const pushed = gitIn(repoDir, undefined, 'push', '--no-follow-tags', 'origin', `${made.sha}:${CLAIMS_REF}`)
    if (pushed.ok) return { code: 0, stdout: decision.stdout }
    lastError = pushed.err
  }
  return fail(`push rejected 3 times${lastError ? `: ${lastError}` : ''}`)
}

/** The specs (frontmatter) of docs/slices on a commit of this repo, read with git show; files without valid frontmatter are skipped. */
function specsOn(ref) {
  const names = gitIn(repoDir, undefined, 'ls-tree', '--name-only', ref, 'docs/slices/').out.split('\n').map((p) => basename(p))
  const specs = []
  for (const name of names) {
    if (!/^\d{2,3}-.*\.md$/.test(name) || name.startsWith('99-')) continue
    const text = gitIn(repoDir, undefined, 'show', `${ref}:docs/slices/${name}`)
    const { spec } = text.ok ? parseFrontmatter(text.out, name) : { spec: null }
    if (spec) specs.push(spec)
  }
  return specs
}

function fail(message) {
  return { code: 1, stderr: `${message}\n` }
}

/** claims-init (rule 11): the branch slice-claims from the in progress and blocked rows of main, once; it never changes main. */
function claimsInit() {
  const fetched = gitIn(repoDir, undefined, 'fetch', 'origin')
  if (!fetched.ok) return fail(`git fetch origin failed: ${fetched.err}`)
  if (gitIn(repoDir, undefined, 'rev-parse', '--verify', '--quiet', 'refs/remotes/origin/slice-claims').ok) return fail('claims: origin/slice-claims exists')
  const main = gitIn(repoDir, undefined, 'rev-parse', '--verify', '--quiet', 'refs/remotes/origin/main')
  if (!main.ok) return fail('origin/main not found')
  const status = gitIn(repoDir, undefined, 'show', `${main.out.trim()}:${STATUS_PATH}`)
  if (!status.ok) return fail(`${STATUS_PATH} not found on origin/main: ${status.err}`)
  const rows = claimsFromStatus(status.out)
  const made = commitClaims(repoDir, renderClaims(rows), null, 'Claims: init from main')
  if (made.error) return fail(made.error)
  // The empty lease: the push only goes through while the branch does not exist.
  const pushed = gitIn(repoDir, undefined, 'push', '--force-with-lease=refs/heads/slice-claims:', 'origin', `${made.sha}:${CLAIMS_REF}`)
  if (!pushed.ok) return fail(`claims: push rejected: ${pushed.err}`)
  return { code: 0, stdout: `claims-init: ${rows.length} lines (${rows.length > 0 ? rows.map((r) => r.id).join(', ') : 'none'})\n` }
}

if (command === 'claims-init' || command === 'claim' || command === 'release' || command === 'unblock') {
  const owner = command === 'claims-init' ? '' : who || defaultWho(repoDir)
  if (owner && badWho(owner)) usage(`invalid --who: ${owner}`)
  let result
  if (command === 'claims-init') result = claimsInit()
  else if (!owner) result = fail('git user.name is not set')
  else if (command === 'claim') {
    const day = today || new Date().toISOString().slice(0, 10)
    result = changeClaims((claims, status, specs) => {
      const r = claimInClaims(claims, status, specs, partId, { who: owner, branch, today: day })
      if (r.ok) return { markdown: r.markdown, message: `Claim ${partId}: ${owner}`, stdout: `claimed ${partId}: ${r.line}\n` }
      if (r.reason === 'unknown') return { stop: fail(`unknown part ${partId}`) }
      return { stop: { code: 3, stdout: `taken ${partId}: ${r.cell}\n` } }
    })
  } else if (command === 'release') {
    result = changeClaims((claims, status, specs) => {
      const r = releaseInClaims(claims, status, specs, partId, { who: owner, blocked, force })
      if (r.ok) return { markdown: r.markdown, message: `Release ${partId}: ${r.cell}`, stdout: `released ${partId}: ${r.cell}\n` }
      if (r.reason === 'unknown') return { stop: fail(`unknown part ${partId}`) }
      if (r.reason === 'not-owner') return { stop: { code: 3, stdout: `claimed by ${r.who}\n` } }
      return { stop: { code: 3, stdout: `not claimed ${partId}: ${r.cell}\n` } }
    })
  } else {
    result = changeClaims((claims, status, specs) => {
      const r = unblockInClaims(claims, status, specs, partId)
      if (r.ok) return { markdown: r.markdown, message: `Unblock ${partId}: ${owner}`, stdout: `unblocked ${partId}\n` }
      if (r.reason === 'unknown') return { stop: fail(`unknown part ${partId}`) }
      return { stop: { code: 3, stdout: `not blocked ${partId}: ${r.cell}\n` } }
    })
  }
  if (result.stdout) process.stdout.write(result.stdout)
  if (result.stderr) process.stderr.write(result.stderr)
  process.exit(result.code)
}

/** The claims text for next and validate (rule 5): --claims <file>, else <dir>/claims.md when --dir is given, else origin/slice-claims. */
function readClaims() {
  if (claimsFile) {
    try {
      return readFileSync(claimsFile, 'utf8')
    } catch {
      return exitWith(`claims: cannot read ${claimsFile}`)
    }
  }
  if (dirGiven) {
    const file = join(dir, 'claims.md')
    return existsSync(file) ? readFileSync(file, 'utf8') : null
  }
  const shown = gitIn(repoRoot, undefined, 'show', `refs/remotes/origin/slice-claims:${CLAIMS_PATH}`)
  return shown.ok ? shown.out : exitWith(NO_BRANCH_READ)
}

function exitWith(message) {
  process.stderr.write(`${message}\n`)
  process.exit(1)
}

const repo = loadRepo(dir, readClaims())
const errors = validate(repo)
if (errors.length > 0) {
  process.stdout.write(`${errors.join('\n')}\n`)
  process.exit(1)
}

if (command === 'validate') {
  const parts = repo.specs.reduce((n, s) => n + s.parts.length, 0)
  process.stdout.write(`ok: ${repo.specs.length} specs, ${parts} parts\n`)
  process.exit(0)
}

if (slice && !repo.specs.some((s) => s.slice === slice)) exitWith(`unknown slice: ${slice}`)
const clamped = Math.min(4, Math.max(1, parallel))
if (clamped !== parallel) process.stderr.write(`parallel clamped to ${clamped}\n`)
const { start, waiting, stale } = nextParts(repo, { running, limit: clamped, today: today || undefined, slice })

if (json) process.stdout.write(`${JSON.stringify({ start, waiting, stale, noFrontmatter: repo.noFrontmatter })}\n`)
else {
  const lines = [`start: ${start.length > 0 ? start.join(', ') : 'none'}`]
  for (const w of waiting) lines.push(`waiting: ${w.id}: ${w.reason}`)
  for (const st of stale) lines.push(`stale claim: ${st.id} (${st.who}, since ${st.since})`)
  if (repo.noFrontmatter.length > 0) lines.push(`skipped (no frontmatter): ${repo.noFrontmatter.join(', ')}`)
  process.stdout.write(`${lines.join('\n')}\n`)
}
process.exit(start.length > 0 || running.length > 0 ? 0 : 2)

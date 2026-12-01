#!/usr/bin/env node
// Slice queue CLI (slice 26a). Reads docs/slices/*.md frontmatter and STATUS.md; only `reserve` writes, and only into its registry.
//   node scripts/slice-queue.mjs validate [--dir <slicesDir>]
//   node scripts/slice-queue.mjs next [--parallel N] [--running id,id] [--dir <slicesDir>] [--json] [--today YYYY-MM-DD]
//   node scripts/slice-queue.mjs reserve "<title>" [--dir <slicesDir>] [--registry <dir>]
//   node scripts/slice-queue.mjs claim <id> --branch <branch> [--who <who>] [--today YYYY-MM-DD] [--repo <dir>]
//   node scripts/slice-queue.mjs release <id> [--blocked "<why>"] [--force] [--who <who>] [--repo <dir>]
// claim and release (slice 132a) write one STATUS line on origin/main through a temp worktree; the push is the lock.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmdirSync, writeFileSync } from 'node:fs'
import { hostname, tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { claimStatus, loadRepo, nextParts, parseFrontmatter, releaseStatus, reserveNumber, resolveRowId, validate } from './lib/sliceQueue.mjs'

const USAGE = `usage: node scripts/slice-queue.mjs validate [--dir <slicesDir>]
       node scripts/slice-queue.mjs next [--parallel N] [--running id,id] [--dir <slicesDir>] [--json] [--today YYYY-MM-DD]
       node scripts/slice-queue.mjs reserve "<title>" [--dir <slicesDir>] [--registry <dir>]
       node scripts/slice-queue.mjs claim <id> --branch <branch> [--who <who>] [--today YYYY-MM-DD] [--repo <dir>]
       node scripts/slice-queue.mjs release <id> [--blocked "<why>"] [--force] [--who <who>] [--repo <dir>]
`

function usage(message) {
  if (message) process.stderr.write(`${message}\n`)
  process.stderr.write(USAGE)
  process.exit(64)
}

const COMMANDS = ['validate', 'next', 'reserve', 'claim', 'release']
const [command, ...args] = process.argv.slice(2)
if (!COMMANDS.includes(command ?? '')) usage(command ? `unknown command: ${command}` : undefined)

// reserve takes a title, claim and release a part id: the first argument when it is not an option.
const positional = command === 'reserve' || command === 'claim' || command === 'release'
const firstArg = positional && args[0] && !args[0].startsWith('--') ? args[0].trim() : ''
if (positional && !firstArg) usage(command === 'reserve' ? 'reserve needs a title' : `${command} needs a part id`)
const title = command === 'reserve' ? firstArg : ''
const partId = command === 'claim' || command === 'release' ? firstArg : ''
const rest = positional ? args.slice(1) : args

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const defaultDir = join(repoRoot, 'docs/slices')
let dir = defaultDir
let registry = ''
let parallel = 1
let running = []
let json = false
let branch = ''
let who = ''
let today = ''
let blocked
let force = false
let repoDir = repoRoot
const ALLOWED = {
  validate: ['--dir'],
  next: ['--dir', '--parallel', '--running', '--json', '--today'],
  reserve: ['--dir', '--registry'],
  claim: ['--branch', '--who', '--today', '--repo'],
  release: ['--blocked', '--force', '--who', '--repo']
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
  if (opt === '--dir') dir = resolve(value)
  else if (opt === '--registry') registry = resolve(value)
  else if (opt === '--running') running = value.split(',').map((s) => s.trim()).filter(Boolean)
  else if (opt === '--branch') branch = value
  else if (opt === '--who') who = value
  else if (opt === '--blocked') blocked = value
  else if (opt === '--repo') repoDir = resolve(value)
  else if (opt === '--today') {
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
    const otherNames = dir === defaultDir ? ['main', 'origin/main'].flatMap(namesOn) : []
    process.stdout.write(`${reserveNumber({ slicesDir: dir, registryDir, title, otherNames })}\n`)
    process.exit(0)
  } catch (e) {
    process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`)
    process.exit(1)
  }
}

/** Run git in `cwd`; returns { ok, out, err } and never throws. */
function gitIn(cwd, ...gitArgs) {
  const r = spawnSync('git', gitArgs, { cwd, encoding: 'utf8' })
  return { ok: r.status === 0, out: r.stdout ?? '', err: (r.stderr ?? '').trim() }
}

/** <git user.name>@<short host>; null when git has no user.name. */
function defaultWho(cwd) {
  const name = gitIn(cwd, 'config', 'user.name').out.trim()
  return name ? `${name}@${hostname().split('.')[0]}` : null
}

const STATUS_PATH = 'docs/slices/STATUS.md'

/**
 * Change the STATUS file on origin/main with one commit: fetch, decide on the fetched text, commit in a temp detached worktree,
 * plain push; a rejected push starts again (3 tries). `decide(markdown)` returns { stop } to end, or { markdown, message, stdout }.
 */
function changeStatus(decide) {
  let lastError = ''
  for (let attempt = 1; attempt <= 3; attempt++) {
    const fetched = gitIn(repoDir, 'fetch', 'origin')
    if (!fetched.ok) return fail(`git fetch origin failed: ${fetched.err}`)
    const sha = gitIn(repoDir, 'rev-parse', 'origin/main')
    if (!sha.ok) return fail(`origin/main not found: ${sha.err}`)
    const base = sha.out.trim()
    const shown = gitIn(repoDir, 'show', `${base}:${STATUS_PATH}`)
    if (!shown.ok) return fail(`${STATUS_PATH} not found on origin/main: ${shown.err}`)
    const decision = decide(shown.out, specsOn(base))
    if (decision.stop) return decision.stop
    // Same claim again on the same day: nothing to commit, the claim already holds.
    if (decision.markdown === shown.out) return { code: 0, stdout: decision.stdout }
    const tmp = mkdtempSync(join(tmpdir(), 'claunes-claim-'))
    try {
      const added = gitIn(repoDir, 'worktree', 'add', '--detach', tmp, base)
      if (!added.ok) return fail(`git worktree add failed: ${added.err}`)
      writeFileSync(join(tmp, STATUS_PATH), decision.markdown)
      const staged = gitIn(tmp, 'add', STATUS_PATH)
      const committed = staged.ok ? gitIn(tmp, 'commit', '-q', '-m', decision.message) : staged
      if (!committed.ok) return fail(`git commit failed: ${committed.err}`)
      const pushed = gitIn(tmp, 'push', '--no-follow-tags', 'origin', 'HEAD:main')
      if (pushed.ok) return { code: 0, stdout: decision.stdout }
      lastError = pushed.err
    } finally {
      gitIn(repoDir, 'worktree', 'remove', '--force', tmp)
      // Our own mkdtemp folder: gone already after a clean remove; left behind (empty) when `worktree add` failed.
      // Never a recursive delete: remove it only when empty, else leave it and say so.
      if (existsSync(tmp)) {
        try {
          rmdirSync(tmp)
        } catch {
          process.stderr.write(`temp folder left: ${tmp}\n`)
        }
      }
      gitIn(repoDir, 'worktree', 'prune')
    }
  }
  return fail(`push rejected 3 times${lastError ? `: ${lastError}` : ''}`)
}

/** The specs (frontmatter) of docs/slices on a commit of this repo, read with git show; files without valid frontmatter are skipped. */
function specsOn(ref) {
  const names = gitIn(repoDir, 'ls-tree', '--name-only', ref, 'docs/slices/').out.split('\n').map((p) => basename(p))
  const specs = []
  for (const name of names) {
    if (!/^\d{2,3}-.*\.md$/.test(name) || name.startsWith('99-')) continue
    const text = gitIn(repoDir, 'show', `${ref}:docs/slices/${name}`)
    const { spec } = text.ok ? parseFrontmatter(text.out, name) : { spec: null }
    if (spec) specs.push(spec)
  }
  return specs
}

function fail(message) {
  return { code: 1, stderr: `${message}\n` }
}

if (command === 'claim' || command === 'release') {
  const owner = who || defaultWho(repoDir)
  if (owner && badWho(owner)) usage(`invalid --who: ${owner}`)
  let result
  if (!owner) result = fail('git user.name is not set')
  else if (command === 'claim') {
    const day = today || new Date().toISOString().slice(0, 10)
    result = changeStatus((markdown, specs) => {
      const r = claimStatus(markdown, resolveRowId(markdown, specs, partId), { who: owner, branch, today: day })
      if (r.ok) return { markdown: r.markdown, message: `Claim ${partId}: ${owner}`, stdout: `claimed ${partId}: ${r.line}\n` }
      if (r.reason === 'unknown') return { stop: fail(`unknown part ${partId}`) }
      return { stop: { code: 3, stdout: `taken ${partId}: ${r.cell}\n` } }
    })
  } else {
    result = changeStatus((markdown, specs) => {
      const r = releaseStatus(markdown, resolveRowId(markdown, specs, partId), { who: owner, blocked, force })
      if (r.ok) return { markdown: r.markdown, message: `Release ${partId}: ${r.cell}`, stdout: `released ${partId}: ${r.cell}\n` }
      if (r.reason === 'unknown') return { stop: fail(`unknown part ${partId}`) }
      if (r.reason === 'not-owner') return { stop: { code: 3, stdout: `claimed by ${r.who}\n` } }
      return { stop: { code: 3, stdout: `not claimed ${partId}: ${r.cell}\n` } }
    })
  }
  if (result.stdout) process.stdout.write(result.stdout)
  if (result.stderr) process.stderr.write(result.stderr)
  process.exit(result.code)
}

const repo = loadRepo(dir)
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

const clamped = Math.min(4, Math.max(1, parallel))
if (clamped !== parallel) process.stderr.write(`parallel clamped to ${clamped}\n`)
const { start, waiting, stale } = nextParts(repo, { running, limit: clamped, today: today || undefined })

if (json) process.stdout.write(`${JSON.stringify({ start, waiting, stale, noFrontmatter: repo.noFrontmatter })}\n`)
else {
  const lines = [`start: ${start.length > 0 ? start.join(', ') : 'none'}`]
  for (const w of waiting) lines.push(`waiting: ${w.id}: ${w.reason}`)
  for (const st of stale) lines.push(`stale claim: ${st.id} (${st.who}, since ${st.since})`)
  if (repo.noFrontmatter.length > 0) lines.push(`skipped (no frontmatter): ${repo.noFrontmatter.join(', ')}`)
  process.stdout.write(`${lines.join('\n')}\n`)
}
process.exit(start.length > 0 || running.length > 0 ? 0 : 2)

#!/usr/bin/env node
// Slice queue CLI (slice 26a). Reads docs/slices/*.md frontmatter and STATUS.md; only `reserve` writes, and only into its registry.
//   node scripts/slice-queue.mjs validate [--dir <slicesDir>]
//   node scripts/slice-queue.mjs next [--parallel N] [--running id,id] [--dir <slicesDir>] [--json]
//   node scripts/slice-queue.mjs reserve "<title>" [--dir <slicesDir>] [--registry <dir>]
import { execFileSync } from 'node:child_process'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadRepo, nextParts, reserveNumber, validate } from './lib/sliceQueue.mjs'

const USAGE = `usage: node scripts/slice-queue.mjs validate [--dir <slicesDir>]
       node scripts/slice-queue.mjs next [--parallel N] [--running id,id] [--dir <slicesDir>] [--json]
       node scripts/slice-queue.mjs reserve "<title>" [--dir <slicesDir>] [--registry <dir>]
`

function usage(message) {
  if (message) process.stderr.write(`${message}\n`)
  process.stderr.write(USAGE)
  process.exit(64)
}

const [command, ...args] = process.argv.slice(2)
if (command !== 'validate' && command !== 'next' && command !== 'reserve') usage(command ? `unknown command: ${command}` : undefined)

let title = ''
if (command === 'reserve') {
  title = args[0] && !args[0].startsWith('--') ? args[0].trim() : ''
  if (!title) usage('reserve needs a title')
}
const rest = command === 'reserve' ? args.slice(1) : args

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const defaultDir = join(repoRoot, 'docs/slices')
let dir = defaultDir
let registry = ''
let parallel = 1
let running = []
let json = false
const allowed = command === 'next' ? ['--dir', '--parallel', '--running', '--json'] : command === 'reserve' ? ['--dir', '--registry'] : ['--dir']
for (let i = 0; i < rest.length; i++) {
  const opt = rest[i]
  if (!allowed.includes(opt)) usage(`unknown option: ${opt}`)
  if (opt === '--json') {
    json = true
    continue
  }
  const value = rest[++i]
  if (value === undefined || value.startsWith('--')) usage(`missing value for ${opt}`)
  if (opt === '--dir') dir = resolve(value)
  else if (opt === '--registry') registry = resolve(value)
  else if (opt === '--running') running = value.split(',').map((s) => s.trim()).filter(Boolean)
  else {
    if (!/^-?\d+$/.test(value)) usage(`--parallel needs a whole number, got: ${value}`)
    parallel = Number(value)
  }
}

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
const { start, waiting } = nextParts(repo, { running, limit: clamped })

if (json) process.stdout.write(`${JSON.stringify({ start, waiting, noFrontmatter: repo.noFrontmatter })}\n`)
else {
  const lines = [`start: ${start.length > 0 ? start.join(', ') : 'none'}`]
  for (const w of waiting) lines.push(`waiting: ${w.id}: ${w.reason}`)
  if (repo.noFrontmatter.length > 0) lines.push(`skipped (no frontmatter): ${repo.noFrontmatter.join(', ')}`)
  process.stdout.write(`${lines.join('\n')}\n`)
}
process.exit(start.length > 0 || running.length > 0 ? 0 : 2)

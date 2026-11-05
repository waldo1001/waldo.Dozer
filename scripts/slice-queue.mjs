#!/usr/bin/env node
// Slice queue CLI (slice 26a). Reads docs/slices/*.md frontmatter and STATUS.md; never writes anything.
//   node scripts/slice-queue.mjs validate [--dir <slicesDir>]
//   node scripts/slice-queue.mjs next [--parallel N] [--running id,id] [--dir <slicesDir>] [--json]
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadRepo, nextParts, validate } from './lib/sliceQueue.mjs'

const USAGE = `usage: node scripts/slice-queue.mjs validate [--dir <slicesDir>]
       node scripts/slice-queue.mjs next [--parallel N] [--running id,id] [--dir <slicesDir>] [--json]
`

function usage(message) {
  if (message) process.stderr.write(`${message}\n`)
  process.stderr.write(USAGE)
  process.exit(64)
}

const [command, ...rest] = process.argv.slice(2)
if (command !== 'validate' && command !== 'next') usage(command ? `unknown command: ${command}` : undefined)

let dir = resolve(dirname(fileURLToPath(import.meta.url)), '../docs/slices')
let parallel = 1
let running = []
let json = false
const allowed = command === 'next' ? ['--dir', '--parallel', '--running', '--json'] : ['--dir']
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
  else if (opt === '--running') running = value.split(',').map((s) => s.trim()).filter(Boolean)
  else {
    if (!/^-?\d+$/.test(value)) usage(`--parallel needs a whole number, got: ${value}`)
    parallel = Number(value)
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

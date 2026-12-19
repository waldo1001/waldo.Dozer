#!/usr/bin/env node
// Slice 196: lists secrets and private details in what becomes public with the repo. Read-only; the report goes to --out, outside the repo.
//   node scripts/public-check.mjs --out <file> [--terms <file>] [--repo <owner/name>] [--skip-ci-logs]
// Exit codes: 0 no finding, 1 a finding, 2 usage, 3 gh missing or not logged in, 4 --out inside the repository.
import { spawnSync } from 'node:child_process'
import { runPublicCheck } from './lib/publicCheck.mjs'

const USAGE = 'public-check: usage: node scripts/public-check.mjs --out <file> [--terms <file>] [--repo <owner/name>] [--skip-ci-logs]\n'

function parse(argv) {
  const o = { repo: 'waldo1001/waldo.Dozer', skipCiLogs: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--skip-ci-logs') o.skipCiLogs = true
    else if (a === '--out' || a === '--terms' || a === '--repo') {
      const v = argv[++i]
      if (v === undefined || v.startsWith('--')) return null
      o[a.slice(2)] = v
    } else return null
  }
  if (!o.out || !/^[\w.-]+\/[\w.-]+$/.test(o.repo)) return null
  return o
}

const opts = parse(process.argv.slice(2))
if (!opts) {
  process.stderr.write(USAGE)
  process.exit(2)
}
const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' })
if (top.status !== 0) {
  process.stderr.write('public-check: run it inside the repository\n')
  process.exit(2)
}
const code = await runPublicCheck({ ...opts, repoRoot: top.stdout.trim(), gh: process.env.DOZER_PUBLIC_CHECK_GH || 'gh' })
process.exit(code)

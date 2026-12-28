#!/usr/bin/env node
// Decision 2745: whoever creates a worktree removes it, with its build output, once its work is merged.
//
//   node <worktree>/scripts/worktree-done.mjs [--check] <worktree>
// Run it in the main checkout; the worktree's own copy, because the main checkout may be behind.
//
// Refuses (exit 1, every reason on stderr) unless all of these hold:
//   - it is a linked worktree of this repo, not the main checkout and not locked;
//   - it has no uncommitted and no untracked files;
//   - the files git ignores in it are build output only (REBUILDABLE), because removing the worktree deletes them too;
//   - HEAD is in origin/main, or is the head commit of a pull request merged into main (a rebase or squash merge makes new commits);
//   - no process has its working directory, its program or an open file in it. Only process ids are printed, never command lines.
// --check only answers. It never passes --force to git and leaves the local branch alone. Exit 64: bad usage.
import { spawnSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { basename, sep } from 'node:path'

const REBUILDABLE = new Set(['node_modules/', 'out/', 'dist/', 'builds/', 'coverage/']) // only at the top of the worktree

const args = process.argv.slice(2)
const check = args[0] === '--check'
if (check) args.shift()
if (args.length !== 1 || args[0].startsWith('-')) {
  console.error('usage: node scripts/worktree-done.mjs [--check] <worktree>')
  process.exit(64)
}

function stop(...reasons) {
  for (const r of reasons) console.error(`stays: ${r}`)
  process.exit(1)
}

function run(command, argv, cwd) {
  return spawnSync(command, argv, { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
}

function git(cwd, ...argv) {
  const r = run('git', argv, cwd)
  if (r.status !== 0) stop(`git ${argv[0]} failed: ${(r.stderr || String(r.error ?? '')).trim()}`)
  return r.stdout
}

if (process.platform === 'win32') stop('this script cannot see which processes use a folder on Windows; check by hand')

let path
try {
  path = realpathSync(args[0])
} catch {
  stop(`no such folder: ${args[0]}`)
}

const worktrees = git(process.cwd(), 'worktree', 'list', '--porcelain', '-z')
  .split('\0\0')
  .map((block) => block.split('\0').filter(Boolean))
  .filter((lines) => lines.length > 0)
const index = worktrees.findIndex((lines) => lines[0] === `worktree ${path}`)
if (index === -1) stop(`${path} is not a worktree of this repo`)
if (index === 0) stop(`${path} is the main checkout`)
const main = worktrees[0][0].slice('worktree '.length)

const reasons = []
if (worktrees[index].some((l) => l === 'locked' || l.startsWith('locked '))) reasons.push('it is locked')

const status = git(path, 'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all', '--ignored=matching').split('\0').filter(Boolean)
for (const line of status) {
  const file = line.slice(3)
  if (!line.startsWith('!!')) reasons.push(`uncommitted or untracked: ${file}`)
  else if (!REBUILDABLE.has(file) && basename(file) !== '.DS_Store') reasons.push(`ignored by git, but not known build output: ${file}`)
}

// Edits of a file marked skip-worktree (S) or assume-unchanged (lowercase) do not show in git status.
for (const line of git(path, 'ls-files', '-v', '-z').split('\0')) if (/^[Sa-z] /.test(line)) reasons.push(`git status does not show changes of: ${line.slice(2)}`)

git(main, 'fetch', '-q', 'origin')
const head = git(path, 'rev-parse', 'HEAD').trim()
let merged = ''
if (run('git', ['merge-base', '--is-ancestor', head, 'refs/remotes/origin/main'], path).status === 0) merged = 'its commit is in origin/main'
else {
  const r = run('gh', ['api', `repos/{owner}/{repo}/commits/${head}/pulls`], main)
  const prs = r.status === 0 ? JSON.parse(r.stdout) : []
  const pr = prs.find((p) => p.merged_at && p.head.sha === head && p.base.ref === 'main')
  if (pr) merged = `PR ${pr.number} merged this commit`
  else reasons.push(`not merged: ${head.slice(0, 7)} is not in origin/main and is not the head of a merged pull request${r.status === 0 ? '' : ' (gh gave no answer)'}`)
}

// lsof prints other characters escaped, so they would never match.
if (!/^[ -~]+$/.test(path)) reasons.push('its path has characters lsof prints in another form, so it is unknown whether a process uses it')
// lsof also exits 1 when it could not read something, so only an empty answer counts as a failure.
const open = run('lsof', ['-w', '-n', '-P', '-Fpn'], main).stdout
if (!open) reasons.push('lsof gave no answer, so it is unknown whether a process uses it')
else {
  const pids = new Set()
  let pid = ''
  for (const line of open.split('\n')) {
    if (line[0] === 'p') pid = line.slice(1)
    else if (line[0] === 'n' && (line.slice(1) === path || line.startsWith(path + sep, 1))) pids.add(pid)
  }
  if (pids.size > 0) reasons.push(`in use by process ${[...pids].join(', ')}`)
}

if (reasons.length > 0) stop(...reasons)
if (check) console.log(`can go: ${path} (${merged})`)
else {
  git(main, 'worktree', 'remove', path)
  console.log(`removed: ${path} (${merged})`)
}

import { lstatSync } from 'node:fs'
import { join } from 'node:path'
import type { SpaceChanges } from '../../shared/contracts'
import { log as defaultLog } from '../platform/log'
import { gitDirOf } from '../spaces/branch'
import { runGit, type GitResult } from './run'

type Deps = { run?: typeof runGit; log?: typeof defaultLog }

const SMALL = { timeoutMs: 10_000, maxBytes: 64 * 1024 }
/** P11: a failure is logged once per space path and reason per app run; the path itself is never logged. */
const logged = new Set<string>()

function failure(path: string, result: Exclude<GitResult, { kind: 'ok' }>, log: typeof defaultLog): null {
  const message = result.kind === 'missing' ? 'git not found' : 'git failed'
  const reason = result.kind === 'missing' ? 'missing' : result.reason
  const key = `${path}\0${reason}`
  if (!logged.has(key)) {
    logged.add(key)
    log('warn', 'git', message, { reason })
  }
  return null
}

function exists(path: string): boolean {
  try {
    lstatSync(path)
    return true
  } catch {
    return false
  }
}

/** The entries of `git status --porcelain=v2 -z`: counts `1 `, `2 `, `u ` and `? ` lines; a `2 ` entry is followed by its original path. */
function parseStatus(text: string): { changed: number; unborn: boolean } {
  const parts = text.split('\0')
  let changed = 0
  let unborn = false
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i] as string
    if (part.startsWith('# branch.oid ')) unborn = part === '# branch.oid (initial)'
    else if (part.startsWith('2 ')) {
      changed++
      i++
    } else if (part.startsWith('1 ') || part.startsWith('u ') || part.startsWith('? ')) changed++
  }
  return { changed, unborn }
}

/** Slice 57 (B3): changed files and commits on no remote of a space, read with the hardened git. null when git is missing or fails. */
export async function spaceChanges(path: string, deps: Deps = {}): Promise<SpaceChanges | null> {
  const run = deps.run ?? runGit
  const log = deps.log ?? defaultLog
  const status = await run(path, ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all'], { timeoutMs: 10_000, maxBytes: 5_000_000 })
  if (status.kind !== 'ok') return failure(path, status, log)
  const { changed, unborn } = parseStatus(status.stdout.toString('utf8'))

  const remotes = await run(path, ['for-each-ref', '--count=1', '--format=%(refname)', 'refs/remotes'], SMALL)
  if (remotes.kind !== 'ok') return failure(path, remotes, log)
  const hasRemote = remotes.stdout.toString('utf8').trim() !== ''

  let ahead = 0
  if (!unborn && hasRemote) {
    const count = await run(path, ['rev-list', '--count', 'HEAD', '--not', '--remotes'], SMALL)
    if (count.kind !== 'ok') return failure(path, count, log)
    const n = Number.parseInt(count.stdout.toString('utf8').trim(), 10)
    ahead = Number.isFinite(n) && n > 0 ? n : 0
  }

  const dir = gitDirOf(path)
  let state: SpaceChanges['state'] = null
  if (dir !== null) {
    if (exists(join(dir, 'MERGE_HEAD'))) state = 'merging'
    else if (exists(join(dir, 'rebase-merge')) || exists(join(dir, 'rebase-apply'))) state = 'rebasing'
  }
  return { changed, ahead, state }
}

import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { SpaceGitCheck } from '../../shared/contracts'
import { runGit } from '../git/run'

/**
 * Slice 90 (B6, P7): what a hidden space would lose in the Trash that git can still see. Two read-only git commands through `runGit`
 * (which already puts `HARDEN` in front of the arguments: no hook, no fsmonitor, no optional locks). No remote: every commit counts as not pushed.
 * Never throws; anything unexpected is `failed`.
 */
export async function spaceGitCheck(path: string, deps: { git?: string; path?: string } = {}): Promise<SpaceGitCheck> {
  if (!existsSync(join(path, '.git'))) return { kind: 'none' }
  const status = await runGit(path, ['status', '--porcelain'], { timeoutMs: 5000, maxBytes: 1_000_000 }, deps)
  if (status.kind !== 'ok' || status.truncated) return { kind: 'failed' }
  const changes = status.stdout.toString('utf8').split('\n').filter((line) => line.trim().length > 0).length
  const ahead = await runGit(path, ['rev-list', '--count', '--branches', '--not', '--remotes'], { timeoutMs: 5000, maxBytes: 100 }, deps)
  if (ahead.kind !== 'ok' || ahead.truncated) return { kind: 'failed' }
  const text = ahead.stdout.toString('utf8').trim()
  if (!/^\d+$/.test(text)) return { kind: 'failed' }
  return { kind: 'ok', changes, unpushed: Number(text) }
}

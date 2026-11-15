/**
 * Shared helpers of the slice 69b probe (`scripts/probe-copilot.ts`). Not a probe itself; it is bundled into it.
 * The probe never touches the real `~/.copilot`, `~/.config/gh`, `~/Library/Caches/copilot` (slice 69, P13/P14), `~/.claude`,
 * `~/.claunes` or `~/.clauth`: every folder is checked first.
 */
import { homedir } from 'node:os'
import { join } from 'node:path'
import { checkFixtureRoot, defaultWhere, realResolve, type Where } from './probe-panel-common'

/** `defaultWhere()` plus the real Copilot home, the gh config and the Copilot runtime cache (and their resolved forms). */
export function copilotWhere(): Where {
  const where = defaultWhere()
  const home = homedir()
  const extra = [join(home, '.copilot'), join(home, '.config', 'gh'), join(home, 'Library', 'Caches', 'copilot')]
  return { scratchRoots: where.scratchRoots, real: [...new Set([...where.real, ...extra, ...extra.map(realResolve)])] }
}

/** The scratch folder of a Copilot probe: strictly inside the temp dir, empty (or made by a probe), nowhere near a real home. */
export const checkCopilotScratch = (p: string, where: Where = copilotWhere()): string => checkFixtureRoot(p, where)

/** `waldo` -> `w***`; empty -> `***`. The probe never prints a login in full. */
export function maskLogin(login: string): string {
  return login.length === 0 ? '***' : `${login.slice(0, 1)}***`
}

/** `maskEmail` of the Codex probe is the same rule; Copilot reports a login, not an address, so only `maskLogin` is needed. */

export interface KeychainRunResult {
  status: number | null
  stdout: string
  stderr?: string
}
/** Runs `<command> <args...>`; injected so a test never calls the real `security` (decision 114). */
export type KeychainRun = (command: string, args: string[]) => KeychainRunResult

export interface KeychainState {
  exists: boolean
  mdat: string | null
}

/**
 * Whether the keychain item `copilot-cli` exists and when it was last modified, from `security find-generic-password -s copilot-cli`
 * (no `-g`, no `-w`: the secret is never requested). Exit code 44 means absent. Only live mode runs this, by waldo, on the real `run`.
 */
export function keychainState(run: KeychainRun): KeychainState {
  const result = run('security', ['find-generic-password', '-s', 'copilot-cli'])
  if (result.status !== 0) return { exists: false, mdat: null }
  const text = `${result.stdout}\n${result.stderr ?? ''}`
  const match = /"mdat"<timedate>=\S+\s+"(\d{14}Z)/.exec(text)
  return { exists: true, mdat: match ? (match[1] ?? null) : null }
}

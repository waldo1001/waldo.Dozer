/**
 * Shared helpers of the slice 65b probe (`scripts/probe-codex.ts`). Not a probe itself; it is bundled into it.
 * The probe never touches the real `~/.codex` (decision 65, P2), `~/.claude`, `~/.claunes` or `~/.clauth`: every folder is checked first.
 */
import { homedir } from 'node:os'
import { join } from 'node:path'
import { checkFixtureRoot, defaultWhere, realResolve, type Where } from './probe-panel-common'

/** `defaultWhere()` plus the real Codex home (and its resolved form) among the places a probe must never touch. */
export function codexWhere(): Where {
  const where = defaultWhere()
  const codex = join(homedir(), '.codex')
  return { scratchRoots: where.scratchRoots, real: [...new Set([...where.real, codex, realResolve(codex)])] }
}

/** The scratch folder of a Codex probe: strictly inside the temp dir, empty (or made by a probe), nowhere near a real home. */
export const checkCodexScratch = (p: string, where: Where = codexWhere()): string => checkFixtureRoot(p, where)

/** `waldo@example.com` -> `w***@example.com`; no `@` -> `***`. The probe never prints an address in full. */
export function maskEmail(email: string): string {
  const at = email.indexOf('@')
  if (at < 1) return '***'
  return `${email.slice(0, 1)}***${email.slice(at)}`
}

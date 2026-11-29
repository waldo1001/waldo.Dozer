/**
 * Shared helpers of the slice 122a probes (`scripts/probe-remote-*.ts`, `probe-claude-cloud.ts`, `probe-codex-cloud.ts`,
 * `probe-copilot-cloud.ts`). Not a probe itself; it is bundled into each one.
 * No probe touches the real `~/.codex`, `~/.copilot`, `~/.claude`, `~/.claunes` or `~/.clauth`: every folder is checked first.
 * No probe runs `claude auth status`, a login or a logout, and none prints a secret, a token, an address in full or a prompt.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { checkFixtureRoot, checkScratchPath, defaultWhere, realResolve, type Where } from './probe-panel-common'

/** `defaultWhere()` plus the real Codex home and the real Copilot home (and their resolved forms). */
export function remoteWhere(): Where {
  const where = defaultWhere()
  const extra = [join(homedir(), '.codex'), join(homedir(), '.copilot')]
  return { scratchRoots: where.scratchRoots, real: [...new Set([...where.real, ...extra, ...extra.map(realResolve)])] }
}

/** The scratch folder of a remote probe: strictly inside the temp dir, empty (or made by a probe), nowhere near a real home. Throws otherwise. */
export const checkRemoteScratch = (p: string, where: Where = remoteWhere()): string => checkFixtureRoot(p, where)

/** For a folder a probe does not wipe (a config dir or a repo clone of a `Test-*` account): inside the temp dir, and nowhere near a real home. */
export const checkRemotePath = (p: string, where: Where = remoteWhere()): string => checkScratchPath(p, where)

export interface ProbeResult {
  probe: string
  ok: boolean
  facts: Record<string, unknown>
}

/** Prints the one JSON line `{"probe","ok","facts"}` of a probe. `write` is injectable so a test can capture it. */
export function report(result: ProbeResult, write: (line: string) => void = (line) => console.log(line)): void {
  write(JSON.stringify({ probe: result.probe, ok: result.ok, facts: result.facts }))
}

/**
 * Runs `body` on a scratch folder: the one given (checked, never removed, it is the caller's) or a new `/tmp/<prefix>XXXXXX` that is
 * removed afterwards even when `body` throws. The check runs before anything is made.
 */
export function withScratch<T>(given: string | undefined, prefix: string, body: (scratch: string) => T, where: Where = remoteWhere()): T {
  if (given !== undefined) return body(checkRemoteScratch(given, where))
  const made = mkdtempSync(join('/tmp', prefix))
  try {
    checkRemoteScratch(made, where)
    return body(made)
  } finally {
    rmSync(made, { recursive: true, force: true })
  }
}

/** The `probe: refuses a real home` exit of a probe given a folder `checkRemoteScratch` refused: exit code 2. */
export function refuseHome(error: unknown): never {
  console.error(`probe: refuses a real home (${error instanceof Error ? error.message.split(':')[0] : 'refused'})`)
  process.exit(2)
}

/** Keeps the last `max` characters of a line and masks anything that looks like an address or a long token. */
export function safeLine(text: string, max = 200): string {
  return text
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<address>')
    .replace(/(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{32,}/g, '<token>')
    .slice(0, max)
}

import { realpathSync } from 'node:fs'
import { join, parse, sep } from 'node:path'
import { loginHomes, resolveDeep } from '../platform/homeGuard'
import {
  KEPT_ENV_NAMES,
  SCRUBBED_ENV_NAMES,
  SCRUBBED_ENV_PREFIXES,
  SESSION_MARKER_APP,
  SESSION_MARKER_ENV,
  appBundleOf
} from '../profiles/env'

/**
 * The environment of one `codex app-server` process (decisions 16, 62, 65, 624). Codex reads CODEX_HOME, and credentials
 * outrank the stored login (CODEX_API_KEY, OPENAI_*), so everything the process needs is set here on purpose.
 */
export interface CodexEnvInput {
  /** Usually process.env. Only KEPT_ENV_NAMES and PATH are taken from it. */
  base: NodeJS.ProcessEnv
  /** An existing folder that is not, inside or around ~/.codex or ~/.claude. */
  codexHome: string
  loginShellPath?: string
  appBundlePath?: string
  /** Login homes to protect; defaults to loginHomes(). Tests pass a temp folder. */
  homes?: string[]
}

export function buildCodexEnv(input: CodexEnvInput): Record<string, string> {
  const env: Record<string, string> = {}
  for (const key of KEPT_ENV_NAMES) {
    const value = input.base[key]
    if (value !== undefined) env[key] = value
  }
  const path = input.loginShellPath ?? input.base['PATH']
  if (path) env['PATH'] = path
  assertCodexHome(input.codexHome, input.homes ?? loginHomes())
  env['CODEX_HOME'] = input.codexHome
  env[SESSION_MARKER_ENV] = '1'
  env[SESSION_MARKER_APP] = input.appBundlePath ?? appBundleOf(process.execPath)
  return assertCodexScrubbed(env)
}

/**
 * Decision 697: the CLAUDE_CONFIG_DIR of a Codex session's terminal. It lies under /dev/null, so no `claude` can write there or fall back
 * to `~/.claude` (session probe, bundled claude 2.1.318). It is the one CLAUDE_CONFIG_DIR a Codex environment may hold.
 */
export const CODEX_TERMINAL_CLAUDE_DIR = '/dev/null/claunes-codex-terminal'

/** Throws when a credential, a provider selector or a nested-session marker slipped in, or CODEX_HOME is missing. */
export function assertCodexScrubbed(env: Record<string, string>): Record<string, string> {
  for (const key of Object.keys(env)) {
    if (key === 'CLAUDE_CONFIG_DIR' && env[key] === CODEX_TERMINAL_CLAUDE_DIR) continue // decision 697: exactly this value
    const refused =
      (key.startsWith('CODEX_') && key !== 'CODEX_HOME') ||
      key.startsWith('OPENAI_') ||
      (SCRUBBED_ENV_NAMES as readonly string[]).includes(key) ||
      SCRUBBED_ENV_PREFIXES.some((prefix) => key.startsWith(prefix)) ||
      key === 'RUST_LOG'
    if (refused) throw new Error(`Refusing to start Codex with ${key} in its environment`)
  }
  if (!env['CODEX_HOME']) throw new Error('Refusing to start Codex without CODEX_HOME')
  return env
}

const PROTECTED = ['.codex', '.claude'] as const

/**
 * Decision 624 (and 65): the real `~/.codex` belongs to the ChatGPT app, `~/.claude` to Claude Code. A Codex home that is, lies
 * inside or contains either is refused. Whole path segments, lowercased (macOS volumes are usually case-insensitive), symlinks
 * resolved. Does not check that the folder exists; the caller creates it.
 */
export function assertCodexHome(codexHome: string, homes: string[], realpath: (path: string) => string = realpathSync.native): void {
  const candidate = resolveDeep(codexHome, realpath).toLowerCase()
  for (const home of homes) {
    for (const name of PROTECTED) {
      const realFolder = resolveDeep(join(home, name), realpath)
      const real = realFolder.toLowerCase()
      const overlaps =
        candidate === real || candidate.startsWith(real + sep) || candidate === parse(candidate).root.toLowerCase() || real.startsWith(candidate + sep)
      if (overlaps) throw new Error(`Refusing to run Codex on ${codexHome}: ${realFolder} is not a Claunes Codex home`)
    }
  }
}

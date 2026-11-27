import { chmodSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { delimiter, join, sep } from 'node:path'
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
 * The environment of one Copilot runtime process (slice 69, decisions 16, 62, 65, 706-716). The SDK's `connection.env` replaces the
 * environment, and any GitHub token outranks the stored login, so everything the process needs is set here on purpose.
 */
export interface CopilotEnvInput {
  /** Usually process.env. Only KEPT_ENV_NAMES and PATH are taken from it. */
  base: NodeJS.ProcessEnv
  /** An existing folder that is not, inside or around ~/.copilot, ~/.claude, ~/.codex, ~/.config/gh or ~/Library/Caches/copilot. */
  copilotHome: string
  /** paths.copilotCacheHome() in the app; a temp folder in tests and probes. */
  cacheHome: string
  loginShellPath?: string
  appBundlePath?: string
  /** Login homes to protect; defaults to loginHomes(). Tests pass a temp folder. */
  homes?: string[]
  /** Decision 753: put first on PATH; holds Claunes' refusing `gh` stand-in (`ensureCopilotGhStub`). */
  binDir?: string
}

/** Switches, in this order: telemetry off (P8), no keychain (P3), no login-shell re-read (P15), no auto update, no gh prompts. */
export const COPILOT_FIXED_ENV: Readonly<Record<string, string>> = {
  COPILOT_TELEMETRY_DISABLED: 'true',
  COPILOT_DISABLE_KEYTAR: '1',
  COPILOT_DISABLE_LOGIN_SHELL_ENV: '1',
  COPILOT_AUTO_UPDATE: 'false',
  GH_PROMPT_DISABLED: '1'
}

export function buildCopilotEnv(input: CopilotEnvInput): Record<string, string> {
  const env: Record<string, string> = {}
  for (const key of KEPT_ENV_NAMES) {
    const value = input.base[key]
    if (value !== undefined) env[key] = value
  }
  const path = input.loginShellPath ?? input.base['PATH']
  // Decision 753: after a login the runtime runs `gh auth token --user <login>`, and with the real HOME gh reads the user's own token from
  // the keychain. Claunes' stand-in comes first on the PATH, so that call (and every other gh call) fails and the real gh is never reached.
  if (input.binDir !== undefined && (input.binDir.includes(delimiter) || input.binDir === '')) throw new Error(`Refusing to start Copilot: the gh stand-in folder ${input.binDir} cannot go on PATH`)
  const searchPath = [input.binDir, path].filter((part): part is string => typeof part === 'string' && part !== '').join(delimiter)
  if (searchPath) env['PATH'] = searchPath
  const homes = input.homes ?? loginHomes()
  assertCopilotHome(input.copilotHome, homes)
  assertCopilotHome(input.cacheHome, homes)
  Object.assign(env, COPILOT_FIXED_ENV)
  env['COPILOT_HOME'] = input.copilotHome
  env['COPILOT_CACHE_HOME'] = input.cacheHome
  env['GH_CONFIG_DIR'] = join(input.copilotHome, '.no-gh')
  // Decision 724: the runtime's gh fallback writes gh's state file (device-id) under XDG_STATE_HOME or HOME/.local/state; keep it in the account's home.
  env['XDG_STATE_HOME'] = join(input.copilotHome, '.state')
  env[SESSION_MARKER_ENV] = '1'
  env[SESSION_MARKER_APP] = input.appBundlePath ?? appBundleOf(process.execPath)
  return assertCopilotScrubbed(env)
}

/**
 * Slice 74b (B11.3, decision 697 as for Codex): the CLAUDE_CONFIG_DIR of a Copilot session's terminal. It lies under /dev/null, so no `claude` can
 * write there or fall back to `~/.claude`. It is the one CLAUDE_CONFIG_DIR a Copilot environment may hold, and only with exactly this value.
 */
export const COPILOT_TERMINAL_CLAUDE_DIR = '/dev/null/claunes-copilot-terminal'

const ALLOWED_COPILOT_KEYS = new Set(['COPILOT_HOME', 'COPILOT_CACHE_HOME', ...Object.keys(COPILOT_FIXED_ENV)])
const ALLOWED_GH_KEYS = new Set(['GH_CONFIG_DIR', 'GH_PROMPT_DISABLED'])

/** Throws when a credential, a provider selector or a nested-session marker slipped in, a switch changed, or COPILOT_HOME is missing. */
export function assertCopilotScrubbed(env: Record<string, string>): Record<string, string> {
  for (const key of Object.keys(env)) {
    if (key === 'CLAUDE_CONFIG_DIR' && env[key] === COPILOT_TERMINAL_CLAUDE_DIR) continue // decision 697: exactly this value
    const refused =
      (key.startsWith('COPILOT_') && !ALLOWED_COPILOT_KEYS.has(key)) ||
      (key.startsWith('GH_') && !ALLOWED_GH_KEYS.has(key)) ||
      key.startsWith('GITHUB_') ||
      key.startsWith('CODEX_') ||
      key.startsWith('OPENAI_') ||
      (SCRUBBED_ENV_NAMES as readonly string[]).includes(key) ||
      SCRUBBED_ENV_PREFIXES.some((prefix) => key.startsWith(prefix)) ||
      key === 'NODE_OPTIONS' ||
      key === 'NODE_DEBUG'
    if (refused) throw new Error(`Refusing to start Copilot with ${key} in its environment`)
    const fixed = COPILOT_FIXED_ENV[key]
    // The switches are never secrets, so the value is printed.
    if (fixed !== undefined && env[key] !== fixed) throw new Error(`Refusing to start Copilot with ${key}=${env[key]}`)
  }
  if (!env['COPILOT_HOME']) throw new Error('Refusing to start Copilot without COPILOT_HOME')
  return env
}

const PROTECTED: readonly (readonly string[])[] = [['.copilot'], ['.claude'], ['.codex'], ['.config', 'gh'], ['Library', 'Caches', 'copilot']]

/**
 * Decision 713 (and 65): the real `~/.copilot` belongs to GitHub's Copilot CLI, `~/.config/gh` to `gh`, `~/.claude` and `~/.codex`
 * to their tools. A Copilot folder that is, lies inside or contains any of them is refused. Whole path segments, lowercased
 * (macOS volumes are usually case-insensitive), symlinks resolved. Does not check that the folder exists; the caller creates it.
 */
export function assertCopilotHome(folder: string, homes: string[], realpath: (path: string) => string = realpathSync.native): void {
  const candidate = resolveDeep(folder, realpath).toLowerCase()
  for (const home of homes) {
    for (const segments of PROTECTED) {
      const realFolder = resolveDeep(join(home, ...segments), realpath)
      const real = realFolder.toLowerCase()
      const overlaps =
        candidate === real || candidate.startsWith(real + sep) || candidate === sep || real.startsWith(candidate + sep)
      if (overlaps) throw new Error(`Refusing to run Copilot on ${folder}: ${realFolder} is not a Claunes Copilot folder`)
    }
  }
}

/** Decision 753: the whole `gh` stand-in. It runs nothing, reads nothing and always fails. */
export const COPILOT_GH_STUB = '#!/bin/sh\necho "gh is not available in Claunes Copilot processes (decision 753)." >&2\nexit 127\n'

/** Makes `<binDir>/gh` (0755, in a 0700 folder of Claunes' own home, never an account folder) and rewrites it when its content differs. */
export function ensureCopilotGhStub(binDir: string): string {
  mkdirSync(binDir, { recursive: true, mode: 0o700 })
  chmodSync(binDir, 0o700)
  const file = join(binDir, 'gh')
  // Never follow a link: a `gh` that is a symlink (to the real gh, say) or anything but a regular file is refused, never written through.
  let kind: 'missing' | 'file' | 'other' = 'missing'
  try {
    const stat = lstatSync(file)
    kind = stat.isFile() && !stat.isSymbolicLink() ? 'file' : 'other'
  } catch {
    kind = 'missing'
  }
  if (kind === 'other') throw new Error(`Refusing to start Copilot: ${file} is not Claunes' gh stand-in`)
  let current: string | null = null
  try {
    current = readFileSync(file, 'utf8')
  } catch {
    current = null
  }
  if (current !== COPILOT_GH_STUB) writeFileSync(file, COPILOT_GH_STUB, { mode: 0o755 })
  chmodSync(file, 0o755)
  return file
}

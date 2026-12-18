import path from 'node:path'
import type { LocalEndpoint } from '../../shared/contracts'
import { LOCAL_ENV_NAMES, localEndpointEnv } from '../local/env'

/**
 * Builds the environment of one Claude Code child process. The SDK's `env` option REPLACES the
 * environment (docs/SDK-FACTS.md, "env option"), so everything the process needs is set here on purpose.
 */

/** Credentials and provider selectors that outrank the subscription login (docs/SDK-FACTS.md, "Auth precedence"). */
export const SCRUBBED_ENV_NAMES = [
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'ANTHROPIC_PROFILE',
  'ANTHROPIC_FEDERATION_RULE_ID',
  'ANTHROPIC_ORGANIZATION_ID',
  'ANTHROPIC_IDENTITY_TOKEN_FILE',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY',
  'ANTHROPIC_BASE_URL'
] as const

/**
 * Markers a parent Claude Code process leaves behind; a nested session must not inherit them. Slice 190e (rule 4): neither may a variable of the old
 * name (`CLAUNES_`): the app that starts a session is Dozer, and a session that carried the old self-hosting marker would be refused by the next Dozer.
 */
export const SCRUBBED_ENV_PREFIXES = ['CLAUDECODE', 'CLAUDE_CODE_', 'CLAUDE_CONFIG_DIR', 'CLAUNES_'] as const

/**
 * Decision 63: the one `CLAUDE_CODE_` variable Dozer sets on purpose. With it, CLAUDE.md files of the directories in
 * `additionalDirectories` are loaded (the setup folder links the shared CLAUDE.md). Nothing else with that prefix may pass.
 */
export const ADDITIONAL_DIRECTORIES_MEMORY_ENV = 'CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD'

/**
 * Self-hosting marker: every session Dozer starts (real and fake SDK) carries these two names, so a session knows it runs
 * inside the app it may be changing, and which bundle that is (CLAUDE.md, "Working on Dozer from inside Dozer").
 */
export const SESSION_MARKER_ENV = 'DOZER_SESSION'
export const SESSION_MARKER_APP = 'DOZER_APP'

/** `/x/Dozer.app/Contents/MacOS/Dozer` -> `/x/Dozer.app` (outermost bundle); the path itself when there is none. */
export function appBundleOf(executablePath: string, platform: NodeJS.Platform = process.platform): string {
  // Windows (slice 117a, P5): the folder holding `Dozer.exe`.
  if (platform === 'win32') return path.win32.dirname(executablePath)
  const index = executablePath.indexOf('.app/')
  return index === -1 ? executablePath : executablePath.slice(0, index + '.app'.length)
}

export interface SessionEnvInput {
  /** Usually process.env. Only PATH, HOME, USER, SHELL, LANG, TMPDIR and locale vars are kept from it. */
  base: NodeJS.ProcessEnv
  configDir: string
  /** PATH captured from the user's login shell (slice 02); falls back to base.PATH. */
  loginShellPath?: string
  /** Decision 63: set `CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD=1` (the shared CLAUDE.md is loaded from the setup folder). */
  memoryFromAdditionalDirectories?: boolean
  /** Absolute path of the running .app bundle for DOZER_APP. Defaults to the bundle of `process.execPath`. */
  appBundlePath?: string
  /** Defaults to process.platform. On win32 the system variables of WINDOWS_KEPT_ENV_NAMES are kept as well (slice 117a, P4). */
  platform?: NodeJS.Platform
  /** Slice 186a (B4): the server of a local model account. Without it the result is what it always was. */
  local?: LocalEndpoint
}

export const KEPT_ENV_NAMES: readonly string[] = ['HOME', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TMPDIR', 'TERM', 'SSH_AUTH_SOCK', 'XDG_CONFIG_HOME']

/** Slice 117a (P4): Windows system variables a Windows session needs; none is a credential. process.env looks names up case-insensitively there. */
export const WINDOWS_KEPT_ENV_NAMES: readonly string[] = [
  'SystemRoot', 'windir', 'SystemDrive', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'ProgramData',
  'ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432', 'CommonProgramFiles', 'CommonProgramFiles(x86)', 'CommonProgramW6432',
  'TEMP', 'TMP', 'ComSpec', 'PATHEXT', 'OS', 'PROCESSOR_ARCHITECTURE', 'NUMBER_OF_PROCESSORS', 'USERNAME', 'USERDOMAIN',
  'COMPUTERNAME', 'PSModulePath'
]

export function buildSessionEnv({ base, configDir, loginShellPath, memoryFromAdditionalDirectories, appBundlePath, platform = process.platform, local }: SessionEnvInput): Record<string, string> {
  const env: Record<string, string> = {}
  for (const key of KEPT_ENV_NAMES) {
    const value = base[key]
    if (value !== undefined) env[key] = value
  }
  if (platform === 'win32') {
    for (const key of WINDOWS_KEPT_ENV_NAMES) {
      const value = base[key]
      if (value !== undefined) env[key] = value
    }
  }
  const pathValue = loginShellPath ?? base['PATH']
  if (pathValue) env['PATH'] = pathValue
  env['CLAUDE_CONFIG_DIR'] = configDir
  if (memoryFromAdditionalDirectories) env[ADDITIONAL_DIRECTORIES_MEMORY_ENV] = '1'
  env[SESSION_MARKER_ENV] = '1'
  env[SESSION_MARKER_APP] = appBundlePath ?? appBundleOf(process.execPath, platform)
  if (local) Object.assign(env, localEndpointEnv(local))
  for (const key of Object.keys(env)) if (key.startsWith('CLAUNES_')) delete env[key] // slice 190e (rule 4): never an old variable in a session
  return assertScrubbed(env, local ? { local: true } : undefined)
}

/**
 * Throws when a credential or nested-session marker slipped in. Called on every env before a spawn.
 * Slice 186a (B4): `{ local: true }` lets exactly the names of `LOCAL_ENV_NAMES` through (a local model account's endpoint); an API key,
 * an OAuth token and every other `CLAUDE_CODE_` name still throw.
 */
export function assertScrubbed(env: Record<string, string>, options: { local?: boolean } = {}): Record<string, string> {
  for (const key of Object.keys(env)) {
    if (key === 'CLAUDE_CONFIG_DIR' || key === ADDITIONAL_DIRECTORIES_MEMORY_ENV) continue
    if (options.local && LOCAL_ENV_NAMES.includes(key)) continue
    if ((SCRUBBED_ENV_NAMES as readonly string[]).includes(key) || SCRUBBED_ENV_PREFIXES.some((p) => key.startsWith(p))) {
      throw new Error(`Refusing to start Claude Code with ${key} in its environment`)
    }
  }
  return env
}

/**
 * Decision 39: a session-level settings override, passed as the SDK `settings` option.
 * Verified in phase 0: CLAUDE_CODE_ENABLE_TELEMETRY=0 at this level stops the export that shared settings enable.
 */
export function sessionSettingsOverride(profile: { telemetryEnabled: boolean }): Record<string, unknown> | undefined {
  if (profile.telemetryEnabled) return undefined
  return { env: { CLAUDE_CODE_ENABLE_TELEMETRY: '0' } }
}

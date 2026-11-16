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

/** Markers a parent Claude Code process leaves behind; a nested session must not inherit them. */
export const SCRUBBED_ENV_PREFIXES = ['CLAUDECODE', 'CLAUDE_CODE_', 'CLAUDE_CONFIG_DIR'] as const

/**
 * Decision 63: the one `CLAUDE_CODE_` variable Claunes sets on purpose. With it, CLAUDE.md files of the directories in
 * `additionalDirectories` are loaded (the setup folder links the shared CLAUDE.md). Nothing else with that prefix may pass.
 */
export const ADDITIONAL_DIRECTORIES_MEMORY_ENV = 'CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD'

/**
 * Self-hosting marker: every session Claunes starts (real and fake SDK) carries these two names, so a session knows it runs
 * inside the app it may be changing, and which bundle that is (CLAUDE.md, "Working on Claunes from inside Claunes").
 */
export const SESSION_MARKER_ENV = 'CLAUNES_AGENTS_SESSION'
export const SESSION_MARKER_APP = 'CLAUNES_AGENTS_APP'

/** `/x/Claunes Agents.app/Contents/MacOS/Claunes Agents` -> `/x/Claunes Agents.app` (outermost bundle); the path itself when there is none. */
export function appBundleOf(executablePath: string): string {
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
  /** Absolute path of the running .app bundle for CLAUNES_AGENTS_APP. Defaults to the bundle of `process.execPath`. */
  appBundlePath?: string
}

export const KEPT_ENV_NAMES: readonly string[] = ['HOME', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TMPDIR', 'TERM', 'SSH_AUTH_SOCK', 'XDG_CONFIG_HOME']

export function buildSessionEnv({ base, configDir, loginShellPath, memoryFromAdditionalDirectories, appBundlePath }: SessionEnvInput): Record<string, string> {
  const env: Record<string, string> = {}
  for (const key of KEPT_ENV_NAMES) {
    const value = base[key]
    if (value !== undefined) env[key] = value
  }
  const path = loginShellPath ?? base['PATH']
  if (path) env['PATH'] = path
  env['CLAUDE_CONFIG_DIR'] = configDir
  if (memoryFromAdditionalDirectories) env[ADDITIONAL_DIRECTORIES_MEMORY_ENV] = '1'
  env[SESSION_MARKER_ENV] = '1'
  env[SESSION_MARKER_APP] = appBundlePath ?? appBundleOf(process.execPath)
  return assertScrubbed(env)
}

/** Throws when a credential or nested-session marker slipped in. Called on every env before a spawn. */
export function assertScrubbed(env: Record<string, string>): Record<string, string> {
  for (const key of Object.keys(env)) {
    if (key === 'CLAUDE_CONFIG_DIR' || key === ADDITIONAL_DIRECTORIES_MEMORY_ENV) continue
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

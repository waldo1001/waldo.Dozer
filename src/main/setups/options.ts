import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { McpServerConfig, Options } from '@anthropic-ai/claude-agent-sdk'
import type { Account, Profile } from '../../shared/contracts'
import { log } from '../platform/log'
import { buildSessionEnv, sessionSettingsOverride, SCRUBBED_ENV_NAMES } from '../profiles/env'
import type { RunFiles } from './runFiles'

/**
 * Decision 63: what a session gets of its profile's setup. Pure: the file system, the MCP reader and the logger are
 * injected, so every combination of shared items is testable without a disk. Every field is an `Options` field of
 * SDK 0.3.318 (docs/SDK-FACTS.md, "Setup injection").
 */
export class SetupSettingsError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SetupSettingsError'
  }
}

export interface SetupContentInput {
  profile: Pick<Profile, 'id' | 'sharedItems' | 'telemetryEnabled'> & { mcpServerNames?: string[] }
  account: Pick<Account, 'id' | 'configDir'>
  /** `~/.claude`, read-only. */
  sourceDir: string
  /** The profile's setup folder (build.ts `ensureSetupDir`). */
  setupDir: string
  /** Parsed JSON of a file, `undefined` when it does not exist; throws when it is not valid JSON. */
  readJson(path: string): unknown
  /** MCP server configs by name (14a `readMcpServerConfigs`); values go to an owner-only file (decision 80). */
  mcpConfigs(names: string[]): Record<string, unknown>
  /**
   * Slice 19b (decision 113): the servers added to the profile's ACCOUNT (`mcp/accountServers.ts`), merged over the selected ones whatever
   * `mcpServerNames` holds; the account wins a name clash. May throw (a corrupt file): the account servers are then skipped with a warning.
   * Never asked for by a title or bare run.
   */
  accountMcpConfigs?(): Record<string, unknown>
  /** Whether a path exists; used to skip installed plugins whose folder is gone. Default: the file system. */
  exists?(path: string): boolean
  warn?(message: string): void
  /** Usually `process.env`; only the allow-listed basics are kept. */
  base?: NodeJS.ProcessEnv
  loginShellPath?: string
  /**
   * `title`: the one-shot title query. Only the account env and the telemetry override: no setting sources, setup,
   * plugins or servers. `bare`: a session of a deleted profile, the account env, the project's own settings and the
   * telemetry override, still no setup, plugins or servers.
   */
  purpose?: 'session' | 'title' | 'bare'
}

/** What `sessionSetupOptions` needs on top of the content: the run the files belong to and where they are written (decision 80). */
export interface SessionSetupInput extends SetupContentInput {
  /** Names the run folder `<CLAUNES_HOME>/run/<sessionId>/` (the session id; a title run uses its own id). */
  sessionId: string
  runFiles: Pick<RunFiles, 'write'>
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Plain objects merge key by key, everything else (arrays included) is replaced. Returns a new value. */
export function deepMerge(base: Record<string, unknown>, over: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...base }
  for (const [key, value] of Object.entries(over)) {
    const current = out[key]
    out[key] = isObject(current) && isObject(value) ? deepMerge(current, value) : isObject(value) ? deepMerge({}, value) : value
  }
  return out
}

/** Settings keys the session must not inherit from the source: they start login-outranking helpers or installs of their own. */
const DROPPED_SETTINGS = ['apiKeyHelper', 'enabledPlugins', 'extraKnownMarketplaces'] as const

/**
 * The shared settings as injected: without `apiKeyHelper` and credential variables (decision 16: nothing outranks the
 * login), and without `enabledPlugins`/`extraKnownMarketplaces` (plugins are passed by `installPath`, and a marketplace
 * entry could make the CLI fetch into the account's config dir).
 */
function injectable(settings: Record<string, unknown>): Record<string, unknown> {
  const copy = deepMerge({}, settings)
  for (const key of DROPPED_SETTINGS) delete copy[key]
  const env = copy['env']
  if (isObject(env)) {
    for (const name of SCRUBBED_ENV_NAMES) delete env[name]
    if (Object.keys(env).length === 0) delete copy['env']
  }
  return copy
}

function readObject(input: SetupContentInput, path: string): Record<string, unknown> | undefined {
  let value: unknown
  try {
    value = input.readJson(path)
  } catch (error) {
    throw new SetupSettingsError(`${path} is not valid JSON (${error instanceof Error ? error.message : String(error)}). Fix the file, or turn off sharing settings.json for this profile.`)
  }
  if (value === undefined) return undefined
  if (!isObject(value)) throw new SetupSettingsError(`${path} must be a JSON object. Fix the file, or turn off sharing settings.json for this profile.`)
  return value
}

/** Marketplace plugins enabled in the source settings and installed, as `{ type: 'local' }` entries (decision 63). */
function installedPlugins(input: SetupContentInput, warn: (message: string) => void, exists: (path: string) => boolean): NonNullable<Options['plugins']> {
  let enabled: Record<string, unknown> = {}
  try {
    const settings = readObject(input, join(input.sourceDir, 'settings.json'))
    const flags = settings?.['enabledPlugins']
    if (isObject(flags)) enabled = flags
  } catch (error) {
    // Invalid settings are refused where they are injected; for plugins they only mean none are found.
    warn(`marketplace plugins skipped: ${error instanceof Error ? error.message : String(error)}`)
    return []
  }
  const names = Object.keys(enabled).filter((name) => enabled[name] === true)
  if (names.length === 0) return []
  let installed: unknown
  try {
    installed = input.readJson(join(input.sourceDir, 'plugins', 'installed_plugins.json'))
  } catch (error) {
    warn(`installed_plugins.json is unreadable; marketplace plugins skipped (${error instanceof Error ? error.message : String(error)})`)
    return []
  }
  const table = isObject(installed) && isObject(installed['plugins']) ? installed['plugins'] : {}
  const out: NonNullable<Options['plugins']> = []
  for (const name of names) {
    const raw = table[name]
    if (raw === undefined) continue // enabled but not installed on this machine
    const entries = Array.isArray(raw) ? raw : [raw]
    const entry = entries.find((e): e is Record<string, unknown> => isObject(e) && (e['scope'] === undefined || e['scope'] === 'user') && typeof e['installPath'] === 'string')
    const installPath = entry?.['installPath']
    if (typeof installPath !== 'string') continue
    if (!exists(installPath)) {
      warn(`plugin ${name} is enabled but its folder is missing; skipped`)
      continue
    }
    out.push({ type: 'local', path: installPath })
  }
  return out
}

/**
 * Decision 80: the options of a session, with everything that could hold a secret kept off the command line. `settings`
 * (the shared settings and the telemetry override) and `mcpServers` (configs with their `env` and `headers`) are written
 * to files only the user can read, and the process gets their paths: `settings` accepts a path, MCP goes as
 * `--mcp-config <path>` through `extraArgs`. Plugins travel in the initialize request. The caller deletes the files when
 * the process ends (`RunFiles.remove`). Throws `SetupSettingsError` on invalid shared settings.
 */
export function sessionSetupOptions(input: SessionSetupInput): Partial<Options> {
  const { settings, mcpServers, plugins, ...rest } = sessionSetupContent(input)
  const written = input.runFiles.write(input.sessionId, {
    settings: isObject(settings) ? settings : undefined,
    mcpServers: isObject(mcpServers) ? mcpServers : undefined
  })
  return {
    ...rest,
    ...(written.settings ? { settings: written.settings } : {}),
    ...(written.mcpConfig ? { extraArgs: { 'mcp-config': written.mcpConfig } } : {}),
    ...(plugins ? { plugins, pluginDelivery: 'initialize' as const } : {})
  }
}

/**
 * The session options that carry one profile's setup on one account, with the settings and MCP configs still inline. Not
 * for the SDK: the SDK would turn them into command-line arguments. Throws `SetupSettingsError` on invalid shared settings.
 */
export function sessionSetupContent(input: SetupContentInput): Partial<Options> {
  const { profile, account } = input
  const shared = (item: (typeof profile.sharedItems)[number]): boolean => profile.sharedItems.includes(item)
  const override = sessionSettingsOverride(profile)

  if (input.purpose === 'title' || input.purpose === 'bare') {
    return {
      env: buildSessionEnv({ base: input.base ?? process.env, configDir: account.configDir, loginShellPath: input.loginShellPath }),
      settingSources: input.purpose === 'title' ? [] : ['project', 'local'],
      ...(override ? { settings: override as Options['settings'] } : {})
    }
  }

  const warn = input.warn ?? ((message: string) => log('warn', 'setups', message, { profileId: profile.id }))
  const exists = input.exists ?? existsSync
  const memory = shared('CLAUDE.md')

  let settings: Record<string, unknown> = {}
  if (shared('settings.json')) {
    const file = readObject(input, join(input.sourceDir, 'settings.json'))
    if (file) settings = injectable(file)
  }
  if (override) settings = deepMerge(settings, override)

  const plugins: NonNullable<Options['plugins']> = [{ type: 'local', path: input.setupDir }]
  if (shared('plugins')) plugins.push(...installedPlugins(input, warn, exists))

  const names = profile.mcpServerNames ?? []
  const mcpServers = names.length > 0 ? input.mcpConfigs(names) : {}
  for (const name of names) if (!(name in mcpServers)) warn(`MCP server ${name} is selected but was not found; skipped`)
  let accountServers: Record<string, unknown> = {}
  try {
    accountServers = input.accountMcpConfigs?.() ?? {}
  } catch (error) {
    warn(`MCP servers of the account skipped: ${error instanceof Error ? error.message : String(error)}`)
  }
  const allServers = { ...mcpServers, ...accountServers }

  return {
    env: buildSessionEnv({ base: input.base ?? process.env, configDir: account.configDir, loginShellPath: input.loginShellPath, memoryFromAdditionalDirectories: memory }),
    settingSources: ['project', 'local'],
    settings: settings as Options['settings'],
    plugins,
    mcpServers: allServers as Record<string, McpServerConfig>,
    ...(memory ? { additionalDirectories: [input.setupDir] } : {})
  }
}

/** The default `readJson`: parsed content, `undefined` for a missing file, a throw for anything unreadable. */
export function readJsonFile(path: string): unknown {
  let text: string
  try {
    text = readFileSync(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
  return JSON.parse(text)
}

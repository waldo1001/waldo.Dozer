import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { McpServerConfig, Options } from '@anthropic-ai/claude-agent-sdk'
import type { Account, LocalEndpoint, Profile } from '../../shared/contracts'
import { isLocalAccount } from '../../shared/provider'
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
  account: Pick<Account, 'id' | 'configDir'> & Partial<Pick<Account, 'provider' | 'local'>>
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
   * telemetry override, still no setup, plugins or servers. `chat` (slice 45, B5): a plain chat. The account's env, no setting sources
   * (so no CLAUDE.md, project or user settings), hooks off, the account's own plugins and MCP servers and nothing of a profile or ~/.claude.
   */
  purpose?: 'session' | 'title' | 'bare' | 'chat'
  /**
   * Slice 152f (P37): the chat is the Dozer Assistant. Read only with `purpose: 'chat'`: its settings then carry
   * `disableClaudeAiConnectors: true`, so the claude.ai login connectors never reach its tool list. Settings run file only (decision 80).
   */
  assistant?: boolean
  /**
   * Slice 211 (B6.2): settings merged last over the others (a deep merge), for a `session` and a `bare` run. The manager passes
   * `{ autoMemoryEnabled: false }` for a session in the folder of an operator that keeps memory (probe A1 OFF, docs/SDK-FACTS.md).
   */
  settingsExtra?: Record<string, unknown>
}

/** What `sessionSetupOptions` needs on top of the content: the run the files belong to and where they are written (decision 80). */
export interface SessionSetupInput extends SetupContentInput {
  /** Names the run folder `<DOZER_HOME>/run/<sessionId>/` (the session id; a title run uses its own id). */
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

function readObject(input: SetupContentInput, path: string, account = false): Record<string, unknown> | undefined {
  let value: unknown
  try {
    value = input.readJson(path)
  } catch (error) {
    // The account's file is written by `claude`: the message names the file only (a JSON error quotes the start of the content), and the advice is not about sharing.
    if (account) throw new SetupSettingsError('settings.json of this account is not valid JSON. It is written by claude: fix or remove that file.')
    throw new SetupSettingsError(`${path} is not valid JSON (${error instanceof Error ? error.message : String(error)}). Fix the file, or turn off sharing settings.json for this profile.`)
  }
  if (value === undefined) return undefined
  if (!isObject(value)) throw new SetupSettingsError(account ? 'settings.json of this account must be a JSON object. It is written by claude: fix or remove that file.' : `${path} must be a JSON object. Fix the file, or turn off sharing settings.json for this profile.`)
  return value
}

/** `<name>@<marketplace>`, as `claude plugin` writes it. Used for what comes from an account's files (they are not ours to trust) and for ids from the UI. */
export const PLUGIN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}@[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/

interface PluginEntry {
  id: string
  path: string
}

const nameOf = (id: string): string => id.slice(0, id.lastIndexOf('@'))

/**
 * Marketplace plugins enabled in `<dir>/settings.json` and installed in `<dir>/plugins/installed_plugins.json` (an `enabledPlugins[id] === true`, a
 * `user`-scope entry and an existing folder), as `{ id, path }`. `dir` is `~/.claude` (decision 63) or an account's config dir (slice 19c).
 * Also returns the parsed settings, so the account's `pluginConfigs` need no second read.
 */
function installedPlugins(input: SetupContentInput, dir: string, warn: (message: string) => void, exists: (path: string) => boolean, what: string, account = false): { entries: PluginEntry[]; settings: Record<string, unknown> | undefined } {
  let enabled: Record<string, unknown> = {}
  let settings: Record<string, unknown> | undefined
  try {
    settings = readObject(input, join(dir, 'settings.json'), account)
    const flags = settings?.['enabledPlugins']
    if (isObject(flags)) enabled = flags
  } catch (error) {
    // Invalid settings are refused where they are injected; for plugins they only mean none are found.
    warn(`${what} skipped: ${error instanceof Error ? error.message : String(error)}`)
    return { entries: [], settings: undefined }
  }
  const names = Object.keys(enabled).filter((name) => enabled[name] === true)
  if (names.length === 0) return { entries: [], settings }
  let installed: unknown
  try {
    installed = input.readJson(join(dir, 'plugins', 'installed_plugins.json'))
  } catch (error) {
    warn(`installed_plugins.json is unreadable; ${what} skipped${account ? '' : ` (${error instanceof Error ? error.message : String(error)})`}`)
    return { entries: [], settings: undefined }
  }
  const table = isObject(installed) && isObject(installed['plugins']) ? installed['plugins'] : {}
  const out: PluginEntry[] = []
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
    out.push({ id: name, path: installPath })
  }
  return { entries: out, settings }
}

/**
 * Slice 19c (decision 63 narrowed, decision 115): the plugins `claude` installed in the ACCOUNT's config dir, for every profile on it, whatever the
 * profile shares. Only `enabledPlugins`, the install table and `pluginConfigs` of that dir are read. The account wins a clash by name with a plugin
 * of `~/.claude` (the other one is skipped, with a warning when it is another marketplace's). A path-loaded plugin is `<name>@inline` for the CLI, so
 * two account plugins of one name cannot be told apart there: both load, the clash is flagged, and neither gets saved options.
 */
function accountPlugins(input: SetupContentInput, warn: (message: string) => void, exists: (path: string) => boolean): { entries: PluginEntry[]; pluginConfigs: Record<string, unknown> } {
  const { entries: found, settings } = installedPlugins(input, input.account.configDir, warn, exists, 'plugins of the account', true)
  const entries = found.filter((e) => {
    if (PLUGIN_ID.test(e.id)) return true
    warn('a plugin of the account has an id that is not <name>@<marketplace>; skipped')
    return false
  })
  const byName = new Map<string, string[]>()
  for (const e of entries) byName.set(nameOf(e.id), [...(byName.get(nameOf(e.id)) ?? []), e.id])
  const pluginConfigs: Record<string, unknown> = {}
  const saved = settings?.['pluginConfigs']
  for (const [name, ids] of byName) {
    if (ids.length > 1) {
      warn(`the account has ${ids.join(' and ')}: plugins of one name cannot be told apart in a session, so no saved options are passed for ${name}`)
      continue
    }
    const options = isObject(saved) && isObject(saved[ids[0]!]) ? (saved[ids[0]!] as Record<string, unknown>)['options'] : undefined
    if (isObject(options) && Object.keys(options).length > 0) Object.defineProperty(pluginConfigs, `${name}@inline`, { value: { options: deepMerge({}, options) }, enumerable: true, writable: true, configurable: true })
  }
  return { entries, pluginConfigs }
}

/** Slice 186b (B4.4): the endpoint of a local model account joins the env of every session setup that runs `claude` for it; Claude accounts add nothing. */
const localOf = (account: Partial<Pick<Account, 'provider' | 'local'>>): { local?: LocalEndpoint } => (isLocalAccount(account) && account.local ? { local: account.local } : {})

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
    const bareSettings = input.purpose === 'bare' && input.settingsExtra ? deepMerge(override ?? {}, input.settingsExtra) : override
    return {
      env: buildSessionEnv({ base: input.base ?? process.env, configDir: account.configDir, loginShellPath: input.loginShellPath, ...localOf(account) }),
      settingSources: input.purpose === 'title' ? [] : ['project', 'local'],
      ...(bareSettings ? { settings: bareSettings as Options['settings'] } : {})
    }
  }

  const warn = input.warn ?? ((message: string) => log('warn', 'setups', message, { profileId: profile.id }))
  const exists = input.exists ?? existsSync

  if (input.purpose === 'chat') {
    // Slice 45, B5 (P23, P26): the account's plugins load, their hooks do not (`disableAllHooks`, probe C of docs/SDK-FACTS.md); every
    // server and plugin comes from the account's own files, whatever the (empty) profile says.
    const own = accountPlugins(input, warn, exists)
    let chatSettings: Record<string, unknown> = { ...(override ?? {}), disableAllHooks: true, ...(input.assistant === true ? { disableClaudeAiConnectors: true } : {}) }
    if (Object.keys(own.pluginConfigs).length > 0) chatSettings = deepMerge(chatSettings, { pluginConfigs: own.pluginConfigs })
    let chatServers: Record<string, unknown> = {}
    try {
      chatServers = input.accountMcpConfigs?.() ?? {}
    } catch (error) {
      warn(`MCP servers of the account skipped: ${error instanceof Error ? error.message : String(error)}`)
    }
    return {
      env: buildSessionEnv({ base: input.base ?? process.env, configDir: account.configDir, loginShellPath: input.loginShellPath, ...localOf(account) }),
      settingSources: [],
      settings: chatSettings as Options['settings'],
      ...(own.entries.length > 0 ? { plugins: own.entries.map((e) => ({ type: 'local' as const, path: e.path })) } : {}),
      mcpServers: chatServers as Record<string, McpServerConfig>
    }
  }

  const memory = shared('CLAUDE.md')

  let settings: Record<string, unknown> = {}
  if (shared('settings.json')) {
    const file = readObject(input, join(input.sourceDir, 'settings.json'))
    if (file) settings = injectable(file)
  }
  if (override) settings = deepMerge(settings, override)

  const plugins: NonNullable<Options['plugins']> = [{ type: 'local', path: input.setupDir }]
  // Slice 19c: the account's own plugins first (they win a clash), then the ones shared from ~/.claude.
  const own = accountPlugins(input, warn, exists)
  plugins.push(...own.entries.map((e) => ({ type: 'local' as const, path: e.path })))
  if (shared('plugins')) {
    const ownIds = new Set(own.entries.map((e) => e.id))
    const ownNames = new Set(own.entries.map((e) => nameOf(e.id)))
    for (const e of installedPlugins(input, input.sourceDir, warn, exists, 'marketplace plugins').entries) {
      if (ownIds.has(e.id)) continue
      if (ownNames.has(nameOf(e.id))) {
        warn(`plugin ${e.id} of ~/.claude is skipped: this account has a plugin named ${nameOf(e.id)}, and the account's wins`)
        continue
      }
      plugins.push({ type: 'local', path: e.path })
    }
  }
  if (Object.keys(own.pluginConfigs).length > 0) settings = deepMerge(settings, { pluginConfigs: own.pluginConfigs })
  if (input.settingsExtra) settings = deepMerge(settings, input.settingsExtra) // slice 211 (B6.2): last, so nothing of the profile can switch it back on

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
    env: buildSessionEnv({ base: input.base ?? process.env, configDir: account.configDir, loginShellPath: input.loginShellPath, memoryFromAdditionalDirectories: memory, ...localOf(account) }),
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

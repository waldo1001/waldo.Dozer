import { chmodSync, mkdirSync, realpathSync } from 'node:fs'
import { join, sep } from 'node:path'
import type { AccountPlugin, AvailablePlugin, PluginInstallResult, PluginOptionField, Account } from '../../shared/contracts'
import type { CliRunner } from '../platform/cli'
import { log } from '../platform/log'
import { isCodexAccount, isCopilotAccount } from '../../shared/provider'
import { buildSessionEnv } from '../profiles/env'
import { ProfileError } from '../profiles/store'
import { PLUGIN_ID, readJsonFile } from '../setups/options'

/**
 * Slice 19c (decisions 62, 63, 69, 80, 115, 116): marketplace plugins of one ACCOUNT. Every change is made by `claude plugin ...` itself, run with
 * `CLAUDE_CONFIG_DIR` = the account's config dir: only `claude` writes there, Claunes only reads `installed_plugins.json`, `known_marketplaces.json`
 * and `settings.json` (no network, no CLI call for a listing). The facts behind every line are in `docs/SDK-FACTS.md`, "Account extensions (slice 19a)".
 *
 * Rules kept here: the env is `buildSessionEnv()` (it scrubs `CLAUDECODE*`; otherwise `--accept-command` is ignored); `--json` on every command and the
 * LAST JSON line of stdout is the result; one command at a time per account (overlapping installs can lose `enabledPlugins` entries); never `-y` and never
 * `--config` (a value would be in argv); option values go through stdin; a marketplace source URL with userinfo or a query string is refused;
 * logs hold the command name and the exit code, never an output, an id or a source.
 */

/** Install and marketplace add may clone a repository: 5 minutes (the spec). */
export const PLUGIN_INSTALL_TIMEOUT_MS = 5 * 60_000
const LISTING_TIMEOUT_MS = 2 * 60_000
const SHORT_TIMEOUT_MS = 60_000

/** Refused input or a failed command. The message is safe to show: a rule, or the CLI's own `message` field. */
export class AccountPluginsError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AccountPluginsError'
  }
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const SHA256 = /^[0-9a-f]{64}$/
const CONTROL = /[\u0000-\u001f\u007f]/
const MAX_SOURCE = 2000
const MAX_MESSAGE = 1000
const MAX_VALUE = 2000
const OPTION_KEY = /^[A-Za-z0-9_.-]{1,100}$/
const nameOf = (id: string): string => id.slice(0, id.lastIndexOf('@'))
const marketplaceOf = (id: string): string => id.slice(id.lastIndexOf('@') + 1)

/**
 * A marketplace source as the user typed it: a folder, `owner/repo`, or a git or https address. Returns it trimmed. The source becomes an argument
 * of `claude plugin marketplace add`, so a secret in it (userinfo, or a token in a query string) would be in the process list (decision 80).
 */
export function parseMarketplaceSource(input: unknown): string {
  if (typeof input !== 'string') throw new AccountPluginsError('A marketplace source is a folder, owner/repo, or a git or https address.')
  const source = input.trim()
  if (source === '' || source.length > MAX_SOURCE || CONTROL.test(source)) throw new AccountPluginsError(`A marketplace source is one line of at most ${MAX_SOURCE} characters.`)
  if (source.startsWith('-')) throw new AccountPluginsError('A marketplace source cannot start with "-".')
  if (/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(source)) {
    let url: URL
    try {
      url = new URL(source)
    } catch {
      throw new AccountPluginsError('That address is not valid.')
    }
    if (url.username !== '' || url.password !== '') throw new AccountPluginsError('The address must not hold a user name, a password or a token. Authenticate git in a terminal instead.')
    if (url.search !== '') throw new AccountPluginsError('The address must not have a query string: it could carry a token, and the address is visible in the process list.')
  }
  return source
}

function checkId(id: unknown): string {
  if (typeof id !== 'string' || !PLUGIN_ID.test(id)) throw new AccountPluginsError('A plugin id looks like <name>@<marketplace>.')
  return id
}

/**
 * The result of a `--json` command (docs/SDK-FACTS.md, P-1 and the 19c note). `install`, `uninstall` and `marketplace add` print one JSON line as the LAST
 * line (human lines may come before it); `list --available` and `configure` print indented JSON over many lines (maybe followed by human lines). A result
 * starts at a line whose first character is `{` (column 0) and ends on that line or on a later line that is exactly `}`: the last such block that parses wins.
 * An indented `{}` (an empty element of an array) is never a start. Fallback: the last line that is a JSON object after trimming.
 */
function lastJson(stdout: string): Record<string, unknown> | undefined {
  const lines = stdout.split('\n').map((line) => line.replace(/\r$/, ''))
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i]!.startsWith('{')) continue
    const ends = [i, ...lines.map((line, j) => (j > i && line === '}' ? j : -1)).filter((j) => j > i)]
    for (const j of ends) {
      try {
        const value: unknown = JSON.parse(lines.slice(i, j + 1).join('\n'))
        if (isObject(value)) return value
      } catch {
        // not a block that ends here
      }
    }
  }
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]!.trim()
    if (!line.startsWith('{')) continue
    try {
      const value: unknown = JSON.parse(line)
      if (isObject(value)) return value
    } catch {
      // not the result line
    }
  }
  return undefined
}

/** The CLI's own error text from the JSON result; otherwise only that the command failed. Raw output is never forwarded. */
function failureText(json: Record<string, unknown> | undefined, command: string, code: number | null): string {
  const refused = json && isObject(json['refused']) ? json['refused']['message'] : undefined
  const message = typeof refused === 'string' && refused !== '' ? refused : json?.['message']
  if (typeof message === 'string' && message.trim() !== '') return message.trim().slice(0, MAX_MESSAGE)
  return `claude plugin ${command} failed${code === null ? ' (it did not finish)' : ` (exit ${code})`}.`
}

export interface AccountPluginsDeps {
  cli: CliRunner
  /** Usually `process.env`; `buildSessionEnv` keeps only the allow-listed basics. */
  base?: NodeJS.ProcessEnv
  /** The PATH of the user's login shell: git needs it for a marketplace on GitHub. */
  loginShellPath?: () => Promise<string | undefined>
  readJson?: (path: string) => unknown
  /**
   * The working folder of every command: an empty folder of Claunes (created 0700), never the cwd of the app. `claude` reads project settings from its cwd,
   * and `plugin list` would show them.
   */
  neutralCwd: string
}

export interface AccountPluginsService {
  plugins(account: Account): AccountPlugin[]
  marketplaces(account: Account): string[]
  addMarketplace(account: Account, source: unknown): Promise<string[]>
  available(account: Account): Promise<AvailablePlugin[]>
  install(account: Account, id: unknown, acceptCommandSha256?: unknown): Promise<PluginInstallResult>
  uninstall(account: Account, id: unknown): Promise<AccountPlugin[]>
  options(account: Account, id: unknown): Promise<PluginOptionField[]>
  configure(account: Account, id: unknown, values: unknown): Promise<PluginOptionField[]>
}

interface Outcome {
  code: number | null
  json: Record<string, unknown> | undefined
}

export function createAccountPlugins(deps: AccountPluginsDeps): AccountPluginsService {
  const readJson = deps.readJson ?? readJsonFile
  /** The tail of each account's queue; it never rejects, so a failed command does not block the next one. */
  const tails = new Map<string, Promise<void>>()

  function enqueue<T>(accountId: string, task: () => Promise<T>): Promise<T> {
    const result = (tails.get(accountId) ?? Promise.resolve()).then(task)
    tails.set(
      accountId,
      result.then(
        () => undefined,
        () => undefined
      )
    )
    return result
  }

  async function envOf(account: Account): Promise<Record<string, string>> {
    // Slice 66, B7.4: no plugin command ever runs `claude` on a Codex home.
    if (isCodexAccount(account)) throw new ProfileError('Plugins are not available for Codex accounts.')
    // Slice 70, B7.4: nor on a Copilot home.
    if (isCopilotAccount(account)) throw new ProfileError('Plugins are not available for Copilot accounts.')
    let loginShellPath: string | undefined
    try {
      loginShellPath = await deps.loginShellPath?.()
    } catch (error) {
      log('warn', 'plugins', 'login shell PATH unavailable', { error: String(error) })
    }
    return buildSessionEnv({ base: deps.base ?? process.env, configDir: account.configDir, loginShellPath })
  }

  function cwdOf(): string {
    mkdirSync(deps.neutralCwd, { recursive: true, mode: 0o700 })
    chmodSync(deps.neutralCwd, 0o700)
    return deps.neutralCwd
  }

  const record = (account: Account, command: string, code: number | null): void => log('info', 'plugins', 'plugin command finished', { accountId: account.id, command, exitCode: code })

  async function exec(account: Account, command: string, args: string[], timeoutMs: number): Promise<Outcome> {
    const result = await deps.cli.run(['plugin', ...args, '--json'], await envOf(account), { timeoutMs, cwd: cwdOf() })
    record(account, command, result.code)
    return { code: result.code, json: lastJson(result.stdout) }
  }

  /** `claude plugin configure <id> --values-stdin --json`: the one command that is given a value, through stdin only (docs/SDK-FACTS.md, P-4). */
  async function execWithStdin(account: Account, command: string, args: string[], stdin: string, timeoutMs: number): Promise<Outcome> {
    const child = deps.cli.start(['plugin', ...args, '--json'], await envOf(account), { cwd: cwdOf() })
    let stdout = ''
    child.stdout?.on('data', (chunk: Buffer | string) => {
      stdout += String(chunk)
    })
    const ended = new Promise<void>((resolve) => (child.stdout ? child.stdout.once('end', () => resolve()) : resolve()))
    const closed = new Promise<number | null>((resolve) => {
      child.once('error', () => resolve(null))
      child.once('close', (code: number | null) => resolve(code))
    })
    const timer = setTimeout(() => child.kill(), timeoutMs)
    child.stdin?.on('error', () => undefined) // a process that exited early: its exit code tells
    child.stdin?.end(stdin)
    const code = await closed
    await Promise.race([ended, new Promise((resolve) => setTimeout(resolve, 1000))])
    clearTimeout(timer)
    record(account, command, code)
    return { code, json: lastJson(stdout) }
  }

  function readFile(account: Account, parts: string[]): unknown {
    const file = join(account.configDir, ...parts)
    try {
      return readJson(file)
    } catch {
      // A JSON error quotes a snippet of the content: only the file name is forwarded.
      throw new AccountPluginsError(`${parts[parts.length - 1]} of this account could not be read (it is not valid JSON or not readable).`)
    }
  }

  const settingsOf = (account: Account): Record<string, unknown> => {
    const settings = readFile(account, ['settings.json'])
    return isObject(settings) ? settings : {}
  }

  function plugins(account: Account): AccountPlugin[] {
    const enabled = settingsOf(account)['enabledPlugins']
    const installed = readFile(account, ['plugins', 'installed_plugins.json'])
    const table = isObject(installed) && isObject(installed['plugins']) ? installed['plugins'] : {}
    const out: AccountPlugin[] = []
    for (const [id, raw] of Object.entries(table)) {
      if (!PLUGIN_ID.test(id)) continue
      const entries = Array.isArray(raw) ? raw : [raw]
      const entry = entries.find((e): e is Record<string, unknown> => isObject(e) && (e['scope'] === undefined || e['scope'] === 'user') && typeof e['installPath'] === 'string')
      if (!entry) continue
      out.push({ id, name: nameOf(id), marketplace: marketplaceOf(id), version: typeof entry['version'] === 'string' ? entry['version'] : null, enabled: isObject(enabled) && enabled[id] === true })
    }
    return out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  }

  function marketplaces(account: Account): string[] {
    const known = readFile(account, ['plugins', 'known_marketplaces.json'])
    const declared = settingsOf(account)['extraKnownMarketplaces']
    const names = new Set<string>([...(isObject(known) ? Object.keys(known) : []), ...(isObject(declared) ? Object.keys(declared) : [])])
    return [...names].sort()
  }

  const accepted = (outcome: Outcome): boolean => outcome.code === 0 && outcome.json?.['outcome'] !== 'failed'

  /**
   * The `userConfig` schema, read from the installed plugin's own manifest (`<installPath>/.claude-plugin/plugin.json`) with no CLI call:
   * `plugin configure <id> --json` also prints the SAVED values, and a sensitive one would come from the keychain into this process.
   * The manifest's real path must lie inside the account's config dir (where `claude` puts installed plugins).
   */
  function fetchFields(account: Account, id: string): PluginOptionField[] {
    const installed = readFile(account, ['plugins', 'installed_plugins.json'])
    const table = isObject(installed) && isObject(installed['plugins']) ? installed['plugins'] : {}
    const raw = table[id]
    const entries = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw]
    const entry = entries.find((e): e is Record<string, unknown> => isObject(e) && (e['scope'] === undefined || e['scope'] === 'user') && typeof e['installPath'] === 'string')
    if (!entry) throw new AccountPluginsError('This plugin is not installed on this account.')
    const installPath = entry['installPath'] as string
    const inside = 'The folder of this plugin is not inside the account folder, so its options cannot be read.'
    if (installPath.split(sep).includes('..')) throw new AccountPluginsError(inside)
    // Real paths, so a symlink (the plugin folder, `.claude-plugin` or `plugin.json`) cannot lead out of the account dir.
    let manifestPath: string
    try {
      manifestPath = realpathSync(join(installPath, '.claude-plugin', 'plugin.json'))
    } catch (error) {
      // No manifest: a marketplace entry with `strict: false` declares its options in marketplace.json and installs none. Nothing of its own to show.
      if ((error as NodeJS.ErrnoException).code === 'ENOENT' || (error as NodeJS.ErrnoException).code === 'ENOTDIR') return []
      throw new AccountPluginsError('plugin.json of this plugin could not be read.')
    }
    let root: string
    try {
      root = realpathSync(account.configDir)
    } catch {
      throw new AccountPluginsError(inside)
    }
    if (!manifestPath.startsWith(root.endsWith(sep) ? root : root + sep)) throw new AccountPluginsError(inside)
    let manifest: unknown
    try {
      manifest = readJson(manifestPath)
    } catch {
      throw new AccountPluginsError('plugin.json of this plugin could not be read (it is not valid JSON or not readable).')
    }
    const userConfig = isObject(manifest) ? manifest['userConfig'] : undefined
    return isObject(userConfig) ? fieldsOf(account, id, userConfig) : []
  }

  function fieldsOf(account: Account, id: string, schema: Record<string, unknown>): PluginOptionField[] {
    const saved = settingsOf(account)['pluginConfigs']
    const options = isObject(saved) && isObject(saved[id]) ? (saved[id] as Record<string, unknown>)['options'] : undefined
    const fields: PluginOptionField[] = []
    for (const [key, raw] of Object.entries(schema)) {
      if (!OPTION_KEY.test(key) || !isObject(raw)) continue
      const sensitive = raw['sensitive'] === true
      const value = !sensitive && isObject(options) && typeof options[key] === 'string' ? (options[key] as string) : null
      fields.push({ key, title: typeof raw['title'] === 'string' ? raw['title'] : key, description: typeof raw['description'] === 'string' ? raw['description'] : '', required: raw['required'] === true, sensitive, value })
    }
    return fields
  }

  /** Slice 70, B7.4: the two readers refuse a Copilot account too, so no caller shows plugins of a Copilot home. */
  const refuseCopilot = (account: Account): void => {
    if (isCopilotAccount(account)) throw new ProfileError('Plugins are not available for Copilot accounts.')
  }

  return {
    plugins: (account) => {
      refuseCopilot(account)
      return plugins(account)
    },
    marketplaces: (account) => {
      refuseCopilot(account)
      return marketplaces(account)
    },

    async addMarketplace(account, input) {
      const source = parseMarketplaceSource(input)
      return enqueue(account.id, async () => {
        const outcome = await exec(account, 'marketplace add', ['marketplace', 'add', source], PLUGIN_INSTALL_TIMEOUT_MS)
        if (!accepted(outcome)) throw new AccountPluginsError(failureText(outcome.json, 'marketplace add', outcome.code))
        return marketplaces(account)
      })
    },

    async available(account) {
      return enqueue(account.id, async () => {
        const outcome = await exec(account, 'list', ['list', '--available'], LISTING_TIMEOUT_MS)
        const list = outcome.json?.['available']
        if (outcome.code !== 0 || !Array.isArray(list)) throw new AccountPluginsError(failureText(outcome.json, 'list', outcome.code))
        const installedNow = new Set<string>(plugins(account).map((p) => p.id))
        const listed = outcome.json?.['installed']
        if (Array.isArray(listed)) for (const e of listed) if (isObject(e) && typeof e['id'] === 'string') installedNow.add(e['id'])
        const out: AvailablePlugin[] = []
        for (const e of list) {
          if (!isObject(e) || typeof e['pluginId'] !== 'string' || !PLUGIN_ID.test(e['pluginId'])) continue
          const id = e['pluginId']
          out.push({ id, name: typeof e['name'] === 'string' ? e['name'] : nameOf(id), marketplace: typeof e['marketplaceName'] === 'string' ? e['marketplaceName'] : marketplaceOf(id), description: typeof e['description'] === 'string' && e['description'] !== '' ? e['description'] : null, installed: installedNow.has(id) })
        }
        return out
      })
    },

    async install(account, rawId, acceptSha) {
      const id = checkId(rawId)
      if (acceptSha !== undefined && (typeof acceptSha !== 'string' || !SHA256.test(acceptSha))) throw new AccountPluginsError('The confirmed command must be given as its sha256.')
      return enqueue<PluginInstallResult>(account.id, async () => {
        // Every path-loaded plugin is `<name>@inline` for the CLI (docs/SDK-FACTS.md, P-2): a second one of the same name would collide (decision 115).
        const clash = plugins(account).find((p) => p.name === nameOf(id) && p.id !== id)
        if (clash) throw new AccountPluginsError(`${clash.id} is already installed on this account under the same name. Two plugins of one name cannot be used together: uninstall it first.`)
        const outcome = await exec(account, 'install', ['install', id, ...(acceptSha !== undefined ? ['--accept-command', acceptSha] : [])], PLUGIN_INSTALL_TIMEOUT_MS)
        const json = outcome.json
        const shown = json && isObject(json['shownCommand']) ? json['shownCommand'] : undefined
        if (json?.['failureCode'] === 'command_source_refused' && shown && typeof shown['command'] === 'string' && typeof shown['sha256'] === 'string' && SHA256.test(shown['sha256'])) {
          return { kind: 'confirm-command', command: shown['command'], sha256: shown['sha256'] }
        }
        if (outcome.code === 0 && json?.['outcome'] === 'ok') {
          const plugin = plugins(account).find((p) => p.id === id) ?? { id, name: nameOf(id), marketplace: marketplaceOf(id), version: null, enabled: true }
          return { kind: 'installed', plugin }
        }
        throw new AccountPluginsError(failureText(json, 'install', outcome.code))
      })
    },

    async uninstall(account, rawId) {
      const id = checkId(rawId)
      return enqueue(account.id, async () => {
        const outcome = await exec(account, 'uninstall', ['uninstall', id], SHORT_TIMEOUT_MS)
        if (!accepted(outcome)) throw new AccountPluginsError(failureText(outcome.json, 'uninstall', outcome.code))
        return plugins(account)
      })
    },

    async options(account, rawId) {
      const id = checkId(rawId)
      return fetchFields(account, id)
    },

    async configure(account, rawId, values) {
      const id = checkId(rawId)
      if (!isObject(values) || Object.keys(values).length === 0) throw new AccountPluginsError('Give at least one option value.')
      for (const [key, value] of Object.entries(values)) {
        if (typeof value !== 'string' || value.length > MAX_VALUE || /[\r\n\u0000]/.test(value)) throw new AccountPluginsError(`The value of ${key} must be one line of text of at most ${MAX_VALUE} characters.`)
      }
      const wanted = values as Record<string, string>
      return enqueue(account.id, async () => {
        const fields = fetchFields(account, id)
        for (const key of Object.keys(wanted)) {
          const field = fields.find((f) => f.key === key)
          if (!field) throw new AccountPluginsError(`This plugin has no option "${key.slice(0, 100)}".`)
          if (field.sensitive) throw new AccountPluginsError(`${field.title} is sensitive: the CLI keeps it in the keychain. Set it in a terminal.`)
        }
        const outcome = await execWithStdin(account, 'configure', ['configure', id, '--values-stdin'], JSON.stringify(wanted), SHORT_TIMEOUT_MS)
        if (outcome.code !== 0 || isObject(outcome.json?.['refused'])) throw new AccountPluginsError(failureText(outcome.json, 'configure', outcome.code))
        // Same schema, values read again from the file the CLI just wrote.
        return fieldsOf(account, id, Object.fromEntries(fields.map((f) => [f.key, { title: f.title, description: f.description, required: f.required, sensitive: f.sensitive }])))
      })
    }
  }
}

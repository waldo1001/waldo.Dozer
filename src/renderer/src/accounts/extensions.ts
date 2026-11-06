import type { AccountMcpServerInput, AccountPlugin, AvailablePlugin, McpServerOption } from '../../../shared/contracts'

/**
 * Slice 19b: the pure logic of the account's "Plugins and MCP servers" card (no component tests, so everything worth testing is here).
 * The rules mirror `src/main/mcp/accountServers.ts`, which is the one that counts (the renderer is untrusted);
 * `tests/accountExtensionsUi.test.ts` runs both over the same cases so they cannot drift.
 */

export const MCP_NAME_MAX = 64
const NAME = /^[A-Za-z0-9_-]{1,64}$/
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,99}$/
const HEADER_NAME = /^[A-Za-z0-9_-]{1,100}$/
const CONTROL = /[\u0000-\u001f\u007f]/
const LINE_BREAK_OR_NUL = /[\r\n\u0000]/
const SECRET_VALUE = /^(sk-|ghp_|xox[bap]-|Bearer )/ // as `looksSecret` in main (decision 14): heuristic, warns only
const MAX_ARGS = 100
const MAX_ARG = 2000
const MAX_PAIRS = 50
const MAX_VALUE = 8000
const MAX_COMMAND = 1000
const MAX_URL = 2000

export type McpTransport = AccountMcpServerInput['transport']

export interface PairRow {
  key: string
  value: string
}

/** What the sheet holds while the user types. `pairs` are env variables for stdio and headers for http and sse. */
export interface McpFormValues {
  name: string
  transport: McpTransport
  command: string
  /** One argument per line. */
  argsText: string
  url: string
  pairs: PairRow[]
}

export function blankMcpForm(): McpFormValues {
  return { name: '', transport: 'stdio', command: '', argsText: '', url: '', pairs: [] }
}

export interface McpFormProblems {
  name?: string
  command?: string
  args?: string
  url?: string
  pairs?: string
}

const argsOf = (text: string): string[] =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')

const filledPairs = (pairs: PairRow[]): PairRow[] => pairs.filter((p) => p.key !== '' || p.value !== '')

/** Empty object means ready. `existingNames`: the servers this account already has (a name can be used once). */
export function validateMcpForm(form: McpFormValues, existingNames: readonly string[]): McpFormProblems {
  const problems: McpFormProblems = {}
  if (!NAME.test(form.name) || form.name === '__proto__') problems.name = `Use 1 to ${MCP_NAME_MAX} letters, digits, "_" or "-".`
  else if (existingNames.includes(form.name)) problems.name = 'This account already has a server with that name. Remove it first.'

  if (form.transport === 'stdio') {
    const command = form.command.trim()
    if (command === '' || command.length > MAX_COMMAND || CONTROL.test(command)) problems.command = 'A command is required (one line).'
    const args = argsOf(form.argsText)
    if (args.length > MAX_ARGS || args.some((a) => a.length > MAX_ARG)) problems.args = `At most ${MAX_ARGS} arguments of ${MAX_ARG} characters.`
  } else {
    const raw = form.url.trim()
    let url: URL | undefined
    try {
      url = raw !== '' && raw.length <= MAX_URL ? new URL(raw) : undefined
    } catch {
      url = undefined
    }
    if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) problems.url = 'An http: or https: URL is required.'
    else if (url.username !== '' || url.password !== '') problems.url = 'The URL must not hold a user name or password. Put a token in a header instead.'
  }

  const rows = filledPairs(form.pairs)
  const isEnv = form.transport === 'stdio'
  const label = isEnv ? 'variable' : 'header'
  if (rows.length > MAX_PAIRS) problems.pairs = `At most ${MAX_PAIRS} ${label}s.`
  else if (rows.some((p) => !(isEnv ? ENV_NAME : HEADER_NAME).test(p.key) || p.key === '__proto__')) problems.pairs = isEnv ? 'A variable name uses letters, digits and "_" and does not start with a digit.' : 'A header name uses letters, digits, "-" and "_".'
  else if (new Set(rows.map((p) => p.key)).size !== rows.length) problems.pairs = `Each ${label} name can be used once.`
  else if (rows.some((p) => p.value.length > MAX_VALUE || (isEnv ? p.value.includes('\u0000') : LINE_BREAK_OR_NUL.test(p.value)))) problems.pairs = `A ${label} value is too long or holds a line break.`
  return problems
}

/** The input sent to main: only the fields of the chosen transport, trimmed, empty ones left out. Assumes the form is valid. */
export function toServerInput(form: McpFormValues): AccountMcpServerInput {
  const rows = filledPairs(form.pairs)
  const map = rows.length > 0 ? Object.fromEntries(rows.map((p) => [p.key, p.value])) : undefined
  if (form.transport === 'stdio') {
    const args = argsOf(form.argsText)
    return { name: form.name, transport: 'stdio', command: form.command.trim(), ...(args.length > 0 ? { args } : {}), ...(map ? { env: map } : {}) }
  }
  return { name: form.name, transport: form.transport, url: form.url.trim(), ...(map ? { headers: map } : {}) }
}

/** A name that also exists in `~/.claude` is allowed; the note says which one a session gets. Null for no clash. */
export function clashNote(name: string, claudeNames: readonly string[]): string | null {
  if (name === '' || !claudeNames.includes(name)) return null
  return `A server named "${name}" exists in ~/.claude too. In this account's sessions this account's server wins.`
}

/** Decision 80 does not cover a server's own arguments: warn, never block. */
export function secretArgWarning(args: readonly string[]): string | null {
  return args.some((a) => SECRET_VALUE.test(a))
    ? 'An argument looks like a secret. Arguments are stored in the same private file, but anyone who can list processes can read them while the server runs. Prefer an environment variable.'
    : null
}

export interface ExtensionRow {
  key: string
  name: string
  transport: McpServerOption['transport']
  hasSecrets: boolean
  /** The clash note, or null. */
  note: string | null
  /** An http or sse server can ask for a login: the row offers the terminal hint. */
  loginHint: boolean
}

/** The account's servers by name, each with its clash note against the `~/.claude` list. */
export function serverRows(accountServers: readonly McpServerOption[], claudeServers: readonly McpServerOption[]): ExtensionRow[] {
  const claudeNames = claudeServers.map((s) => s.name)
  return [...accountServers]
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .map((s) => ({ key: `mcp:${s.name}`, name: s.name, transport: s.transport, hasSecrets: s.hasSecrets, note: clashNote(s.name, claudeNames), loginHint: s.transport === 'http' || s.transport === 'sse' }))
}

/** A path as one shell word: left alone when it is plain, else single-quoted. */
export function shellQuote(value: string): string {
  return /^[A-Za-z0-9_./:@%+=,-]+$/.test(value) ? value : `'${value.replace(/'/g, `'\\''`)}'`
}

export interface NeedsAuthHint {
  text: string
  addCommand: string
  loginCommand: string
  /** What goes where `<json>` stands. */
  jsonNote: string
}

/**
 * Decision 113: a server that needs a login. Claunes runs neither command (it writes no `.claude.json`); `claude mcp login` knows only a
 * server registered in the account's `.claude.json` (docs/SDK-FACTS.md, P-3), and its tokens then apply to the same name and URL in sessions.
 * Slice 17c's `needs-auth` row uses the same text.
 */
export function needsAuthHint(configDir: string, name: string): NeedsAuthHint {
  const env = `CLAUDE_CONFIG_DIR=${shellQuote(configDir)}`
  return {
    text: 'This server asks for a login. Claunes cannot log in to it yet. In a terminal, register it on this account once, then log in:',
    addCommand: `${env} claude mcp add-json ${name} '<json>' --scope user`,
    loginCommand: `${env} claude mcp login ${name}`,
    jsonNote: `<json> is {"type":"http","url":"<the server's URL>"} (no headers or environment variables, and no token in the URL: they would show in the process list). The login stays with that name and URL.`
  }
}

// ---- Slice 19c: plugins ----

/** The fixed text of the plugin sheet (spec). */
export const PLUGIN_WARNING = 'A plugin runs code on this machine with your rights. Install only what you trust.'

const MAX_SOURCE = 2000

/**
 * Why a marketplace source cannot be used, or null. Mirrors `parseMarketplaceSource` in `src/main/plugins/accountPlugins.ts`, which is the rule
 * that counts (`tests/accountExtensionsUi.test.ts` runs both over the same cases): a source is an argument of a command, so no secret may be in it.
 */
export function sourceProblem(input: string): string | null {
  const source = input.trim()
  if (source === '' || source.length > MAX_SOURCE || CONTROL.test(source)) return `A marketplace source is one line of at most ${MAX_SOURCE} characters.`
  if (source.startsWith('-')) return 'A marketplace source cannot start with "-".'
  if (/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(source)) {
    let url: URL
    try {
      url = new URL(source)
    } catch {
      return 'That address is not valid.'
    }
    if (url.username !== '' || url.password !== '') return 'The address must not hold a user name, a password or a token. Authenticate git in a terminal instead.'
    if (url.search !== '') return 'The address must not have a query string: it could carry a token, and the address is visible in the process list.'
  }
  return null
}

export interface PluginRow {
  key: string
  id: string
  name: string
  marketplace: string
  version: string | null
  enabled: boolean
  /** Two plugins of one name are installed (they are both `<name>@inline` in a session), or null. */
  note: string | null
}

/** The account's plugins by name, flagging two of one name (decision 115). */
export function pluginRows(plugins: readonly AccountPlugin[]): PluginRow[] {
  return [...plugins]
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.id < b.id ? -1 : 1))
    .map((p) => {
      const same = plugins.filter((o) => o.name === p.name && o.id !== p.id)
      return {
        key: `plugin:${p.id}`,
        id: p.id,
        name: p.name,
        marketplace: p.marketplace,
        version: p.version,
        enabled: p.enabled,
        note: same.length > 0 ? `${same.map((o) => o.id).join(' and ')} has the same name. A session cannot tell them apart and saved options are not passed. Uninstall one.` : null
      }
    })
}

export interface AvailableRow extends AvailablePlugin {
  key: string
  canInstall: boolean
  /** Why Install is off, or null. */
  reason: string | null
}

/** Install is off for what is installed, and for a name that is installed from another marketplace (it would collide, decision 115). */
export function availableRows(available: readonly AvailablePlugin[], installed: readonly AccountPlugin[]): AvailableRow[] {
  return available.map((a) => {
    const other = installed.find((p) => p.name === a.name && p.id !== a.id)
    const reason = a.installed || installed.some((p) => p.id === a.id) ? 'Already installed on this account.' : other ? `A plugin named ${a.name} is already installed from ${other.marketplace} (${other.id}). Uninstall it first.` : null
    return { ...a, key: `available:${a.id}`, canInstall: reason === null, reason }
  })
}

export interface AvailableGroup {
  marketplace: string
  rows: AvailableRow[]
}

export function groupAvailable(rows: readonly AvailableRow[]): AvailableGroup[] {
  const by = new Map<string, AvailableRow[]>()
  for (const row of rows) by.set(row.marketplace, [...(by.get(row.marketplace) ?? []), row])
  return [...by.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([marketplace, list]) => ({ marketplace, rows: [...list].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) }))
}

/** A sensitive option is kept by the CLI in the keychain, which Claunes does not touch (decision 115): it is set in a terminal. */
export function configureHint(configDir: string, id: string): string {
  return `CLAUDE_CONFIG_DIR=${shellQuote(configDir)} claude plugin configure ${id}`
}

export function uninstallNote(): string {
  return 'Takes effect in new sessions. Sessions that are running keep the plugin until they end.'
}

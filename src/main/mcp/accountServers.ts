import { randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { AccountMcpServerInput, McpServerOption } from '../../shared/contracts'
import { log } from '../platform/log'
import { renameWithRetry } from '../platform/renameRetry'
import { transportOf } from './servers'
import { serverHasSecrets } from './secrets'

/**
 * Slice 19b, decisions 62, 63, 80 and 113: the MCP servers added to an ACCOUNT. They live in one file written by Claunes,
 * `<CLAUNES_HOME>/accounts/<id>/mcp-servers.json` (0600, folder 0700), an object of server name to config, outside the
 * account's config dir: Claunes writes nothing into a config dir, and the archive never copies this file. A session gets the
 * configs through the run files of decision 80, so no value is ever a command-line argument.
 *
 * Nothing here quotes a value: errors name the file or the rule, never the content (the file and the input hold secrets).
 */

export const ACCOUNT_SERVERS_SOURCE = 'this account'
const FILE_NAME = 'mcp-servers.json'

/** The input is refused: a rule of the form, or a name that is taken or missing. The message is safe to show. */
export class AccountServersError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AccountServersError'
  }
}

/** The file exists but is not a usable object of servers. Named by file name, never quoted. */
export class AccountServersCorruptError extends Error {
  constructor(reason: string) {
    super(`The MCP servers file of this account (${FILE_NAME}) ${reason}. Claunes will not overwrite it: fix or remove that file.`)
    this.name = 'AccountServersCorruptError'
  }
}

const NAME = /^[A-Za-z0-9_-]{1,64}$/
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,99}$/
const HEADER_NAME = /^[A-Za-z0-9_-]{1,100}$/
const CONTROL = /[\u0000-\u001f\u007f]/
const LINE_BREAK_OR_NUL = /[\r\n\u0000]/
const RESERVED = new Set(['__proto__'])
const MAX_ARGS = 100
const MAX_ARG = 2000
const MAX_PAIRS = 50
const MAX_VALUE = 8000
const MAX_COMMAND = 1000
const MAX_URL = 2000

const isPlainObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const has = (object: object, key: string): boolean => Object.prototype.hasOwnProperty.call(object, key)

function pairs(raw: unknown, what: 'env' | 'headers'): Record<string, string> | undefined {
  if (raw === undefined) return undefined
  const label = what === 'env' ? 'environment variable' : 'header'
  if (!isPlainObject(raw)) throw new AccountServersError(`The ${label}s must be a list of name and value.`)
  const entries = Object.entries(raw)
  if (entries.length > MAX_PAIRS) throw new AccountServersError(`At most ${MAX_PAIRS} ${label}s.`)
  for (const [key, value] of entries) {
    if (RESERVED.has(key) || !(what === 'env' ? ENV_NAME : HEADER_NAME).test(key)) throw new AccountServersError(`A ${label} name is not valid.`)
    if (typeof value !== 'string' || value.length > MAX_VALUE) throw new AccountServersError(`A ${label} value must be text of at most ${MAX_VALUE} characters.`)
    if (what === 'headers' ? LINE_BREAK_OR_NUL.test(value) : value.includes('\u0000')) throw new AccountServersError(`A ${label} value must not hold a line break.`)
  }
  return entries.length > 0 ? Object.fromEntries(entries as [string, string][]) : undefined
}

/**
 * The renderer is untrusted: returns exactly the fields of one transport, trimmed, or throws `AccountServersError`.
 * A URL with userinfo is refused (a secret belongs in a header). A query string is allowed; the server then counts as holding secrets.
 */
export function parseServerInput(input: unknown): AccountMcpServerInput {
  if (!isPlainObject(input)) throw new AccountServersError('Invalid MCP server data.')
  const name = input['name']
  if (typeof name !== 'string' || !NAME.test(name) || RESERVED.has(name)) throw new AccountServersError('The name must be 1 to 64 letters, digits, "_" or "-".')
  const transport = input['transport']
  if (transport !== 'stdio' && transport !== 'http' && transport !== 'sse') throw new AccountServersError('The transport must be stdio, http or sse.')
  const foreign = transport === 'stdio' ? ['url', 'headers'] : ['command', 'args', 'env']
  if (foreign.some((key) => input[key] !== undefined)) throw new AccountServersError(`That field does not belong to a ${transport} server.`)

  if (transport === 'stdio') {
    const command = typeof input['command'] === 'string' ? input['command'].trim() : ''
    if (command === '' || command.length > MAX_COMMAND || CONTROL.test(command)) throw new AccountServersError('A stdio server needs a command (one line, at most 1000 characters).')
    const args = input['args']
    if (args !== undefined) {
      if (!Array.isArray(args) || args.length > MAX_ARGS || args.some((a) => typeof a !== 'string' || a.length > MAX_ARG)) {
        throw new AccountServersError(`The arguments must be at most ${MAX_ARGS} lines of text of at most ${MAX_ARG} characters.`)
      }
    }
    const env = pairs(input['env'], 'env')
    return { name, transport, command, ...(args && args.length > 0 ? { args: args as string[] } : {}), ...(env ? { env } : {}) }
  }

  const raw = typeof input['url'] === 'string' ? input['url'].trim() : ''
  let url: URL | undefined
  try {
    url = raw !== '' && raw.length <= MAX_URL ? new URL(raw) : undefined
  } catch {
    url = undefined
  }
  if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) throw new AccountServersError('An http or sse server needs an http: or https: URL.')
  if (url.username !== '' || url.password !== '') throw new AccountServersError('The URL must not hold a user name or password. Put a token in a header instead.')
  const headers = pairs(input['headers'], 'headers')
  return { name, transport, url: raw, ...(headers ? { headers } : {}) }
}

/** The config as stored (and as the SDK's `mcpServers` expects it). */
function configOf(server: AccountMcpServerInput): Record<string, unknown> {
  if (server.transport === 'stdio') return { type: 'stdio', command: server.command, ...(server.args ? { args: server.args } : {}), ...(server.env ? { env: server.env } : {}) }
  return { type: server.transport, url: server.url, ...(server.headers ? { headers: server.headers } : {}) }
}

type Servers = Record<string, Record<string, unknown>>

/** The whole file, `{}` when there is none. Throws `AccountServersCorruptError` for anything that is not an object of objects. */
function readServers(file: string): Servers {
  if (!existsSync(file)) return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    throw new AccountServersCorruptError('is not valid JSON') // V8 quotes a snippet of the input in a syntax error: not forwarded
  }
  if (!isPlainObject(parsed)) throw new AccountServersCorruptError('is not a JSON object')
  for (const value of Object.values(parsed)) if (!isPlainObject(value)) throw new AccountServersCorruptError('holds an entry that is not a server')
  return parsed as Servers
}

/** Temp file in the same folder (0600), then rename: a reader sees the old or the new file, never half of one. Folder 0700, as `runFiles.ts`. */
function writeServers(file: string, servers: Servers): void {
  const dir = dirname(file)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  chmodSync(dir, 0o700) // mkdir honours the umask and leaves an existing folder alone
  const temp = join(dir, `.${FILE_NAME}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`)
  try {
    writeFileSync(temp, JSON.stringify(servers), { mode: 0o600, flag: 'wx' })
    chmodSync(temp, 0o600)
    renameWithRetry(temp, file)
  } catch (error) {
    rmSync(temp, { force: true })
    throw error
  }
}

const urlHasQuery = (config: Record<string, unknown>): boolean => {
  const url = config['url']
  if (typeof url !== 'string') return false
  try {
    return new URL(url).search !== ''
  } catch {
    return false
  }
}

function factsOf(servers: Servers): McpServerOption[] {
  return Object.entries(servers)
    .map(([name, config]) => ({ name, source: ACCOUNT_SERVERS_SOURCE, transport: transportOf(config), hasSecrets: serverHasSecrets(config) || urlHasQuery(config) }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
}

/** Names, transport and `hasSecrets` only: values never leave main. Throws `AccountServersCorruptError`. */
export function listAccountServers(file: string): McpServerOption[] {
  return factsOf(readServers(file))
}

/** Validates, then adds. A name the account already has is refused (remove it first); a corrupt file is never overwritten. */
export function addAccountServer(file: string, input: unknown): McpServerOption[] {
  const server = parseServerInput(input)
  const servers = readServers(file)
  if (has(servers, server.name)) throw new AccountServersError('This account already has a server with that name. Remove it first.')
  const next: Servers = { ...servers }
  Object.defineProperty(next, server.name, { value: configOf(server), enumerable: true, writable: true, configurable: true })
  writeServers(file, next)
  log('info', 'mcp', 'MCP server added to an account', { name: server.name, transport: server.transport })
  return factsOf(next)
}

/** Edits the file in place: no Trash copy and no backup, so no secret is left behind. */
export function removeAccountServer(file: string, name: unknown): McpServerOption[] {
  if (typeof name !== 'string' || !NAME.test(name)) throw new AccountServersError('Invalid server name.')
  const servers = readServers(file)
  if (!has(servers, name)) throw new AccountServersError('This account has no server with that name.')
  const next: Servers = Object.fromEntries(Object.entries(servers).filter(([key]) => key !== name))
  writeServers(file, next)
  log('info', 'mcp', 'MCP server removed from an account', { name })
  return factsOf(next)
}

/** For the session start: the configs by name, values included (they go to the 0600 run file of decision 80). Throws `AccountServersCorruptError`. */
export function readAccountServerConfigs(file: string): Record<string, unknown> {
  return readServers(file)
}

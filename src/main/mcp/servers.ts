import { homedir } from 'node:os'
import { join } from 'node:path'
import type { McpServerOption } from '../../shared/contracts'
import { log } from '../platform/log'
import { McpReadError, readUserServers } from './read'
import { serverHasSecrets } from './secrets'

/**
 * Decision 63: the user-scope MCP servers a profile can select live in `~/.claude.json` and `~/.claude/.claude.json`.
 * Claunes only READS them. The file order below is the precedence: a name in both files comes from the first.
 */
const SOURCES = [
  { label: '~/.claude.json', rel: ['.claude.json'] },
  { label: '~/.claude/.claude.json', rel: ['.claude', '.claude.json'] }
] as const

export function transportOf(config: unknown): McpServerOption['transport'] {
  if (typeof config !== 'object' || config === null) return 'other'
  const record = config as Record<string, unknown>
  const type = record['type']
  if (type === 'http' || type === 'sse' || type === 'stdio') return type
  if (type === undefined && typeof record['command'] === 'string') return 'stdio'
  return 'other'
}

/** Every readable source with its servers, in precedence order. An unreadable file is logged by name and skipped. */
function readSources(home: string): { label: string; servers: Record<string, unknown> }[] {
  const out: { label: string; servers: Record<string, unknown> }[] = []
  for (const source of SOURCES) {
    try {
      out.push({ label: source.label, servers: readUserServers(join(home, ...source.rel)) })
    } catch (error) {
      if (!(error instanceof McpReadError)) throw error
      log('warn', 'mcp', 'unreadable MCP config skipped', { source: source.label })
    }
  }
  return out
}

/** Names, source file, transport and `hasSecrets`, sorted by name. Values never leave this module (nor main). */
export function listMcpServers(home: string = homedir()): McpServerOption[] {
  const seen = new Map<string, McpServerOption>()
  for (const { label, servers } of readSources(home)) {
    for (const [name, config] of Object.entries(servers)) {
      if (seen.has(name)) continue
      seen.set(name, { name, source: label, transport: transportOf(config), hasSecrets: serverHasSecrets(config) })
    }
  }
  return [...seen.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
}

/**
 * For the session manager (slice 14b): the configs of the selected servers, read at session start and handed to the run as an owner-only file (decision 80).
 * A name that no longer exists is left out (logged by name only).
 */
export function readMcpServerConfigs(names: readonly string[], home: string = homedir()): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  if (names.length === 0) return result
  const sources = readSources(home)
  for (const name of names) {
    const holder = sources.find((s) => Object.prototype.hasOwnProperty.call(s.servers, name))
    if (holder) result[name] = holder.servers[name]
    else log('warn', 'mcp', 'selected MCP server not found', { name })
  }
  return result
}

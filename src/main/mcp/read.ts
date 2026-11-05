import { existsSync, readFileSync } from 'node:fs'

/** Thrown for an unreadable or malformed config file. The message names the file, never its content. */
export class McpReadError extends Error {
  constructor(file: string, reason: string) {
    super(`Cannot read MCP servers from ${file}: ${reason}`)
    this.name = 'McpReadError'
  }
}

/**
 * Reads the user-scope servers (`mcpServers`) of one `.claude.json` (docs/SDK-FACTS.md, "Config files per config dir").
 * Read-only; only that key is returned and no value is logged. A missing file means no servers.
 * JSON syntax errors are not forwarded: V8 quotes a snippet of the input in them, and the file holds secrets.
 */
export function readUserServers(configFile: string): Record<string, unknown> {
  if (!existsSync(configFile)) return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(configFile, 'utf8'))
  } catch {
    throw new McpReadError(configFile, 'not valid JSON')
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new McpReadError(configFile, 'not a JSON object')
  const servers = (parsed as Record<string, unknown>)['mcpServers']
  if (servers === undefined) return {}
  if (typeof servers !== 'object' || servers === null || Array.isArray(servers)) throw new McpReadError(configFile, 'mcpServers is not an object')
  return servers as Record<string, unknown>
}

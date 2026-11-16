import type { CodexMcpServer } from './setup'

/**
 * Slice 73a, B3 (P6): a Claude MCP server config as Codex's `config.mcp_servers.<name>`, or the reason it was left out. Values go through
 * as they are; nothing here logs a config (it may hold secrets, decision 80).
 */
const NAME = /^[A-Za-z0-9_-]{1,64}$/

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isStringList = (value: unknown): value is string[] => Array.isArray(value) && value.every((v) => typeof v === 'string')
const isStringMap = (value: unknown): value is Record<string, string> => isObject(value) && Object.values(value).every((v) => typeof v === 'string')

export function toCodexServer(name: string, config: unknown): CodexMcpServer | { skip: string } {
  const other = { skip: `MCP server ${name} has a setting Codex cannot use; it was left out.` }
  if (!NAME.test(name) || !isObject(config)) return other
  const type = config['type']
  if (type === 'sse') return { skip: `MCP server ${name} uses SSE, which Codex does not support; it was left out.` }
  if (type === 'http') {
    const url = config['url']
    if (typeof url !== 'string' || url === '') return other
    const headers = config['headers']
    return { url, ...(isStringMap(headers) && Object.keys(headers).length > 0 ? { http_headers: headers } : {}) }
  }
  if (type === undefined || type === 'stdio') {
    const command = config['command']
    if (typeof command !== 'string' || command === '') return other
    const args = config['args']
    const env = config['env']
    return { command, ...(isStringList(args) && args.length > 0 ? { args } : {}), ...(isStringMap(env) && Object.keys(env).length > 0 ? { env } : {}) }
  }
  return other
}

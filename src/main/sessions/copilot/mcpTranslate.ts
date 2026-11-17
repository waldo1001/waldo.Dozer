import type { CopilotMcpServer } from './setup'

/**
 * Slice 82b, B2 (P1, P2, P17): a Claude MCP server config as a Copilot `mcpServers` entry, or the reason it was left out. Values go through
 * as they are; nothing here logs a config (it may hold secrets, decision 80). `tools`, `timeout` and `workingDirectory` are never set.
 */
const NAME = /^[A-Za-z0-9_-]{1,64}$/

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isStringList = (value: unknown): value is string[] => Array.isArray(value) && value.every((v) => typeof v === 'string')
const isStringMap = (value: unknown): value is Record<string, string> => isObject(value) && Object.values(value).every((v) => typeof v === 'string')

export function toCopilotServer(name: string, config: unknown): CopilotMcpServer | { skip: string } {
  const other = { skip: `MCP server ${name} has a setting Copilot cannot use; it was left out.` }
  if (!NAME.test(name) || !isObject(config)) return other
  const type = config['type']
  if (type === 'http' || type === 'sse') {
    const url = config['url']
    if (typeof url !== 'string' || url === '') return other
    const headers = config['headers']
    return { type, url, ...(isStringMap(headers) && Object.keys(headers).length > 0 ? { headers } : {}) }
  }
  if (type === undefined || type === 'stdio') {
    const command = config['command']
    if (typeof command !== 'string' || command === '') return other
    const args = config['args']
    const env = config['env']
    return { type: 'stdio', command, ...(isStringList(args) && args.length > 0 ? { args } : {}), ...(isStringMap(env) && Object.keys(env).length > 0 ? { env } : {}) }
  }
  return other
}

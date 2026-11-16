import type { ConnectorView, ContextUsageView } from '../../../shared/contracts'

/**
 * Slice 76a, B2 and B3 (decisions 803-805): what a Codex session's right panel shows. Pure; the runner keeps the data.
 */
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** B2.2 (P5): one bar, the last turn's token total against the model's context window; no compaction figure. `null` before the first token report. */
export function contextView(usage: { used: number; max: number; at: string } | null, live: boolean): ContextUsageView | null {
  if (!usage || !(usage.max > 0)) return null
  const used = Math.max(0, usage.used)
  const free = Math.max(0, usage.max - used)
  return {
    percentage: Math.min(100, Math.round((100 * used) / usage.max)),
    totalTokens: used,
    maxTokens: usage.max,
    untilAutoCompact: null,
    categories: [
      ...(used > 0 ? [{ id: 'used', name: 'Used', tokens: used, kind: 'used' as const }] : []),
      ...(free > 0 ? [{ id: 'free', name: 'Free', tokens: free, kind: 'free' as const }] : [])
    ],
    mcpTools: [],
    memoryFiles: [],
    at: usage.at,
    live
  }
}

/** The `last` token breakdown of `thread/tokenUsage/updated` (CODEX-FACTS L-5), read defensively: the context size is `totalTokens`, else input plus output. */
export function tokenReport(params: unknown): { used: number; max: number } | null {
  if (!isObject(params) || !isObject(params['tokenUsage'])) return null
  const usage = params['tokenUsage']
  const last = usage['last']
  const max = usage['modelContextWindow']
  if (!isObject(last) || typeof max !== 'number' || !(max > 0)) return null
  const total = last['totalTokens']
  const input = last['inputTokens']
  const output = last['outputTokens']
  const used = typeof total === 'number' ? total : typeof input === 'number' && typeof output === 'number' ? input + output : null
  return used === null || !Number.isFinite(used) ? null : { used, max }
}

const CODEX_APPS = 'codex_apps'
const ACCOUNT_SOURCE = 'this account'
const CHATGPT_SOURCE = 'ChatGPT'

function stateOf(entry: Record<string, unknown>): ConnectorView['state'] {
  const auth = entry['authStatus']
  if (typeof auth === 'string' && auth !== 'unsupported' && /not.?logged.?in/i.test(auth)) return 'needs-auth'
  switch (entry['runtimeStatus']) {
    case 'connected':
    case 'ready':
      return 'connected'
    case 'starting':
      return 'pending'
    case 'failed':
    case 'cancelled':
      return 'failed'
    default:
      return 'pending'
  }
}

/** The tool names of an entry: Codex's `tools` is a map keyed by tool name; an array of names or `{ name }` rows is read too. */
function toolNames(tools: unknown): string[] {
  if (Array.isArray(tools)) return tools.flatMap((tool) => (typeof tool === 'string' ? [tool] : isObject(tool) && typeof tool['name'] === 'string' ? [tool['name']] : []))
  return isObject(tools) ? Object.keys(tools) : []
}

/**
 * B2.3 (P6): `mcpServerStatus/list` (`{ data, nextCursor }`, X-9) as connector rows. Without an answer (`null`: no process or thread yet) the configured
 * servers are `not_started`. `source`: ChatGPT for `codex_apps`, `this account` for an account server, null for a profile server.
 */
export function connectorViews(data: unknown, configured: { profile: string[]; account: string[] }): ConnectorView[] {
  const sourceOf = (name: string): string | null => (name === CODEX_APPS ? CHATGPT_SOURCE : configured.account.includes(name) ? ACCOUNT_SOURCE : null)
  const rows = isObject(data) && Array.isArray(data['data']) ? data['data'] : null
  if (rows === null) {
    return [...new Set([...configured.profile, ...configured.account])].map((name) => ({ name, state: 'not_started', source: sourceOf(name), tools: [], error: null }))
  }
  return rows.flatMap((row): ConnectorView[] => {
    if (!isObject(row) || typeof row['name'] !== 'string') return []
    const name = row['name']
    return [{ name, state: stateOf(row), source: sourceOf(name), tools: toolNames(row['tools']), error: typeof row['toolsError'] === 'string' && row['toolsError'] !== '' ? row['toolsError'] : null }]
  })
}

import type { ConnectorView, ContextUsageView } from '../../../shared/contracts'

/**
 * Slice 81a, B3 (P9, P10): what a Copilot session's right panel shows. Pure; the runner keeps the data. Read defensively: `session.usage_info`,
 * `session.usage_checkpoint` and `session.rpc.mcp.list` are typed in SDK 1.0.34 but only partly seen live.
 */
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

export interface CopilotContextInfo {
  current: number
  limit: number
  system: number | null
  conversation: number | null
  tools: number | null
  at: string
}

/** B3.1: the last `session.usage_info`; `null` without finite `currentTokens` and a positive `tokenLimit`. */
export function usageInfoOf(data: unknown, at: string): CopilotContextInfo | null {
  if (!isObject(data) || !finite(data['currentTokens']) || !finite(data['tokenLimit']) || !(data['tokenLimit'] > 0)) return null
  const count = (value: unknown): number | null => (finite(value) ? value : null)
  return {
    current: data['currentTokens'],
    limit: data['tokenLimit'],
    system: count(data['systemTokens']),
    conversation: count(data['conversationTokens']),
    tools: count(data['toolDefinitionsTokens']),
    at
  }
}

/** B3.2: `session.usage_checkpoint.totalNanoAiu` in AI credits (10^9 nano AIU = 1 credit). */
export function creditsOf(data: unknown): number | null {
  if (!isObject(data)) return null
  const nano = data['totalNanoAiu']
  return finite(nano) && nano >= 0 ? nano / 1_000_000_000 : null
}

/** B3.3: one bar with Copilot's own breakdown and no auto-compact figure; `null` before the first report. */
export function copilotContextView(info: CopilotContextInfo | null, credits: number | null, live: boolean): ContextUsageView | null {
  if (!info) return null
  const { current, limit } = info
  const categories: ContextUsageView['categories'] = []
  const add = (id: string, name: string, tokens: number, kind: 'used' | 'free'): void => {
    if (tokens > 0) categories.push({ id, name, tokens, kind })
  }
  if (info.system === null && info.tools === null && info.conversation === null) {
    add('used', 'Used', current, 'used')
  } else {
    add('system_prompt', 'System', info.system ?? 0, 'used')
    add('system_tools', 'Tools', info.tools ?? 0, 'used')
    add('messages', 'Conversation', info.conversation ?? 0, 'used')
    add('other', 'Other', current - ((info.system ?? 0) + (info.tools ?? 0) + (info.conversation ?? 0)), 'used')
  }
  add('free_space', 'Free', limit - current, 'free')
  return {
    percentage: Math.min(100, Math.round((100 * current) / limit)),
    totalTokens: current,
    maxTokens: limit,
    untilAutoCompact: null,
    categories,
    mcpTools: [],
    memoryFiles: [],
    at: info.at,
    live,
    ...(credits !== null ? { aiCreditsUsed: credits } : {})
  }
}

const STATES = new Map<string, ConnectorView['state']>([
  ['connected', 'connected'],
  ['failed', 'failed'],
  ['needs-auth', 'needs-auth'],
  ['pending', 'pending'],
  ['disabled', 'disabled'],
  ['stopped', 'not_started']
])

const SOURCES = new Map<string, string>([
  ['builtin', 'Copilot built-in'],
  ['account', 'GitHub account'],
  ['workspace', 'project folder'],
  ['plugin', 'plugin'],
  ['managed', 'managed'],
  ['user', 'Copilot settings']
])

/** B3.5: the `mcp.list` answer (`{ servers }`) as connector rows, in the order given; `not_configured` servers are left out; tools are filled by `withTools`. */
export function copilotConnectorViews(list: unknown): ConnectorView[] {
  const servers = isObject(list) && Array.isArray(list['servers']) ? list['servers'] : []
  return servers.flatMap((server): ConnectorView[] => {
    if (!isObject(server) || typeof server['name'] !== 'string') return []
    const status = server['status']
    if (status === 'not_configured') return []
    const source = server['source']
    const error = server['error']
    return [
      {
        name: server['name'],
        state: (typeof status === 'string' ? STATES.get(status) : undefined) ?? 'pending',
        source: (typeof source === 'string' ? SOURCES.get(source) : undefined) ?? null,
        tools: [],
        error: typeof error === 'string' && error !== '' ? error : null
      }
    ]
  })
}

/** B3.5: the tool names of each server put in its row; a row without an entry keeps its tools. */
export function withTools(rows: ConnectorView[], names: Map<string, string[]>): ConnectorView[] {
  return rows.map((row) => (names.has(row.name) ? { ...row, tools: names.get(row.name)! } : row))
}

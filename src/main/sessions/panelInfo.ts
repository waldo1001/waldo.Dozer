import type { McpServerStatus, SDKControlGetContextUsageResponse } from '@anthropic-ai/claude-agent-sdk'
import type { ConnectorView, ContextUsageView, IsoDate } from '../../shared/contracts'

/**
 * Slice 17c: pure mapping from SDK answers to what the right panel shows. Only what the panel needs is copied: the SDK's `color` and
 * `gridRows` are ignored, and a server's `config` (it can hold env values and headers) never leaves this file.
 */

/** The source text of a server added to the session's account (decision 113). */
export const ACCOUNT_SOURCE = 'this account'

/** `summary` detail of `getContextUsage` (P-1: it fills `id`, `kind` and the tokens). */
export function toContextUsageView(response: SDKControlGetContextUsageResponse, at: IsoDate): ContextUsageView {
  const categories = (response.categories ?? [])
    .filter((row) => row.tokens > 0)
    .map((row) => ({ id: row.id ?? null, name: row.name, tokens: row.tokens, kind: row.kind }))
  const byServer = new Map<string, { serverName: string; count: number; tokens: number }>()
  for (const tool of response.mcpTools ?? []) {
    const entry = byServer.get(tool.serverName) ?? { serverName: tool.serverName, count: 0, tokens: 0 }
    entry.count += 1
    entry.tokens += tool.tokens
    byServer.set(tool.serverName, entry)
  }
  const threshold = response.autoCompactThreshold
  return {
    percentage: response.percentage,
    totalTokens: response.totalTokens,
    maxTokens: response.rawMaxTokens,
    untilAutoCompact: response.isAutoCompactEnabled && threshold !== undefined ? Math.max(0, threshold - response.totalTokens) : null,
    categories,
    mcpTools: [...byServer.values()],
    memoryFiles: (response.memoryFiles ?? []).map((file) => ({ path: file.path, type: file.type, tokens: file.tokens })),
    at,
    live: true
  }
}

/** An account's server wins a name clash (decision 113), so its name decides the source. */
export function toConnectorView(status: McpServerStatus, accountServerNames: ReadonlySet<string>): ConnectorView {
  return {
    name: status.name,
    state: status.status,
    source: accountServerNames.has(status.name) ? ACCOUNT_SOURCE : (status.source ?? null),
    tools: status.tools?.map((tool) => tool.name) ?? [],
    error: status.error ?? null
  }
}

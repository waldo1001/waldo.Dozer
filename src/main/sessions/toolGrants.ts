import type { SessionId } from '../../shared/contracts'

/** Slice 111 (B1): the longest tool name that can be granted. */
export const GRANTABLE_MAX = 256

/** Dozer's own servers: the link server (`LINK_SERVER`, its start session and schedule tools raise their own cards) the help server (slice 152b, read-only, no card) the Assistant's server (slice 152d, a card every time, never a grant: P1 of 152d) and an operator's server (slice 212, B2.5, the same); they are not connectors (P1 of the coder). */
const OWN_SERVER_PREFIXES = ['mcp__dozer-links__', 'mcp__dozer-help__', 'mcp__dozer-assistant__', 'mcp__dozer-operator__'] as const

/** Slice 111 (B1): only connector tools (`mcp__...`) can be granted, for a session or for an account. Dozer's own link tools never can. */
export function isGrantableTool(toolName: string): boolean {
  return typeof toolName === 'string' && toolName.startsWith('mcp__') && toolName.length <= GRANTABLE_MAX && !OWN_SERVER_PREFIXES.some((prefix) => toolName.startsWith(prefix))
}

/** Slice 111 (B2): "Allow for this session" on a connector tool, by exact tool name. In memory only, until Dozer quits (decision 1267). */
export class SessionToolGrants {
  private readonly grants = new Map<SessionId, Set<string>>()

  add(sessionId: SessionId, toolName: string): void {
    const set = this.grants.get(sessionId) ?? new Set<string>()
    set.add(toolName)
    this.grants.set(sessionId, set)
  }

  has(sessionId: SessionId, toolName: string): boolean {
    return this.grants.get(sessionId)?.has(toolName) ?? false
  }
}

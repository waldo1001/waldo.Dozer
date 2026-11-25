import type { SessionId } from '../../shared/contracts'

/** Slice 111 (B1): the longest tool name that can be granted. */
export const GRANTABLE_MAX = 256

/** Claunes's own link server (`LINK_SERVER`): its tools (start session, schedules) raise their own approval cards; they are not connectors (P1 of the coder). */
const OWN_SERVER_PREFIX = 'mcp__claunes-links__'

/** Slice 111 (B1): only connector tools (`mcp__...`) can be granted, for a session or for an account. Claunes's own link tools never can. */
export function isGrantableTool(toolName: string): boolean {
  return typeof toolName === 'string' && toolName.startsWith('mcp__') && toolName.length <= GRANTABLE_MAX && !toolName.startsWith(OWN_SERVER_PREFIX)
}

/** Slice 111 (B2): "Allow for this session" on a connector tool, by exact tool name. In memory only, until Claunes quits (decision 1267). */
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

import type { SessionId } from '../../../shared/contracts'
import { operatorOfPath } from '../../../shared/operators'
import type { RemoteOpenGroup, RemoteOperatorGroup, RemoteStatus } from '../../../shared/remote'

/** Slice 127c (decision 1496): the heading of the section under Scheduled. */
export const REMOTE_HEADING = 'Remote'

/** Where a row opens: `hostId` null is This Mac. */
export interface OpenTarget {
  hostId: string | null
  sessionId: SessionId
}

/** Decision 1496: the section shows only when at least one host (or This Mac while attached) has a group. */
export function remoteSectionVisible(groups: readonly RemoteOpenGroup[]): boolean {
  return groups.length > 0
}

/** Slice 131 (P2): the pill on the Remote header, every open session listed or cut, over all groups. */
export function remoteOpenCount(groups: readonly RemoteOpenGroup[]): number {
  return groups.reduce((sum, g) => sum + g.sessions.length + g.more, 0)
}

/**
 * Slice 221 (B2, P5, P6; amends decision 1491): a conversation of another Mac's operator is listed under that operator only. A group the
 * filter empties, with nothing cut, is left out.
 */
export function withoutOperatorConversations(groups: readonly RemoteOpenGroup[], operatorGroups: readonly RemoteOperatorGroup[]): RemoteOpenGroup[] {
  return groups.flatMap((group) => {
    const entry = group.hostId === null ? undefined : operatorGroups.find((o) => o.hostId === group.hostId)
    if (!entry) return [group]
    const kept = group.sessions.filter((s) => operatorOfPath(entry.operators, s.projectPath) === undefined)
    if (kept.length === group.sessions.length) return [group]
    return kept.length > 0 || group.more > 0 ? [{ ...group, sessions: kept }] : []
  })
}

/** What a group shows under its name: its rows, or one line (and `Retry` for an unreachable host). */
export function groupBody(group: RemoteOpenGroup): { kind: 'rows' | 'line'; line: string | null; retry: boolean } {
  if (group.state === 'connecting') return { kind: 'line', line: `Connecting to ${group.name}…`, retry: false }
  if (group.state === 'unreachable') return { kind: 'line', line: `${group.name} is not reachable.`, retry: true }
  // Slice 134b (P15): everything open merged into spaces and only cut rows are left: the more line alone.
  if (group.sessions.length === 0 && group.more > 0) return { kind: 'rows', line: null, retry: false }
  if (group.sessions.length === 0) return { kind: 'line', line: `Nothing open on ${group.name}.`, retry: false }
  return { kind: 'rows', line: null, retry: false }
}

/** Decision 1498: below the rows of a group that was cut at 20. */
export function moreLine(group: RemoteOpenGroup): string | null {
  return group.more > 0 ? `and ${group.more} more on ${group.name}` : null
}

/** The side the window shows now: the attached host's id, or null for This Mac (also while connecting or failed). */
export function shownHostId(status: RemoteStatus): string | null {
  return status.showsHost ? status.hostId : null
}

/** Slice 134b: the remote row the route has open inline, for the highlight in the Remote section and in the spaces. */
export function selectedRemoteOf(route: { kind: string; [key: string]: unknown }): { hostId: string | null; sessionId: string } | null {
  return route.kind === 'remote-session' ? { hostId: (route['hostId'] as string | null | undefined) ?? null, sessionId: String(route['sessionId']) } : null
}

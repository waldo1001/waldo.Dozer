import type { SessionId } from '../../../shared/contracts'
import type { RemoteOpenGroup, RemoteStatus } from '../../../shared/remote'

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

/** What a group shows under its name: its rows, or one line (and `Retry` for an unreachable host). */
export function groupBody(group: RemoteOpenGroup): { kind: 'rows' | 'line'; line: string | null; retry: boolean } {
  if (group.state === 'connecting') return { kind: 'line', line: `Connecting to ${group.name}…`, retry: false }
  if (group.state === 'unreachable') return { kind: 'line', line: `${group.name} is not reachable.`, retry: true }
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

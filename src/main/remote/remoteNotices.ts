import type { SessionId, SessionSummary } from '../../shared/contracts'
import { waitingCount } from '../overview/dockBadge'

/**
 * Slice 122f (B6.7): this Mac's own sessions notify only while the window shows this Mac and no other Mac is attached to it as a host
 * (decision 1431: nobody reads the host's screen while working from the laptop).
 */
export function localNotifyAllowed(state: { showsHost: boolean; hostClients: number }): boolean {
  return !state.showsHost && state.hostClients === 0
}

/** B6.7 (decision 1432): the dock badge counts this Mac's waiting sessions plus, while the window shows a host, the host's. */
export function badgeCount(local: readonly SessionSummary[], host: readonly SessionSummary[], showsHost: boolean): number {
  return waitingCount(local) + (showsHost ? waitingCount(host) : 0)
}

/**
 * B6.8: the one notice after a catch-up. A session of the catch-up list that waits now and did not wait in the host map before counts;
 * `null` when none does.
 */
export function catchUpNotice(before: ReadonlyMap<SessionId, SessionSummary>, now: readonly SessionSummary[], name: string): { title: string; body: string } | null {
  const fresh = now.filter((s) => s.origin === 'claunes' && s.status === 'waiting' && before.get(s.id)?.status !== 'waiting').length
  if (fresh === 0) return null
  return { title: 'Claunes Agents', body: fresh === 1 ? `1 session on ${name} needs you` : `${fresh} sessions on ${name} need you` }
}

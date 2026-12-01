import type { SessionId, SessionSummary } from '../../shared/contracts'
import { needsMe } from '../../shared/sessionState'
import { waitingCount } from '../overview/dockBadge'

/**
 * Slice 122f (B6.7): this Mac's own sessions notify only while the window shows this Mac and no other Mac is attached to it as a host
 * (decision 1431: nobody reads the host's screen while working from the laptop).
 */
export function localNotifyAllowed(state: { showsHost: boolean; hostClients: number }): boolean {
  return !state.showsHost && state.hostClients === 0
}

/**
 * B6.7 (decision 1432): the dock badge counts this Mac's waiting sessions plus, while the window shows a host, the host's.
 * Slice 127b (decision 1494): and the waiting sessions of the hosts watched in the background.
 */
export function badgeCount(local: readonly SessionSummary[], host: readonly SessionSummary[], showsHost: boolean, watched: readonly SessionSummary[] = []): number {
  return waitingCount(local) + (showsHost ? waitingCount(host) : 0) + waitingCount(watched)
}

/**
 * Which state change refills the host's notification map quietly with one `sessions:list` (the first attach reloads the window and has no
 * catch-up; an attach that came from `reconnecting` may have a stale map, e.g. after the reload path).
 */
export function hostMapRefill(previous: string | null, now: string, mapSize: number): boolean {
  return now === 'attached' && previous !== 'attached' && (mapSize === 0 || previous === 'reconnecting')
}

/**
 * B6.8: the one notice after a catch-up. A session of the catch-up list that waits now and did not wait in the host map before counts;
 * `null` when none does.
 */
export function catchUpNotice(
  before: ReadonlyMap<SessionId, SessionSummary>,
  now: readonly SessionSummary[],
  name: string,
  prefs: { enabled: boolean; waiting: boolean } = { enabled: true, waiting: true }
): { title: string; body: string } | null {
  // Like `planNotification` for a waiting session (decision 23): off when notifications or the waiting kind are off.
  if (!prefs.enabled || !prefs.waiting) return null
  const fresh = now.filter((s) => s.origin === 'claunes' && s.status === 'waiting' && before.get(s.id)?.status !== 'waiting').length
  if (fresh === 0) return null
  return { title: 'Claunes Agents', body: fresh === 1 ? `1 session on ${name} needs you` : `${fresh} sessions on ${name} need you` }
}

/**
 * Slice 127b (decision 1494): the notice of a watched session that newly needs the user (`needsMe` false before, true now) while the window
 * does not show that host. Off with notifications or the waiting kind off. A session new to the watch counts as not needing before. The
 * `click` is the local event that makes the window switch to the host and open the session. The attached host keeps the 122f rules.
 */
export function planWatchNotice(
  previous: SessionSummary | undefined,
  next: SessionSummary,
  host: { id: string; name: string },
  ctx: { prefs: { enabled: boolean; waiting: boolean }; shownHostId: string | null }
): { title: string; body: string; click: { event: 'remote:open-session'; payload: { hostId: string; sessionId: SessionId } } } | null {
  if (ctx.shownHostId === host.id) return null
  if (!ctx.prefs.enabled || !ctx.prefs.waiting) return null
  if (next.origin !== 'claunes') return null
  const was = previous !== undefined && needsMe(previous.status, previous.unread)
  if (was || !needsMe(next.status, next.unread)) return null
  return {
    title: 'Claunes Agents',
    body: `${next.title || 'A session'} on ${host.name} needs you`,
    click: { event: 'remote:open-session', payload: { hostId: host.id, sessionId: next.id } }
  }
}

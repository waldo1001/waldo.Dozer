import type { SessionSummary } from '../../shared/contracts'

/** Decision 24: the number means "agents blocked on me", so only waiting sessions count. */
export function waitingCount(summaries: readonly SessionSummary[]): number {
  return summaries.filter((s) => s.origin === 'claunes' && s.status === 'waiting').length
}

/** The text for `app.dock.setBadge`; empty clears the badge. */
export function dockBadgeText(summaries: readonly SessionSummary[]): string {
  const count = waitingCount(summaries)
  return count > 0 ? String(count) : ''
}

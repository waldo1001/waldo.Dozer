import type { SessionSummary } from '../../shared/contracts'
import { needsMe } from '../../shared/sessionState'

/** Oldest first; entries without a timestamp go last, ordered by id so the result is stable. */
function bySince(a: SessionSummary, b: SessionSummary): number {
  if (a.needsMeSince !== b.needsMeSince) {
    if (a.needsMeSince === null) return 1
    if (b.needsMeSince === null) return -1
    return a.needsMeSince < b.needsMeSince ? -1 : 1
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/**
 * Decision 20: waiting sessions first, oldest first, then unread finished (idle) ones, oldest first. Sessions from
 * outside Claunes never appear (decision 28). Pure; used by the main process (dock badge) and the renderer (Cmd+1..9).
 */
export function needsMeList(summaries: readonly SessionSummary[]): SessionSummary[] {
  const mine = summaries.filter((s) => s.origin === 'claunes' && needsMe(s.status, s.unread))
  return [...mine.filter((s) => s.status === 'waiting').sort(bySince), ...mine.filter((s) => s.status !== 'waiting').sort(bySince)]
}

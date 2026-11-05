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

/** Decision 90: out of usage and waiting for the user to act (not working, not done). */
export function isUsageLimited(s: SessionSummary): boolean {
  return !!s.usageLimit && (s.status === 'idle' || s.status === 'error' || s.status === 'interrupted')
}

/** Oldest rejection first, id as tie-break. */
function byLimit(a: SessionSummary, b: SessionSummary): number {
  const x = a.usageLimit?.at ?? ''
  const y = b.usageLimit?.at ?? ''
  if (x !== y) return x < y ? -1 : 1
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/**
 * Decision 20: waiting sessions first, oldest first, then (decision 90, P1) the usage-limited ones, oldest rejection first,
 * then unread finished (idle) ones, oldest first. Sessions from outside Claunes never appear (decision 28). A session
 * appears once. Pure; used by the main process (dock badge) and the renderer (Cmd+1..9).
 */
export function needsMeList(summaries: readonly SessionSummary[]): SessionSummary[] {
  const claunes = summaries.filter((s) => s.origin === 'claunes')
  const waiting = claunes.filter((s) => s.status === 'waiting' && needsMe(s.status, s.unread))
  const limited = claunes.filter((s) => isUsageLimited(s))
  const rest = claunes.filter((s) => s.status !== 'waiting' && !isUsageLimited(s) && needsMe(s.status, s.unread))
  return [...waiting.sort(bySince), ...limited.sort(byLimit), ...rest.sort(bySince)]
}

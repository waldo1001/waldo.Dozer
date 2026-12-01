import type { SessionSummary } from '../../shared/contracts'
import { MAX_OPEN_ROWS } from '../../shared/remote'
import { needsMeList } from '../overview/needsMe'

/** The moment a session was last active: its end when it has one, else its start (the same reading as a space's `lastActivityAt`). */
const activityOf = (s: SessionSummary): string => s.endedAt ?? s.startedAt

/** Newest first; the id breaks a tie so the order is stable. */
function byActivity(a: SessionSummary, b: SessionSummary): number {
  const x = activityOf(a)
  const y = activityOf(b)
  if (x !== y) return x < y ? 1 : -1
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/**
 * Slice 127a (decisions 1491, 1498): what a host's Remote group shows. Claunes sessions that are not done: first those that need the
 * user (in the order of `needsMeList`, so the same as NEEDS ME), then the working ones, then the rest, the last two groups newest
 * activity first. At most `MAX_OPEN_ROWS`; `more` is how many were cut. Pure; the input is not changed.
 */
export function openSessions(all: readonly SessionSummary[]): { sessions: SessionSummary[]; more: number } {
  const open = all.filter((s) => s.origin === 'claunes' && s.status !== 'done')
  const needing = needsMeList(open)
  const taken = new Set(needing.map((s) => s.id))
  const working = open.filter((s) => !taken.has(s.id) && s.status === 'working').sort(byActivity)
  const rest = open.filter((s) => !taken.has(s.id) && s.status !== 'working').sort(byActivity)
  const ordered = [...needing, ...working, ...rest]
  return { sessions: ordered.slice(0, MAX_OPEN_ROWS), more: Math.max(0, ordered.length - MAX_OPEN_ROWS) }
}

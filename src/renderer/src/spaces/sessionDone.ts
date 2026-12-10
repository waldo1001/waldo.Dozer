import type { SessionStatus, SessionSummary } from '../../../shared/contracts'
import type { DoneResult } from '../schedules/doneChecks'

/** Slice 164 (P6): the note under a space's rows after a Done check failed. A click marks one row, so it is always one session. */
export function sessionDoneNote(result: DoneResult): string | null {
  if (result.failed === 0) return null
  return `Could not mark 1 session done: ${result.error ?? 'unknown error'}`
}

/** Slice 164 (P5): the latest status per session id for the Done runner's `isDone`. The rows of the spaces list can lag a refresh behind,
 *  so the live summaries overlay them and win: a session that is Done by the time a second click fails is not a failure. */
export function doneStatusMap(active: readonly Pick<SessionSummary, 'id' | 'status'>[], summaries: readonly Pick<SessionSummary, 'id' | 'status'>[]): Map<string, SessionStatus> {
  const map = new Map<string, SessionStatus>()
  for (const s of active) map.set(s.id, s.status)
  for (const s of summaries) map.set(s.id, s.status)
  return map
}

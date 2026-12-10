import type { DoneResult } from '../schedules/doneChecks'

/** Slice 164 (P6): the note under a space's rows after a Done check failed. A click marks one row, so it is always one session. */
export function sessionDoneNote(result: DoneResult): string | null {
  if (result.failed === 0) return null
  return `Could not mark 1 session done: ${result.error ?? 'unknown error'}`
}

import type { SessionStatus, SessionSummary } from '../../../shared/contracts'

/** Slice 156a: the pure rules of the check marks in the Scheduled section. Same set as `mark_done` in `shared/sessionState.ts`. */
export const DONE_FROM: ReadonlySet<SessionStatus> = new Set<SessionStatus>(['idle', 'error', 'interrupted'])

export function canMarkDone(status: SessionStatus): boolean {
  return DONE_FROM.has(status)
}

/** The ids of the finished runs among the open runs, in the given order (P3: working and waiting runs stay). */
export function finishedRunIds(openRuns: readonly Pick<SessionSummary, 'id' | 'status'>[]): string[] {
  return openRuns.filter((run) => canMarkDone(run.status)).map((run) => run.id)
}

export function markAllLabel(n: number): string {
  return n === 1 ? 'Mark 1 finished run done' : `Mark ${n} finished runs done`
}

/** Marks the runs Done one after another, keeps going after a failure and reports how many failed and the first message (P8). */
export async function markRunsDone(ids: readonly string[], markDone: (id: string) => Promise<void>): Promise<{ failed: number; error: string | null }> {
  let failed = 0
  let error: string | null = null
  for (const id of ids) {
    try {
      await markDone(id)
    } catch (e) {
      failed += 1
      if (error === null) error = e instanceof Error ? e.message : String(e)
    }
  }
  return { failed, error }
}

export function failureNote(failed: number, error: string): string {
  return failed === 1 ? `Could not mark 1 run done: ${error}` : `Could not mark ${failed} runs done: ${error}`
}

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

export type DoneResult = { failed: number; error: string | null }

/** Marks the runs Done one after another, keeps going after a failure and reports how many failed and the first message (P8).
 *  Slice 160 (P2): a run that is Done already (`isDone`) is skipped, and a failed call whose run is Done by then is not a failure. */
export async function markRunsDone(ids: readonly string[], markDone: (id: string) => Promise<void>, isDone?: (id: string) => boolean): Promise<DoneResult> {
  let failed = 0
  let error: string | null = null
  for (const id of ids) {
    if (isDone?.(id) === true) continue
    try {
      await markDone(id)
    } catch (e) {
      if (isDone?.(id) === true) continue
      failed += 1
      if (error === null) error = e instanceof Error ? e.message : String(e)
    }
  }
  return { failed, error }
}

/** Slice 160 (P1): the tooltip and label of the checks of a schedule while its Done batch runs. */
export const BUSY_LABEL = 'Marking done\u2026'

export interface DoneRunnerDeps {
  markDone(id: string): Promise<void>
  isDone(id: string): boolean
  onBusy(scheduleId: string, busy: boolean): void
  onResult(scheduleId: string, result: DoneResult): void
}

/** Slice 160: one Done batch per schedule at a time. The Set is checked and filled synchronously, so two clicks before a re-render run one batch. */
export function createDoneRunner(deps: DoneRunnerDeps): { run(scheduleId: string, ids: readonly string[]): Promise<DoneResult> | null } {
  const busy = new Set<string>()
  return {
    run(scheduleId, ids) {
      if (busy.has(scheduleId)) return null
      busy.add(scheduleId)
      deps.onBusy(scheduleId, true)
      return (async () => {
        try {
          const result = await markRunsDone(ids, deps.markDone, deps.isDone)
          deps.onResult(scheduleId, result)
          return result
        } finally {
          busy.delete(scheduleId)
          deps.onBusy(scheduleId, false)
        }
      })()
    }
  }
}

export function failureNote(failed: number, error: string): string {
  return failed === 1 ? `Could not mark 1 run done: ${error}` : `Could not mark ${failed} runs done: ${error}`
}

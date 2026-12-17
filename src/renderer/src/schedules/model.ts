import type { ScheduleRunRow, ScheduleView, SessionSummary } from '../../../shared/contracts'
import type { Route } from '../shell/store'

/** Slice 88c (B9.1, B9.2, B9.5, B9.6): the pure rules of the Scheduled section, the run list and the Needs me lines. */

export interface ScheduledEntry {
  schedule: ScheduleView
  /** The name, with ` (deleted)` for a deleted schedule that still has an open run. */
  label: string
  /** Runs whose session is not done, newest `startedAt` first (P11), plus closed runs that still have a non-Done child (slice 167, B7.1). */
  openRuns: SessionSummary[]
  /** Slice 167 (B7.1): run id to its non-Done children (sessions whose parent is that run), `startedAt` ascending, then id. */
  children: ReadonlyMap<string, SessionSummary[]>
  /** Decisions 1029, 1031: closed runs, newest end first, at most SCHEDULE_DONE_LIMIT; shown under the schedule when its caret is expanded. */
  doneRuns: SessionSummary[]
  /** All closed runs of this schedule, also those past the limit. */
  doneCount: number
}

/** Decision 1029: the cap of the closed runs under a schedule, the same as a space's Done group (decision 78). */
export const SCHEDULE_DONE_LIMIT = 50

const endOf = (s: SessionSummary): string => s.endedAt ?? s.startedAt

const byStart = (a: SessionSummary, b: SessionSummary): number => (a.startedAt < b.startedAt ? -1 : a.startedAt > b.startedAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

const byName = (a: ScheduledEntry, b: ScheduledEntry): number => a.schedule.name.localeCompare(b.schedule.name, undefined, { sensitivity: 'base' })

/** The schedules the section shows (B9.1): not deleted, or deleted while a run is open. Sorted by name. */
export function scheduledOf(schedules: readonly ScheduleView[], summaries: readonly SessionSummary[]): ScheduledEntry[] {
  const entries: ScheduledEntry[] = []
  for (const schedule of schedules) {
    const runs = summaries.filter((s) => s.scheduleId === schedule.id)
    const children = new Map<string, SessionSummary[]>()
    for (const run of runs) {
      const kids = summaries.filter((s) => s.parentSessionId === run.id && s.status !== 'done').sort(byStart)
      if (kids.length > 0) children.set(run.id, kids)
    }
    // A closed run stays among the open runs, dimmed, while one of its children is not Done (slice 167, P11).
    const openRuns = runs.filter((s) => s.status !== 'done' || children.has(s.id)).sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    if (schedule.deleted && openRuns.length === 0) continue
    const closed = runs.filter((s) => s.status === 'done' && !children.has(s.id)).sort((a, b) => endOf(b).localeCompare(endOf(a)))
    entries.push({ schedule, label: schedule.deleted ? `${schedule.name} (deleted)` : schedule.name, openRuns, children, doneRuns: closed.slice(0, SCHEDULE_DONE_LIMIT), doneCount: closed.length })
  }
  return entries.sort(byName)
}

/** Slice 107 (B4): the open runs shown in the Scheduled section, for its header count. */
export function openRunCount(entries: readonly ScheduledEntry[]): number {
  return entries.reduce((sum, entry) => sum + entry.openRuns.length, 0)
}

/** B9.5: the label of a row in the last-runs list. */
export function runLabel(row: ScheduleRunRow): string {
  let label: string
  if (row.outcome === 'skipped_busy') label = 'Skipped: previous run still busy'
  else if (row.outcome === 'failed') label = `Failed: ${row.reason ?? 'unknown reason'}`
  else if (row.news === true) label = 'News'
  else if (row.news === false) label = 'No change'
  else label = row.sessionDone ? 'Closed' : 'Open'
  if (row.kind === 'catch_up') label += ' (catch-up)'
  else if (row.kind === 'manual') label += ' (run now)'
  return label
}

/** B9.6: the sub line of a run in Needs me: `Scheduled · <summary>`, else `Scheduled · <reason>`. */
export function runSub(s: Pick<SessionSummary, 'runSummary'>, reason: string): string {
  const summary = s.runSummary?.trim()
  return `Scheduled · ${summary ? summary : reason}`
}

/** B9.6: one Needs me row per live schedule with attention (P19). */
export function attentionOf(schedules: readonly ScheduleView[]): ScheduleView[] {
  return schedules.filter((s) => !s.deleted && s.attention !== null && s.attention !== '')
}

export function scheduleRoute(scheduleId: string): Route {
  return { kind: 'schedule', scheduleId }
}

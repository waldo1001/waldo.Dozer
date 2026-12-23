import { formatSlot } from '../../../main/schedules/format'
import type { ScheduleLastRun, ScheduleRunRow, ScheduleView, SessionSummary } from '../../../shared/contracts'
import { spaceKeyOf } from './groups'
import { runLabel, type ScheduledEntry } from './model'

/** Slice 209 (B4): the pure rules of the Schedules tab in the right panel. No React and no DOM here. */

export const NEW_SCHEDULE_PREFIX = 'Run this on a schedule: '

const CLAUDE_ONLY = 'Schedules are made from a Claude session.'
const NOT_FROM_RUN = 'A scheduled run cannot make a schedule.'

/** B4.1: the entries of this space (a Claude worktree counts as its repo), in the order given. */
export function spaceEntries(entries: readonly ScheduledEntry[], projectPath: string): ScheduledEntry[] {
  const key = spaceKeyOf(projectPath)
  return entries.filter((entry) => spaceKeyOf(entry.schedule.projectPath) === key)
}

/** B4.2: the schedules that are not deleted; paused ones count. */
export function scheduleCount(entries: readonly ScheduledEntry[]): number {
  return entries.filter((entry) => !entry.schedule.deleted).length
}

/** B4.3 */
export function tabLabel(count: number): string {
  return count === 0 ? 'Schedules' : `Schedules (${count})`
}

/** B4.4 (P6): follows the data; looking at the tab does not clear it. */
export function needsAttention(entries: readonly ScheduledEntry[]): boolean {
  return entries.some(
    (entry) => (!entry.schedule.deleted && entry.schedule.attention !== null && entry.schedule.attention !== '') || entry.openRuns.some((run) => run.status === 'waiting')
  )
}

/** B4.5: the same join the schedule screen makes in main, from the summaries. */
export function lastRunRow(lastRun: ScheduleLastRun | null | undefined, summaries: readonly SessionSummary[]): ScheduleRunRow | null {
  if (!lastRun) return null
  const session = lastRun.sessionId === null ? undefined : summaries.find((s) => s.id === lastRun.sessionId)
  return {
    id: '',
    slotAt: lastRun.slotAt,
    kind: lastRun.kind,
    outcome: lastRun.outcome,
    reason: lastRun.reason,
    sessionId: lastRun.sessionId,
    news: session?.runNews ?? null,
    summary: session?.runSummary ?? null,
    sessionDone: session?.status === 'done'
  }
}

/** B4.6 */
export function timingLine(schedule: ScheduleView): string {
  if (schedule.paused) return `${schedule.timing} · Paused`
  if (schedule.nextRunAt !== null) return `${schedule.timing} · Next run ${formatSlot(new Date(schedule.nextRunAt))}`
  return schedule.timing
}

/** B4.7 */
export function lastRunLine(lastRun: ScheduleLastRun | null | undefined, summaries: readonly SessionSummary[]): string {
  const row = lastRunRow(lastRun, summaries)
  return row === null ? 'Not run yet' : `Last run: ${runLabel(row)} · ${formatSlot(new Date(row.slotAt))}`
}

/** B4.8 (P5): the first reason that applies. */
export function newScheduleState(input: { codex: boolean; copilot: boolean; scheduledRun: boolean }): { enabled: boolean; reason: string | null } {
  if (input.codex || input.copilot) return { enabled: false, reason: CLAUDE_ONLY }
  if (input.scheduledRun) return { enabled: false, reason: NOT_FROM_RUN }
  return { enabled: true, reason: null }
}

/** B4.9 (P4): what is typed stays, behind the prefix. */
export function prefillDraft(text: string): string {
  return NEW_SCHEDULE_PREFIX + text
}

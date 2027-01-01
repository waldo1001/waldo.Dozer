import type { Operator, OperatorSpace, ScheduleView, SessionSummary } from '../../../../shared/contracts'
import { operatorOfPath } from '../../../../shared/operators'
import { pathKey, scheduleOperatorOf, spaceNameOf } from '../../../../shared/operatorReach'
import type { LinkComputer } from '../../../../shared/remoteLinks'
import type { ScheduledEntry } from '../../schedules/model'
import type { OperatorEntry } from '../model'

/** Slice 212b (B9, B10): the pure rules of the operator's schedules in both views and of its badge. No React and no DOM here. */

/** B9.1: the entries whose schedule belongs to this operator (`scheduleOperatorOf`), in the order given. */
export function operatorScheduleEntries(entries: readonly ScheduledEntry[], operator: Operator, operators: readonly Operator[]): ScheduledEntry[] {
  return entries.filter((entry) => scheduleOperatorOf(entry.schedule, operators)?.id === operator.id)
}

/** B9.2: where a schedule of the operator runs. */
export function placeLine(schedule: Pick<ScheduleView, 'projectPath'>, operator: Pick<Operator, 'homePath'>): string {
  return pathKey(schedule.projectPath) === pathKey(operator.homePath) ? 'In its own folder' : `In ${spaceNameOf(schedule.projectPath)}`
}

/** B9.2: who made a schedule, for the Schedules tab of a session that is not an operator conversation. */
export function byLine(schedule: Pick<ScheduleView, 'operatorId' | 'projectPath'>, operators: readonly Operator[]): string | null {
  const owner = scheduleOperatorOf(schedule, operators)
  return owner === undefined ? null : `By ${owner.name}`
}

/**
 * B10: what in the operator's spaces wants the user. Over the sessions that are not Done and are either a run of one of the operator's schedules or a session
 * started from one of its conversations, outside its folder (what is inside it is counted by `operatorEntries` already).
 */
export function reachAttention(operator: Operator, operators: readonly Operator[], schedules: readonly ScheduleView[], summaries: readonly SessionSummary[]): { waiting: number; unread: boolean } {
  const mine = (s: ScheduleView): boolean => scheduleOperatorOf(s, operators)?.id === operator.id
  const ownSchedules = new Set(schedules.filter(mine).map((s) => s.id))
  const inFolder = (path: string): boolean => operatorOfPath([operator], path) !== undefined
  const byId = new Map(summaries.map((s) => [s.id, s]))
  const counted = summaries.filter((s) => {
    if (s.status === 'done' || inFolder(s.projectPath)) return false
    if (s.scheduleId != null && ownSchedules.has(s.scheduleId)) return true
    const starter = s.linkedFromSessionId != null ? byId.get(s.linkedFromSessionId) : undefined
    return starter !== undefined && inFolder(starter.projectPath)
  })
  const attention = schedules.some((s) => mine(s) && !s.deleted && s.attention !== null && s.attention !== '')
  return { waiting: counted.filter((s) => s.status === 'waiting').length, unread: attention || counted.some((s) => s.unread === true) }
}

/** B10: the entries of the Operators section with `reachAttention` added to the count and ORed into the dot (210 P17). */
export function withReachAttention(entries: readonly OperatorEntry[], operators: readonly Operator[], schedules: readonly ScheduleView[], summaries: readonly SessionSummary[]): OperatorEntry[] {
  return entries.map((entry) => {
    const extra = reachAttention(entry.operator, operators, schedules, summaries)
    return extra.waiting === 0 && !extra.unread ? entry : { ...entry, waiting: entry.waiting + extra.waiting, unread: entry.unread || extra.unread }
  })
}

/** Slice 258h (B11.5): the spaces of one connected computer, as `remote.linkSpaces` answers them. */
export interface RemoteSpaces {
  computer: string
  spaces: Array<{ name: string; path: string }>
}

/** Slice 258h (B11.5): the key of a row: a path on another computer is another space than the same path here. */
export function spaceRowKey(entry: Pick<OperatorSpace, 'path' | 'computer'>): string {
  return `${entry.computer?.toLowerCase() ?? ''}\n${pathKey(entry.path)}`
}

/** Slice 258h: whether the computer of a row is connected; `null` computers (not known) count as connected. */
export function computerUp(computers: readonly LinkComputer[] | null, name: string): boolean {
  return computers === null || computers.some((c) => c.connected && c.name.toLowerCase() === name.toLowerCase())
}

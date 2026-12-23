import { useCallback, useState } from 'react'
import type { Operator, ScheduleView, SessionSummary } from '../../../shared/contracts'
import { api } from '../lib/api'
import { useOverview } from '../overview/OverviewProvider'
import { statusBadge, statusTitle } from '../overview/sessionTree'
import { useShell } from '../shell/ShellProvider'
import { friendlyError } from '../shell/errors'
import { useOperators } from '../operators/useOperators'
import { byLine, operatorScheduleEntries, placeLine } from '../operators/reach/model'
import { scheduledOf, scheduleRoute, type ScheduledEntry } from './model'
import { lastRunLine, newScheduleState, spaceEntries, timingLine } from './panelModel'
import { useSchedules } from './useSchedules'
import './schedules.css'

/** Slice 209 (B5): the Schedules tab of the right panel. The view is pure markup; the container wires the calls. */

export interface SchedulesTabViewProps {
  entries: readonly ScheduledEntry[]
  summaries: readonly SessionSummary[]
  newSchedule: { enabled: boolean; reason: string | null }
  busy: ReadonlySet<string>
  notes: ReadonlyMap<string, string>
  onNewSchedule(): void
  onOpenSchedule(id: string): void
  onSelectRun(sessionId: string): void
  onTogglePause(schedule: ScheduleView): void
  onRunNow(id: string): void
  /** Slice 212b (B9.2): a line directly under the name line (`In its own folder`, `By Tank`); nothing when it returns null. */
  sub?: (schedule: ScheduleView) => string | null
  /** Slice 212b (B9.2): the two lines shown instead of the space's when there is no schedule. */
  emptyTexts?: readonly [string, string]
}

export const SPACE_EMPTY_TEXTS: readonly [string, string] = ['No schedules in this space yet.', 'A schedule runs a prompt here at set times, each time as a new session.']

export function SchedulesTabView({ entries, summaries, newSchedule, busy, notes, onNewSchedule, onOpenSchedule, onSelectRun, onTogglePause, onRunNow, sub, emptyTexts = SPACE_EMPTY_TEXTS }: SchedulesTabViewProps): React.JSX.Element {
  return (
    <div className="schp">
      <div className="schp-top">
        <button className="button" disabled={!newSchedule.enabled} onClick={onNewSchedule}>
          New schedule
        </button>
        {!newSchedule.enabled && newSchedule.reason !== null && <p className="schp-note">{newSchedule.reason}</p>}
      </div>
      {entries.length === 0 && (
        <>
          <p className="schp-empty">{emptyTexts[0]}</p>
          <p className="schp-empty">{emptyTexts[1]}</p>
        </>
      )}
      {entries.map(({ schedule, label, openRuns }) => {
        const isBusy = busy.has(schedule.id)
        const note = notes.get(schedule.id)
        const subLine = sub?.(schedule) ?? null
        return (
          <div key={schedule.id} className="schp-block">
            <div className="sch-row">
              <button className="sch-name" onClick={() => onOpenSchedule(schedule.id)}>
                <span className={`sp-title${schedule.deleted ? ' sch-deleted' : ''}`}>{label}</span>
              </button>
              {schedule.paused && <span className="sch-pill">Paused</span>}
            </div>
            {subLine !== null && <div className="schp-line">{subLine}</div>}
            <div className="schp-line">{timingLine(schedule)}</div>
            <div className="schp-line">{lastRunLine(schedule.lastRun, summaries)}</div>
            {schedule.attention !== null && schedule.attention !== '' && (
              <div className="schp-warn" role="alert">
                {schedule.attention}
              </div>
            )}
            {!schedule.deleted && (
              <div className="schp-buttons">
                <button className="button" disabled={isBusy} onClick={() => onTogglePause(schedule)}>
                  {schedule.paused ? 'Resume' : 'Pause'}
                </button>
                <button className="button" disabled={isBusy} onClick={() => onRunNow(schedule.id)}>
                  Run now
                </button>
              </div>
            )}
            {note !== undefined && <p className="form-error">{note}</p>}
            {openRuns.map((s) => (
              <button key={s.id} className="sp-session sch-run" onClick={() => onSelectRun(s.id)} title={statusTitle(s)}>
                <span className="tr-badge">{statusBadge(s.status, s.unread, s.runningTasks)}</span>
                <span className="sp-session-title">{s.title || 'Untitled'}</span>
              </button>
            ))}
          </div>
        )
      })}
    </div>
  )
}

/** The pause and run-now calls of a Schedules tab with their busy marks and notes; shared by the tab of a session and the tab of an operator's screen. */
export function useScheduleActions(): { busy: ReadonlySet<string>; notes: ReadonlyMap<string, string>; togglePause(schedule: ScheduleView): void; runNow(id: string): void } {
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set())
  const [notes, setNotes] = useState<ReadonlyMap<string, string>>(new Map())

  const mark = useCallback((id: string, on: boolean): void => {
    setBusy((before) => {
      const next = new Set(before)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  }, [])
  const note = useCallback((id: string, text: string | null): void => {
    setNotes((before) => {
      const next = new Map(before)
      if (text === null) next.delete(id)
      else next.set(id, text)
      return next
    })
  }, [])

  const togglePause = (schedule: ScheduleView): void => {
    mark(schedule.id, true)
    api.schedules.setPaused(schedule.id, !schedule.paused).then(
      () => note(schedule.id, null),
      (error: unknown) => note(schedule.id, friendlyError(error))
    ).finally(() => mark(schedule.id, false))
  }
  const runNow = (id: string): void => {
    mark(id, true)
    api.schedules.runNow(id).then(
      (result) => note(id, result.ok ? null : result.reason),
      (error: unknown) => note(id, friendlyError(error))
    ).finally(() => mark(id, false))
  }
  return { busy, notes, togglePause, runNow }
}

/** `operator` (slice 212b, B9.3): set in a conversation of an operator, whose tab shows the operator's schedules, each with where it runs. */
export function SchedulesTab({ projectPath, codex, copilot, scheduledRun, onNewSchedule, operator }: { projectPath: string; codex: boolean; copilot: boolean; scheduledRun: boolean; onNewSchedule(): void; operator?: Operator }): React.JSX.Element {
  const { schedules } = useSchedules()
  const { summaries, selectSession } = useOverview()
  const { select } = useShell()
  const { operators } = useOperators()
  const { busy, notes, togglePause, runNow } = useScheduleActions()
  const all = scheduledOf(schedules, summaries)
  const entries = operator !== undefined ? operatorScheduleEntries(all, operator, operators) : spaceEntries(all, projectPath)

  return (
    <SchedulesTabView
      entries={entries}
      summaries={summaries}
      newSchedule={newScheduleState({ codex, copilot, scheduledRun })}
      busy={busy}
      notes={notes}
      onNewSchedule={onNewSchedule}
      onOpenSchedule={(id) => select(scheduleRoute(id))}
      onSelectRun={selectSession}
      onTogglePause={togglePause}
      onRunNow={runNow}
      sub={operator !== undefined ? (schedule) => placeLine(schedule, operator) : (schedule) => byLine(schedule, operators)}
    />
  )
}

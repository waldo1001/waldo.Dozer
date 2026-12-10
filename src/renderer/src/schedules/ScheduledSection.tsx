import { useCallback, useMemo, useRef, useState } from 'react'
import { useOverview } from '../overview/OverviewProvider'
import { statusBadge, statusTitle } from '../overview/sessionTree'
import { useShell } from '../shell/ShellProvider'
import { SectionToggle } from '../shell/Sidebar'
import { useSessionRowMenu } from '../sessionLinks/useSessionRowMenu'
import type { SessionStatus, SessionSummary } from '../../../shared/contracts'
import { api } from '../lib/api'
import { UiIcon } from '../icons/UiIcon'
import { openRunCount, scheduledOf, scheduleRoute, type ScheduledEntry } from './model'
import { BUSY_LABEL, canMarkDone, createDoneRunner, failureNote, finishedRunIds, markAllLabel } from './doneChecks'
import { useSchedules } from './useSchedules'
import './schedules.css'

export interface ScheduledSectionViewProps {
  entries: ScheduledEntry[]
  /** The selected session, if any. */
  activeId: string | null
  /** The schedule whose screen is open, if any. */
  activeScheduleId: string | null
  onOpenSchedule(scheduleId: string): void
  onSelectRun(sessionId: string): void
  /** Right-click on a run row: the session menu with "Copy link to session" (slice 48b). */
  onRunMenu?(event: React.MouseEvent, session: SessionSummary): void
  /** Decisions 1029, 1031: the schedules whose closed runs are shown (the caret left of the name); collapsed by default, not remembered (as decision 103 for spaces). */
  doneOpen?: ReadonlySet<string>
  onToggleDone?(scheduleId: string): void
  /** A closed run opens read-only, like a space's Done session. */
  onSelectDone?(sessionId: string): void
  /** Slice 156a: the check mark on a run marks it Done. */
  onMarkDone?(scheduleId: string, sessionId: string): void
  /** Slice 156a: the check mark on the schedule marks all its finished open runs Done. */
  onMarkAllDone?(scheduleId: string, sessionIds: string[]): void
  /** Slice 156a (P8): a failure note per schedule, shown under its runs. */
  notes?: ReadonlyMap<string, string>
  /** Slice 160 (P1): the schedules whose Done batch runs; their checks are disabled with the tooltip `Marking done…`. */
  busy?: ReadonlySet<string>
}

const NOT_DONE_REASON = 'Only a session that is not working can be marked done'

/** B9.1, B9.2: nothing while no schedule is visible (P29). */
export function ScheduledSectionView({ entries, activeId, activeScheduleId, onOpenSchedule, onSelectRun, onRunMenu, doneOpen, onToggleDone, onSelectDone, onMarkDone, onMarkAllDone, notes, busy }: ScheduledSectionViewProps): React.JSX.Element | null {
  const { collapsedSections } = useShell()
  if (entries.length === 0) return null
  return (
    <nav className="sp-section sch-section" aria-label="Scheduled">
      <div className="section-head">
        <SectionToggle id="scheduled" label="Scheduled" count={openRunCount(entries)} />
        <span className="section-icon-slot" aria-hidden="true" />
      </div>
      {collapsedSections.has('scheduled') ? null : (
        <div id="section-scheduled">
          {entries.map(({ schedule, label, openRuns, doneRuns, doneCount }) => {
            const open = (doneOpen?.has(schedule.id) ?? false) || doneRuns.some((s) => s.id === activeId)
            const finished = finishedRunIds(openRuns)
            const note = notes?.get(schedule.id)
            const isBusy = busy?.has(schedule.id) ?? false
            return (
            <div key={schedule.id} className="sch-block">
              <div className={`sp-head sch-row${schedule.id === activeScheduleId ? ' selected' : ''}`} title={`${schedule.timing} · ${schedule.projectPath}`}>
                <button
                  className="sp-expand"
                  aria-expanded={open}
                  aria-label={open ? `Collapse ${schedule.name}` : `Expand ${schedule.name}`}
                  disabled={doneCount === 0}
                  onClick={() => onToggleDone?.(schedule.id)}
                >
                  <span className="sp-caret" aria-hidden>
                    {open ? '▾' : '▸'}
                  </span>
                </button>
                <button className="sch-name" onClick={() => onOpenSchedule(schedule.id)}>
                  <span className={`sp-title${schedule.deleted ? ' sch-deleted' : ''}`}>{label}</span>
                </button>
                {schedule.paused && <span className="sch-pill">Paused</span>}
                {schedule.attention !== null && schedule.attention !== '' && (
                  <span className="sch-warn" title={schedule.attention}>
                    !
                  </span>
                )}
                {finished.length > 0 && (
                  <button className="sch-done-btn" title={isBusy ? BUSY_LABEL : markAllLabel(finished.length)} aria-label={isBusy ? BUSY_LABEL : markAllLabel(finished.length)} disabled={isBusy} onClick={() => onMarkAllDone?.(schedule.id, finished)}>
                    <UiIcon name="done" />
                  </button>
                )}
              </div>
              {openRuns.map((s) => {
                const finishedRun = canMarkDone(s.status)
                const reason = isBusy ? BUSY_LABEL : finishedRun ? 'Mark done' : NOT_DONE_REASON
                return (
                  <div key={s.id} className={`sch-run-row${s.id === activeId ? ' selected' : ''}`}>
                    <button className={`sp-session sch-run${s.id === activeId ? ' selected' : ''}`} onClick={() => onSelectRun(s.id)} onContextMenu={(e) => onRunMenu?.(e, s)} title={statusTitle(s)}>
                      <span className="tr-badge">{statusBadge(s.status, s.unread, s.runningTasks)}</span>
                      <span className={`sp-session-title${s.unread ? ' unread' : ''}`}>{s.title || 'Untitled'}</span>
                    </button>
                    <button className="sch-done-btn" title={reason} aria-label={reason} disabled={!finishedRun || isBusy} onClick={() => onMarkDone?.(schedule.id, s.id)}>
                      <UiIcon name="done" />
                    </button>
                  </div>
                )
              })}
              {open &&
                doneRuns.map((s) => (
                  <button key={s.id} className={`sp-session done sch-done-run${s.id === activeId ? ' selected' : ''}`} onClick={() => onSelectDone?.(s.id)} onContextMenu={(e) => onRunMenu?.(e, s)} title={s.runSummary ?? s.title}>
                    <span className="sp-session-title">{s.title || 'Untitled'}</span>
                  </button>
                ))}
              {open && doneCount > doneRuns.length && <p className="sidebar-note">Older runs are in the Archive.</p>}
              {note !== undefined && (
                <p className="sidebar-note sch-done-error" role="alert">
                  {note}
                </p>
              )}
            </div>
            )
          })}
        </div>
      )}
    </nav>
  )
}

/** Layout slot `tree`, between Chats and Spaces (decision 1028, amends P27): the schedules and their open runs. */
export function ScheduledSection(): React.JSX.Element | null {
  const { summaries, selectedId, selectSession } = useOverview()
  const { state, select } = useShell()
  const { schedules } = useSchedules()
  const entries = useMemo(() => scheduledOf(schedules, summaries), [schedules, summaries])
  const route = state.route
  const activeId = route.kind === 'history' ? String(route['sessionId']) : selectedId
  const rowMenu = useSessionRowMenu()
  const [doneOpen, setDoneOpen] = useState<ReadonlySet<string>>(new Set())
  const toggleDone = useCallback((id: string) => {
    setDoneOpen((prev) => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }, [])
  const [notes, setNotes] = useState<ReadonlyMap<string, string>>(new Map())
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set())
  // Slice 160 (P2): the latest status of every run, read when a Done batch runs (a run closed elsewhere is skipped).
  const statusRef = useRef(new Map<string, SessionStatus>())
  statusRef.current = new Map(summaries.map((s) => [s.id, s.status]))
  // P8: a failed Done shows a note under the schedule; the next clean click clears it. Slice 160 (P1): one batch per schedule at a time.
  const runnerRef = useRef<ReturnType<typeof createDoneRunner> | null>(null)
  if (runnerRef.current === null) {
    runnerRef.current = createDoneRunner({
      markDone: (id) => api.sessions.markDone(id),
      isDone: (id) => statusRef.current.get(id) === 'done',
      onBusy: (scheduleId, isBusy) =>
        setBusy((prev) => {
          const next = new Set(prev)
          if (isBusy) next.add(scheduleId)
          else next.delete(scheduleId)
          return next
        }),
      onResult: (scheduleId, { failed, error }) =>
        setNotes((prev) => {
          const next = new Map(prev)
          if (failed > 0) next.set(scheduleId, failureNote(failed, error ?? 'unknown error'))
          else next.delete(scheduleId)
          return next
        })
    })
  }
  const markDone = useCallback((scheduleId: string, ids: string[]) => {
    void runnerRef.current?.run(scheduleId, ids)
  }, [])
  return (
    <>
      <ScheduledSectionView
        entries={entries}
        activeId={activeId}
        activeScheduleId={route.kind === 'schedule' ? String(route['scheduleId']) : null}
        onOpenSchedule={(id) => select(scheduleRoute(id))}
        onSelectRun={selectSession}
        onRunMenu={rowMenu.open}
        doneOpen={doneOpen}
        onToggleDone={toggleDone}
        onSelectDone={(sessionId) => select({ kind: 'history', sessionId })}
        onMarkDone={(scheduleId, sessionId) => markDone(scheduleId, [sessionId])}
        onMarkAllDone={markDone}
        notes={notes}
        busy={busy}
      />
      {rowMenu.element}
    </>
  )
}

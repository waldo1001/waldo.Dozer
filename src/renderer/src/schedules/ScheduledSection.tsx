import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useOverview } from '../overview/OverviewProvider'
import { statusBadge, statusTitle } from '../overview/sessionTree'
import { useShell } from '../shell/ShellProvider'
import { SectionToggle } from '../shell/Sidebar'
import { useSessionRowMenu } from '../sessionLinks/useSessionRowMenu'
import type { SessionStatus, SessionSummary } from '../../../shared/contracts'
import { api } from '../lib/api'
import { otherProfileOf } from '../nested/otherProfile'
import { UiIcon } from '../icons/UiIcon'
import { openRunCount, scheduledOf, scheduleRoute, type ScheduledEntry } from './model'
import { SCHEDULED_OPEN_KEY, groupLabelText, groupOfSelection, parseOpenGroups, scheduledGroups, serializeOpenGroups } from './groups'
import { BUSY_LABEL, canMarkDone, createDoneRunner, failureNote, finishedRunIds, markAllLabel } from './doneChecks'
import { useSchedules } from './useSchedules'
import { operatorOfPath } from '../../../shared/operators'
import { useOperators } from '../operators/useOperators'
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
  /** Slice 166: the keys of the expanded space groups; undefined = all expanded (fixtures only; the container always passes a set). */
  openGroups?: ReadonlySet<string>
  onToggleGroup?(key: string): void
  /** Slice 210b (B5.7): the name an operator gives the group of its folder (`null` = the folder name). */
  nameOf?(key: string): string | null
  /** Slice 212b (B9.4): the name of the operator (not removed) an `operatorId` names; a schedule of one gets the pill `by <name>`. */
  operatorNameOf?(operatorId: string | null | undefined): string | null
  /** Slice 262c (B8.2): when given, a child row with a tag shows it after its title. */
  profileTag?(session: SessionSummary): { name: string; title: string } | null
}

const NOT_DONE_REASON = 'Only a session that is not working can be marked done'

/** B9.1, B9.2: nothing while no schedule is visible (P29). */
export function ScheduledSectionView({ entries, activeId, activeScheduleId, onOpenSchedule, onSelectRun, onRunMenu, doneOpen, onToggleDone, onSelectDone, onMarkDone, onMarkAllDone, notes, busy, openGroups, onToggleGroup, nameOf, operatorNameOf, profileTag }: ScheduledSectionViewProps): React.JSX.Element | null {
  const { collapsedSections } = useShell()
  if (entries.length === 0) return null
  // Some tests call the view as a plain function (no hooks here): the grouping is cheap.
  const groups = scheduledGroups(entries, nameOf)
  const renderEntry = ({ schedule, label, openRuns, children, doneRuns, doneCount }: ScheduledEntry): React.JSX.Element => {
    const open = (doneOpen?.has(schedule.id) ?? false) || doneRuns.some((s) => s.id === activeId)
    // Slice 167 (B7.3): a dimmed closed run is not finished.
    const finished = finishedRunIds(openRuns)
    const note = notes?.get(schedule.id)
    const isBusy = busy?.has(schedule.id) ?? false
    const operatorBy = operatorNameOf?.(schedule.operatorId) ?? null
    // One row of a run or of a run's child (slice 167, B7.2, B7.3): the button and, for a session that can still be marked done, its check.
    const runRow = (s: SessionSummary, isChild: boolean, closed: boolean): React.JSX.Element => {
      const finishedRun = canMarkDone(s.status)
      const reason = isBusy ? BUSY_LABEL : finishedRun ? 'Mark done' : NOT_DONE_REASON
      const tag = isChild ? (profileTag?.(s) ?? null) : null
      const classes = `sp-session sch-run${isChild ? ' child' : ''}${closed ? ' done-parent' : ''}${s.id === activeId ? ' selected' : ''}`
      return (
        <div key={s.id} className={`sch-run-row${s.id === activeId ? ' selected' : ''}`}>
          <button className={classes} onClick={() => (closed ? onSelectDone?.(s.id) : onSelectRun(s.id))} onContextMenu={(e) => onRunMenu?.(e, s)} title={statusTitle(s)}>
            {isChild && (
              <span className="sp-child-mark" aria-hidden>
                ↳
              </span>
            )}
            <span className="tr-badge">{statusBadge(s.status, s.unread, s.runningTasks)}</span>
            <span className={`sp-session-title${s.unread ? ' unread' : ''}`}>{s.title || 'Untitled'}</span>
            {tag && (
              <span className="sp-profile" title={tag.title}>
                {tag.name}
              </span>
            )}
          </button>
          {!closed && (
            <button className="sch-done-btn" title={reason} aria-label={reason} disabled={!finishedRun || isBusy} onClick={() => onMarkDone?.(schedule.id, s.id)}>
              <UiIcon name="done" />
            </button>
          )}
        </div>
      )
    }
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
          {operatorBy !== null && <span className="sch-pill">{`by ${operatorBy}`}</span>}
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
          const closed = s.status === 'done'
          return [
            runRow(s, false, closed),
            // Slice 167 (B7.2): the run's open children follow it.
            ...(children.get(s.id) ?? []).map((c) => runRow(c, true, false))
          ]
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
  }
  return (
    <nav className="sp-section sch-section" aria-label="Scheduled">
      <div className="section-head">
        <SectionToggle id="scheduled" label="Scheduled" count={openRunCount(entries)} />
        <span className="section-icon-slot" aria-hidden="true" />
      </div>
      {collapsedSections.has('scheduled') ? null : (
        <div id="section-scheduled">
          {groups.map((group) => {
            const expanded = openGroups?.has(group.key) ?? true
            return (
              <div key={group.key} className="sch-group">
                <button className="sp-done-toggle sch-group-head" title={group.key} aria-expanded={expanded} aria-label={groupLabelText(group.label, expanded)} onClick={() => onToggleGroup?.(group.key)}>
                  <span className="sp-caret" aria-hidden>
                    {expanded ? '▾' : '▸'}
                  </span>
                  <span className="sch-group-name">{group.label}</span>
                  {!expanded && group.openRuns > 0 && (
                    <span className="section-count" title={`${group.openRuns} open`} aria-label={`${group.openRuns} open`}>
                      {group.openRuns}
                    </span>
                  )}
                  {!expanded && group.warnings.length > 0 && (
                    <span className="sch-warn" title={group.warnings.join('\n')}>
                      !
                    </span>
                  )}
                </button>
                {expanded && <div className="sch-group-body">{group.entries.map((entry) => renderEntry(entry))}</div>}
              </div>
            )
          })}
        </div>
      )}
    </nav>
  )
}

function readOpenGroups(): ReadonlySet<string> {
  try {
    return parseOpenGroups(localStorage.getItem(SCHEDULED_OPEN_KEY))
  } catch {
    return new Set()
  }
}

/** Layout slot `tree`, after Chats (decision 1028, amends P27; order of slice 210b P16): the schedules and their open runs. */
export function ScheduledSection(): React.JSX.Element | null {
  const { summaries, selectedId, selectSession, profiles, accounts } = useOverview()
  const { state, select } = useShell()
  const { schedules } = useSchedules()
  const { operators } = useOperators()
  const nameOf = useCallback((key: string): string | null => operatorOfPath(operators, key)?.name ?? null, [operators])
  const operatorNameOf = useCallback((id: string | null | undefined): string | null => (id ? (operators.find((o) => o.removedAt === null && o.id === id)?.name ?? null) : null), [operators])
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
  // Slice 166 (P5, P6): the open space groups are remembered in renderer localStorage; a group is folded unless its key is in the set.
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(readOpenGroups)
  const changeGroups = useCallback((update: (prev: ReadonlySet<string>) => ReadonlySet<string>) => {
    setOpenGroups((prev) => {
      const next = update(prev)
      if (next === prev) return prev
      try {
        localStorage.setItem(SCHEDULED_OPEN_KEY, serializeOpenGroups(next))
      } catch {
        // storage unavailable: the fold just is not remembered
      }
      return next
    })
  }, [])
  const toggleGroup = useCallback(
    (key: string) =>
      changeGroups((prev) => {
        const next = new Set(prev)
        if (!next.delete(key)) next.add(key)
        return next
      }),
    [changeGroups]
  )
  const groups = useMemo(() => scheduledGroups(entries, nameOf), [entries, nameOf])
  const activeScheduleId = route.kind === 'schedule' ? String(route['scheduleId']) : null
  // B8 (P9): selecting a run or a schedule screen of a folded group unfolds it; it stays open until the user folds it.
  // Keyed on the selected group, not on `groups`: the summaries are replaced on every session event, which must not re-open a group the user folded.
  const selKey = useMemo(() => groupOfSelection(groups, activeId, activeScheduleId), [groups, activeId, activeScheduleId])
  useEffect(() => {
    if (selKey !== null) changeGroups((prev) => (prev.has(selKey) ? prev : new Set(prev).add(selKey)))
  }, [selKey, changeGroups])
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
        activeScheduleId={activeScheduleId}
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
        openGroups={openGroups}
        onToggleGroup={toggleGroup}
        nameOf={nameOf}
        operatorNameOf={operatorNameOf}
        profileTag={(s) => otherProfileOf(s, summaries, profiles, accounts)}
      />
      {rowMenu.element}
    </>
  )
}

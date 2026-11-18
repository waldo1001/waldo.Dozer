import { useMemo } from 'react'
import { useOverview } from '../overview/OverviewProvider'
import { statusBadge } from '../overview/sessionTree'
import { useShell } from '../shell/ShellProvider'
import { SectionToggle } from '../shell/Sidebar'
import { scheduledOf, scheduleRoute, type ScheduledEntry } from './model'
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
}

/** B9.1, B9.2: nothing while no schedule is visible (P29). */
export function ScheduledSectionView({ entries, activeId, activeScheduleId, onOpenSchedule, onSelectRun }: ScheduledSectionViewProps): React.JSX.Element | null {
  const { collapsedSections } = useShell()
  if (entries.length === 0) return null
  return (
    <nav className="sp-section sch-section" aria-label="Scheduled">
      <div className="section-head">
        <SectionToggle id="scheduled" label="Scheduled" />
      </div>
      {collapsedSections.has('scheduled') ? null : (
        <div id="section-scheduled">
          {entries.map(({ schedule, label, openRuns }) => (
            <div key={schedule.id} className="sch-block">
              <button className={`sp-session sch-row${schedule.id === activeScheduleId ? ' selected' : ''}`} onClick={() => onOpenSchedule(schedule.id)} title={`${schedule.timing} · ${schedule.projectPath}`}>
                <span className={`sp-session-title${schedule.deleted ? ' sch-deleted' : ''}`}>{label}</span>
                {schedule.paused && <span className="sch-pill">Paused</span>}
                {schedule.attention !== null && schedule.attention !== '' && (
                  <span className="sch-warn" title={schedule.attention}>
                    !
                  </span>
                )}
              </button>
              {openRuns.map((s) => (
                <button key={s.id} className={`sp-session sch-run${s.id === activeId ? ' selected' : ''}`} onClick={() => onSelectRun(s.id)} title={`${s.status}`}>
                  <span className="tr-badge">{statusBadge(s.status)}</span>
                  <span className={`sp-session-title${s.unread ? ' unread' : ''}`}>{s.title || 'Untitled'}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </nav>
  )
}

/** Layout slot `tree`, between Chats and Spaces (decision 1028, amends P27): the schedules and their open runs. */
export function ScheduledSection(): React.JSX.Element | null {
  const { summaries, selectedId, selectSession, profiles } = useOverview()
  const { state, select } = useShell()
  const { schedules } = useSchedules()
  const filter = state.sessionFilter
  const entries = useMemo(() => scheduledOf(schedules, summaries, filter, profiles), [schedules, summaries, filter, profiles])
  const route = state.route
  return (
    <ScheduledSectionView
      entries={entries}
      activeId={selectedId}
      activeScheduleId={route.kind === 'schedule' ? String(route['scheduleId']) : null}
      onOpenSchedule={(id) => select(scheduleRoute(id))}
      onSelectRun={selectSession}
    />
  )
}

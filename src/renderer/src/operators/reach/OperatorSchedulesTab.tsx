import type { Operator } from '../../../../shared/contracts'
import { useOverview } from '../../overview/OverviewProvider'
import { useShell } from '../../shell/ShellProvider'
import { scheduledOf, scheduleRoute } from '../../schedules/model'
import { SchedulesTabView, useScheduleActions } from '../../schedules/SchedulesTab'
import { useSchedules } from '../../schedules/useSchedules'
import { useOperators } from '../useOperators'
import { operatorScheduleEntries, placeLine } from './model'

/** Slice 212b (B8.2): the tab `Schedules` of the operator's screen: 209's tab with the operator's schedules across its spaces. */
export function operatorEmptyTexts(operator: Pick<Operator, 'name'>): readonly [string, string] {
  return [`${operator.name} has no schedules yet.`, 'Ask it in a conversation to run something at set times.']
}

export function OperatorSchedulesTab({ operator }: { operator: Operator }): React.JSX.Element {
  const { schedules } = useSchedules()
  const { summaries, selectSession } = useOverview()
  const { select } = useShell()
  const { operators } = useOperators()
  const { busy, notes, togglePause, runNow } = useScheduleActions()
  const entries = operatorScheduleEntries(scheduledOf(schedules, summaries), operator, operators)
  return (
    <SchedulesTabView
      entries={entries}
      summaries={summaries}
      newSchedule={{ enabled: false, reason: `Ask ${operator.name} in a conversation to make a schedule.` }}
      busy={busy}
      notes={notes}
      onNewSchedule={() => undefined}
      onOpenSchedule={(id) => select(scheduleRoute(id))}
      onSelectRun={selectSession}
      onTogglePause={togglePause}
      onRunNow={runNow}
      sub={(schedule) => placeLine(schedule, operator)}
      emptyTexts={operatorEmptyTexts(operator)}
    />
  )
}

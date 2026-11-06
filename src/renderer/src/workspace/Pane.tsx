import type { SessionSummary } from '../../../shared/contracts'
import { accountOfSummary } from '../accounts/labels'
import { useOverview } from '../overview/OverviewProvider'
import { SessionView } from '../overview/SessionView'
import type { PaneIndex } from './layout'

interface PaneProps {
  pane: PaneIndex
  summary: SessionSummary
  focused: boolean
  onFocus(): void
  /** B4: a failed Mark done of this session, shown in its own `.sv-error`. */
  error?: string | null
  onDismissError?: () => void
}

/** B6: one of the two hosts of a `SessionView`; a click or keyboard focus inside it focuses the pane. */
export function Pane({ pane, summary, focused, onFocus, error, onDismissError }: PaneProps): React.JSX.Element {
  const { profiles, accounts } = useOverview()
  return (
    <div className={`ws-pane${focused ? ' focused' : ''}`} data-pane={pane} onPointerDownCapture={onFocus} onFocusCapture={onFocus}>
      <SessionView
        key={summary.id}
        summary={summary}
        profile={profiles.find((p) => p.id === summary.profileId)}
        account={accountOfSummary(summary, profiles, accounts)}
        shortcutsActive={focused}
        externalError={error}
        onDismissExternalError={onDismissError}
      />
    </div>
  )
}

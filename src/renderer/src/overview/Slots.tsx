import { accountOfSummary } from '../accounts/labels'
import { useShell } from '../shell/ShellProvider'
import { NeedsMe } from './NeedsMe'
import { SessionView } from './SessionView'
import { Tree } from './Tree'
import { useOverview } from './OverviewProvider'

/** Layout slot `top`: the Fake SDK badge (CLAUNES_FAKE_SDK=1) and Needs me. */
export function NeedsMeSlot(): React.JSX.Element {
  const { needsMe, profiles, loginAccounts, selectedId, selectSession, fakeSdk } = useOverview()
  return (
    <>
      {fakeSdk && (
        <div className="fake-sdk-row">
          <span className="fake-sdk-badge" title="CLAUNES_FAKE_SDK=1: sessions run on a scripted fake. No Claude Code process is started and no login is used.">
            Fake SDK
          </span>
        </div>
      )}
      <NeedsMe sessions={needsMe} profiles={profiles} loginAccounts={loginAccounts} selectedId={selectedId} onSelect={selectSession} />
    </>
  )
}

/** Layout slot `tree`: Profile -> Project -> Session, plus the New session button. */
export function TreeSlot(): React.JSX.Element {
  const { summaries, profiles, selectedId, selectSession, openNewSession } = useOverview()
  return (
    <>
      <Tree sessions={summaries} profiles={profiles} selectedId={selectedId} onSelect={selectSession} onNewSession={openNewSession} />
      <div className="ov-sidebar-foot">
        <button className="ov-button" onClick={() => openNewSession()}>
          New session <kbd>⌘N</kbd>
        </button>
      </div>
    </>
  )
}

/** Detail route `{ kind: 'session', sessionId }`. */
export function SessionRoute({ sessionId }: { sessionId: string }): React.JSX.Element {
  const { summaries, profiles, accounts } = useOverview()
  const { select } = useShell()
  const summary = summaries.find((s) => s.id === sessionId)
  if (!summary) {
    return (
      <div className="ov-empty">
        <p className="muted">This session is not in the list.</p>
        <button className="ov-button" onClick={() => select({ kind: 'home' })}>
          Back
        </button>
      </div>
    )
  }
  return (
    <div className="session-route">
      <SessionView key={summary.id} summary={summary} profile={profiles.find((p) => p.id === summary.profileId)} account={accountOfSummary(summary, profiles, accounts)} />
    </div>
  )
}

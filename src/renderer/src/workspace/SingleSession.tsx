import { useEffect } from 'react'
import type { SessionSummary } from '../../../shared/contracts'
import { accountOfSummary } from '../accounts/labels'
import { api } from '../lib/api'
import { useOverview } from '../overview/OverviewProvider'
import { SessionView } from '../overview/SessionView'
import { offlineReason, type InlineStatus } from '../remote/inlineModel'
import { RemoteBadge } from '../remote/RemoteBadge'

/**
 * B1: a session that is not a tab (a Done source behind "Continued from", "Open session" in the archive) opens alone, as before.
 * Slice 128b (decisions 1502, 1506): `inline` is set for a session of another Mac (or This Mac while attached): the header carries the badge,
 * and send, answer, stop and the setters are off while that Mac is not connected. Its profile and account are the other side's, so none is looked up.
 */
export function SingleSession({ summary, inline }: { summary: SessionSummary; inline?: { hostId: string | null; status: InlineStatus } }): React.JSX.Element {
  const { profiles, accounts } = useOverview()
  const id = summary.id
  const reportsHere = inline === undefined || inline.hostId === null
  // B9: reports what is on screen itself, and only through setVisible (never `workspace.reportVisible`, which would make the id bounce the route).
  // A session of another Mac is not this Mac's to report (its own calls go over the connection).
  useEffect(() => {
    if (!reportsHere) return
    const report = (): void => void api.sessions.setVisible(document.hasFocus() ? [id] : [])
    report()
    window.addEventListener('focus', report)
    window.addEventListener('blur', report)
    return () => {
      window.removeEventListener('focus', report)
      window.removeEventListener('blur', report)
      void api.sessions.setVisible([])
    }
  }, [id, reportsHere])
  return (
    <div className="session-route">
      <SessionView
        key={id}
        summary={summary}
        profile={inline ? undefined : profiles.find((p) => p.id === summary.profileId)}
        account={inline ? undefined : accountOfSummary(summary, profiles, accounts)}
        inline={inline ? { hostId: inline.hostId, name: inline.status.name, badge: <RemoteBadge hostId={inline.hostId} inline={inline.status} />, offlineReason: offlineReason(inline.status.state, inline.status.name) } : undefined}
      />
    </div>
  )
}

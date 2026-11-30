import { useEffect } from 'react'
import type { SessionSummary } from '../../../shared/contracts'
import { accountOfSummary } from '../accounts/labels'
import { api } from '../lib/api'
import { useOverview } from '../overview/OverviewProvider'
import { SessionView } from '../overview/SessionView'
import { useShell } from '../shell/ShellProvider'
import type { Route } from '../shell/store'
import { trashedMessage, useTrashedAt } from '../spaces/useTrashedAt'
import { routeTarget } from './layout'
import { SpaceWorkspace } from './SpaceWorkspace'
import { useWorkspace } from './WorkspaceProvider'
import './workspace.css'

/** B1: a session that is not a tab (a Done source behind "Continued from", "Open session" in the archive) opens alone, as before. */
function SingleSession({ summary }: { summary: SessionSummary }): React.JSX.Element {
  const { profiles, accounts } = useOverview()
  const id = summary.id
  // B9: reports what is on screen itself, and only through setVisible (never `workspace.reportVisible`, which would make the id bounce the route).
  useEffect(() => {
    const report = (): void => void api.sessions.setVisible(document.hasFocus() ? [id] : [])
    report()
    window.addEventListener('focus', report)
    window.addEventListener('blur', report)
    return () => {
      window.removeEventListener('focus', report)
      window.removeEventListener('blur', report)
      void api.sessions.setVisible([])
    }
  }, [id])
  return (
    <div className="session-route">
      <SessionView key={id} summary={summary} profile={profiles.find((p) => p.id === summary.profileId)} account={accountOfSummary(summary, profiles, accounts)} />
    </div>
  )
}

/** Detail route `{ kind: 'session', sessionId }` and `{ kind: 'space', path }` (B1). */
export function WorkspaceRoute({ route }: { route: Route }): React.JSX.Element {
  const { summaries, listLoaded } = useOverview()
  const { select } = useShell()
  const { visible } = useWorkspace()
  // Slice 126b (P7): until the first list has arrived no session is judged missing, so a session route shows nothing yet.
  const waiting = !listLoaded && route.kind === 'session'
  const target = routeTarget(route, summaries, visible)
  const trashedAt = useTrashedAt(String((route as Record<string, unknown>)['sessionId']), !waiting && target.kind === 'missing')
  if (waiting) return <></>
  if (target.kind === 'workspace') return <SpaceWorkspace key={target.path} path={target.path} focusSessionId={target.focus} />
  if (target.kind === 'single') {
    const summary = summaries.find((s) => s.id === target.sessionId)
    return summary ? <SingleSession key={summary.id} summary={summary} /> : <></>
  }
  // B11.3: a trashed session says so; nothing is shown while main is asked.
  if (trashedAt === undefined) return <></>
  return (
    <div className="ov-empty">
      <p className="muted">{trashedMessage(trashedAt)}</p>
      <button className="ov-button" onClick={() => select({ kind: 'home' })}>
        Back
      </button>
    </div>
  )
}

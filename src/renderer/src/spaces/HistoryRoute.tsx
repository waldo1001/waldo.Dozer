import { useEffect, useState } from 'react'
import type { ArchiveHit, SessionSummary } from '../../../shared/contracts'
import { Detail } from '../archive/ArchiveBrowser'
import { hitAccountLabel, hitProfile } from '../archive/model'
import { api } from '../lib/api'
import { useOverview } from '../overview/OverviewProvider'
import { ReopenButton } from '../schedules/ReopenButton'
import { useShell } from '../shell/ShellProvider'
import { trashedMessage, useTrashedAt } from './useTrashedAt'

/** The hit the archive would give for a session whose index row is missing (the session itself is all we know). */
function hitFromSummary(s: SessionSummary): ArchiveHit {
  return {
    sessionId: s.id,
    profileId: s.profileId === '' ? null : s.profileId,
    accountId: s.accountId ?? null,
    projectPath: s.projectPath,
    title: s.title,
    startedAt: s.startedAt,
    endedAt: s.endedAt,
    turns: s.turns,
    snippet: '',
    attribution: s.origin === 'import' ? 'mixed' : 'exact',
    resumable: false
  }
}

/**
 * Detail route `{ kind: 'history', sessionId }` (decision 78): a Done or history session of a space opens read-only through
 * the archive replay, with Export and Resume exactly as in the archive browser. A Done Claunes session offers "Open session".
 */
export function HistoryRoute({ sessionId }: { sessionId: string }): React.JSX.Element {
  const { summaries, spaces, profiles, accounts } = useOverview()
  const { select } = useShell()
  const [hit, setHit] = useState<ArchiveHit | null>(null)
  const summary = summaries.find((s) => s.id === sessionId) ?? spaces.flatMap((s) => s.done).find((s) => s.id === sessionId)

  useEffect(() => {
    let live = true
    setHit(null)
    api.archive.search({ text: '', sessionIds: [sessionId], limit: 1 }).then(
      (hits) => live && setHit(hits[0] ?? (summary ? hitFromSummary(summary) : null)),
      () => live && setHit(summary ? hitFromSummary(summary) : null)
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId])

  const missing = !summary && !hit
  const trashedAt = useTrashedAt(sessionId, missing)
  if (missing) {
    // B11.3: main is asked first; nothing is shown while it answers.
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
  // Slice 88c (P32): a closed scheduled run can go back to idle.
  const reopen = summary?.scheduleId && summary.status === 'done' ? <ReopenButton sessionId={sessionId} /> : null
  if (!hit)
    return (
      <>
        {reopen}
        <p className="muted ar-pad">Loading…</p>
      </>
    )
  return (
    <div className="ar-pane history-route">
      {reopen}
      <Detail key={hit.sessionId} hit={hit} profile={hitProfile(hit, profiles)} accountLabel={hitAccountLabel(hit, accounts)} liveFallback={summary?.origin === 'claunes'} />
    </div>
  )
}

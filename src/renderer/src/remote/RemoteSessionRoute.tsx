import { useEffect, useState } from 'react'
import type { SessionId, SessionSummary } from '../../../shared/contracts'
import { deviceWord } from '../../../shared/device'
import type { RemoteOpenGroup } from '../../../shared/remote'
import { api } from '../lib/api'
import { isWindowsRenderer } from '../lib/platformKeys'
import { useOverview } from '../overview/OverviewProvider'
import { useShell } from '../shell/ShellProvider'
import { SingleSession } from '../workspace/SingleSession'
import { createInlineLink, inlineSummaryOf, routeFallback, type InlineStatus } from './inlineModel'
import { shownHostId } from './remoteSectionModel'
import { useRemote } from './useRemote'

// Every route instance sends its calls through this one chain, so a clear and a new target of two routes never overtake each other.
const link = createInlineLink((target) => api.remote.setInline(target))

/**
 * Slice 258h (F2): what the route reads instead of the session, `null` when the session shows. A computer lists only its open sessions, and
 * at most `MAX_OPEN_ROWS` of them, so once its list is here the session may never arrive: a Done one, or an open one past those rows.
 */
export function openingNote({ linked, summary, state, name }: { linked: boolean; summary: SessionSummary | null; state: RemoteOpenGroup['state'] | undefined; name: string }): string | null {
  if (!linked) return ''
  if (summary !== null) return null
  if (state === 'open') return `This session is not among the open sessions ${name} shows here. It may be Done. Switch to ${name} at the top of the sidebar to find it.`
  if (state === 'unreachable') return `Not connected to ${name}.`
  return `Looking for the session on ${name}…`
}

/**
 * Slice 128b (decisions 1502, 1503, 1509): the route `{ kind: 'remote-session', hostId, sessionId }`. It opens a session of another Mac, or of
 * This Mac while the window shows another one, as a single view in this window: no switch, never a tab or a pane. It sets the inline target on
 * mount and clears it on unmount, always `setInline(null)` first. The session is never judged "missing" against the overview's list, because it
 * is not on it: the summary comes from the host's Remote group and from `remote:inline-summary`.
 */
export function RemoteSessionRoute({ hostId, sessionId }: { hostId: string | null; sessionId: SessionId }): React.JSX.Element {
  const { remoteGroups } = useOverview()
  const { select } = useShell()
  const { status } = useRemote()
  const [linked, setLinked] = useState(false)
  const [inline, setInline] = useState<InlineStatus | null>(null)
  const [pushed, setPushed] = useState<SessionSummary | null>(null)

  useEffect(() => {
    let current = true
    setLinked(false)
    setInline(null)
    setPushed(null)
    const offInline = api.on('remote:inline', (next) => {
      if (next.hostId === hostId) setInline(next)
    })
    const offSummary = api.on('remote:inline-summary', (next) => {
      if (next.id === sessionId) setPushed(next)
    })
    // The view opens once the target is set, so its first snapshot of the log is already routed to the Mac of the session.
    link.open({ hostId, sessionId }).then(
      () => {
        if (current) setLinked(true)
      },
      () => undefined
    )
    return () => {
      current = false
      offInline()
      offSummary()
      void link.close().catch(() => undefined)
    }
  }, [hostId, sessionId])

  // Rule 14: a prune clears the target without an event; when the host leaves `remote.open()` the route falls back.
  const fallback = routeFallback({ hostId, sessionId }, remoteGroups, shownHostId(status))
  useEffect(() => {
    if (fallback.action === 'session') select({ kind: 'session', sessionId: fallback.sessionId })
    else if (fallback.action === 'home') select({ kind: 'home' })
  }, [fallback.action, select]) // eslint-disable-line react-hooks/exhaustive-deps

  const group = remoteGroups?.find((g) => g.hostId === hostId)
  const summary = inlineSummaryOf(sessionId, group, pushed)
  const name = inline?.name ?? group?.name ?? (hostId === null ? `This ${deviceWord(isWindowsRenderer())}` : 'the host')
  const note = openingNote({ linked, summary, state: group?.state, name })
  if (note !== null || summary === null) return <div className="ov-empty remote-opening">{note}</div>
  const shown: InlineStatus = inline ?? { state: 'reconnecting', hostId, name, error: null }
  return <SingleSession key={`${hostId ?? 'this-mac'}:${sessionId}`} summary={summary} inline={{ hostId, status: shown }} />
}

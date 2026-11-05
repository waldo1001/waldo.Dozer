import { useEffect, useState } from 'react'
import type { ChatEvent, PermissionAnswer, Profile, SessionSummary } from '../../../shared/contracts'
import { ChatPane } from '../chat/ChatPane'
import { api } from '../lib/api'
import { projectName, statusBadge } from './sessionTree'

export interface SessionViewProps {
  summary: SessionSummary
  profile: Profile | undefined
}

const DONE_FROM: ReadonlySet<SessionSummary['status']> = new Set(['idle', 'error', 'interrupted'])

/** Chat feed of one session: the log from `sessions.events` plus live `session:event`s (slice 08, behaviours 2 and 4). */
export function SessionView({ summary, profile }: SessionViewProps): React.JSX.Element {
  const id = summary.id
  const [events, setEvents] = useState<ChatEvent[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    // Events that reach the renderer before the snapshot's answer were emitted before the snapshot was taken (one ordered
    // pipe), so they are already inside it. Everything after is appended.
    let ready = false
    setEvents([])
    const off = api.on('session:event', ({ sessionId, event }) => {
      if (sessionId === id && ready) setEvents((current) => [...current, event])
    })
    void api.sessions.events(id).then((snapshot) => {
      setEvents(snapshot)
      ready = true
    })
    return off
  }, [id])

  // Behaviour 2: opening marks read and reports the session as viewed; a background window views nothing (decision 23).
  useEffect(() => {
    const view = (): void => void api.sessions.setViewed(document.hasFocus() ? id : null)
    void api.sessions.markRead(id)
    view()
    window.addEventListener('focus', view)
    window.addEventListener('blur', view)
    return () => {
      window.removeEventListener('focus', view)
      window.removeEventListener('blur', view)
      void api.sessions.setViewed(null)
    }
  }, [id])
  useEffect(() => {
    if (summary.unread) void api.sessions.markRead(id)
  }, [id, summary.unread])

  const report = (e: unknown): void => setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))
  const canDone = DONE_FROM.has(summary.status)

  return (
    <div className="session-view">
      <header className="sv-header">
        <span className="tr-dot" style={{ background: profile?.color ?? '#8a8780' }} aria-hidden />
        <div className="sv-heading">
          <div className="sv-title">
            {statusBadge(summary.status)} {summary.title || 'Untitled'}
          </div>
          <div className="sv-sub">
            {profile?.name ?? 'Unknown profile'} · <span title={summary.projectPath}>{projectName(summary.projectPath)}</span> · {summary.model ?? 'default model'} · {summary.permissionMode} mode
          </div>
        </div>
        <button className="ov-button" disabled={!canDone} title={canDone ? 'Hide from the list; it stays in the archive' : 'Only a session that is not working can be marked done'} onClick={() => void api.sessions.markDone(id).catch(report)}>
          Done
        </button>
      </header>
      {error && (
        <div className="sv-error" role="alert" onClick={() => setError(null)}>
          {error}
        </div>
      )}
      <div className="sv-chat">
        <ChatPane
          key={id}
          events={events}
          onSend={(text, attachments) => void api.sessions.send(id, text, attachments).catch(report)}
          onAnswer={(requestId, answer: PermissionAnswer) => void api.sessions.answer(id, requestId, answer).catch(report)}
          onStop={() => void api.sessions.stop(id).catch(report)}
        />
      </div>
    </div>
  )
}

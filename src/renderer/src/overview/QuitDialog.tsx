import { useEffect, useState } from 'react'
import type { SessionSummary } from '../../../shared/contracts'
import { api } from '../lib/api'
import { projectName, runningTasksSuffix } from './sessionTree'

/** Decision 22: quitting with working sessions asks first; confirming interrupts them and marks them resumable. */
export function QuitDialog(): React.JSX.Element | null {
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null)
  const [quitting, setQuitting] = useState(false)

  useEffect(() => api.on('app:quit-requested', ({ workingSessions }) => setSessions(workingSessions)), [])
  const cancel = (): void => {
    setSessions(null)
    setQuitting(false)
    void api.sessions.cancelQuit()
  }
  useEffect(() => {
    if (!sessions) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') cancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sessions])

  if (!sessions) return null
  return (
    <QuitDialogView
      sessions={sessions}
      quitting={quitting}
      onCancel={cancel}
      onConfirm={() => {
        setQuitting(true)
        void api.sessions.confirmQuit()
      }}
    />
  )
}

/** Slice 98 (B6): the dialog markup, stateless so a test can render it. */
export function QuitDialogView(props: { sessions: SessionSummary[]; quitting: boolean; onCancel(): void; onConfirm(): void }): React.JSX.Element {
  const { sessions, quitting, onCancel, onConfirm } = props
  return (
    <div className="ov-overlay">
      <div className="ov-dialog" role="alertdialog" aria-label="Quit Claunes Agents">
        <h2>Quit with {sessions.length === 1 ? 'a session' : `${sessions.length} sessions`} still working?</h2>
        <p>Quitting interrupts these sessions and stops their running tasks. They resume when you send a message.</p>
        <div className="qd-list">
          {sessions.map((s) => (
            <div key={s.id} className="qd-row">
              <span>{s.status === 'waiting' ? '🟠' : '🟢'}</span>
              <span className="qd-title">{s.title || 'Untitled'}</span>
              {runningTasksSuffix(s) !== '' && <span className="nm-sub">{runningTasksSuffix(s)}</span>}
              <span className="nm-sub">{projectName(s.projectPath)}</span>
            </div>
          ))}
        </div>
        <div className="ov-actions">
          <button className="ov-button" onClick={onCancel} disabled={quitting}>
            Keep working
          </button>
          <button className="ov-button danger" disabled={quitting} onClick={onConfirm}>
            {quitting ? 'Quitting…' : 'Interrupt and quit'}
          </button>
        </div>
      </div>
    </div>
  )
}

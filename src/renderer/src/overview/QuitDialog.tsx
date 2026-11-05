import { useEffect, useState } from 'react'
import type { SessionSummary } from '../../../shared/contracts'
import { api } from '../lib/api'
import { projectName } from './sessionTree'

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
    <div className="ov-overlay">
      <div className="ov-dialog" role="alertdialog" aria-label="Quit Claunes Agents">
        <h2>Quit with {sessions.length === 1 ? 'a session' : `${sessions.length} sessions`} still working?</h2>
        <p>Quitting interrupts these sessions. They stay in your list as interrupted and resume when you send a message.</p>
        <div className="qd-list">
          {sessions.map((s) => (
            <div key={s.id} className="qd-row">
              <span>{s.status === 'waiting' ? '🟠' : '🟢'}</span>
              <span className="qd-title">{s.title || 'Untitled'}</span>
              <span className="nm-sub">{projectName(s.projectPath)}</span>
            </div>
          ))}
        </div>
        <div className="ov-actions">
          <button className="ov-button" onClick={cancel} disabled={quitting}>
            Keep working
          </button>
          <button
            className="ov-button danger"
            disabled={quitting}
            onClick={() => {
              setQuitting(true)
              void api.sessions.confirmQuit()
            }}
          >
            {quitting ? 'Quitting…' : 'Interrupt and quit'}
          </button>
        </div>
      </div>
    </div>
  )
}

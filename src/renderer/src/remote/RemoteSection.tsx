import { useEffect, useRef } from 'react'
import { statusBadge, statusTitle } from '../overview/sessionTree'
import { switchConfirmText } from './remoteModel'
import { REMOTE_HEADING, groupBody, moreLine, remoteSectionVisible } from './remoteSectionModel'
import { useRemoteOpen } from './useRemoteOpen'
import './remote.css'

/**
 * Slice 127c (decisions 1491-1498): the section under Scheduled that lists the open sessions of every other Mac, one group per host.
 * A row switches the window to that Mac and opens the session. Nothing renders without a group. The hook stays mounted either way,
 * so a notification click (`remote:open-session`) works while the section is hidden.
 */
export function RemoteSection(): React.JSX.Element | null {
  const { groups, confirm, error, open, confirmSwitch, cancelSwitch, retry } = useRemoteOpen()
  // A notification click can ask while the tree slot is scrolled away: bring the question into view when it appears.
  const question = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (confirm) question.current?.scrollIntoView?.({ block: 'nearest' })
  }, [confirm])
  const asking = confirm ? (
    <div className="remote-confirm" ref={question}>
      <p>{switchConfirmText(confirm.target.hostId === null ? null : confirm.name)}</p>
      <div className="card-actions">
        <button onClick={confirmSwitch}>Switch</button>
        <button onClick={cancelSwitch}>Cancel</button>
      </div>
    </div>
  ) : null
  if (!remoteSectionVisible(groups)) return asking
  return (
    <nav className="sp-section remote-section" aria-label={REMOTE_HEADING}>
      <div className="section-head">
        <span className="remote-heading">{REMOTE_HEADING}</span>
        <span className="section-icon-slot" aria-hidden="true" />
      </div>
      <div id="section-remote">
        {groups.map((g) => {
          const body = groupBody(g)
          const more = moreLine(g)
          return (
            <div key={g.hostId ?? 'this-mac'} className="remote-group">
              <div className="remote-group-name">{g.name}</div>
              {body.kind === 'rows'
                ? g.sessions.map((s) => (
                    <button key={s.id} className="sp-session" onClick={() => open({ hostId: g.hostId, sessionId: s.id })} title={`${statusTitle(s)} · ${g.name}`}>
                      <span className="tr-badge">{statusBadge(s.status, s.unread, s.runningTasks)}</span>
                      <span className={`sp-session-title${s.unread ? ' unread' : ''}`}>{s.title || 'Untitled'}</span>
                    </button>
                  ))
                : null}
              {body.line ? (
                <p className="sidebar-note remote-note">
                  {body.line}
                  {body.retry && g.hostId !== null ? (
                    <>
                      {' '}
                      <button className="remote-retry" onClick={() => retry(g.hostId as string)}>
                        Retry
                      </button>
                    </>
                  ) : null}
                </p>
              ) : null}
              {more ? <p className="sidebar-note remote-note">{more}</p> : null}
            </div>
          )
        })}
      </div>
      {error ? <p className="sidebar-note error">{error}</p> : null}
      {asking}
    </nav>
  )
}

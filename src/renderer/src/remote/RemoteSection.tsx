import { statusBadge, statusTitle } from '../overview/sessionTree'
import { REMOTE_HEADING, groupBody, moreLine, remoteSectionVisible } from './remoteSectionModel'
import { useRemoteOpen } from './useRemoteOpen'
import './remote.css'

/**
 * Slice 127c (decisions 1491-1498): the section under Scheduled that lists the open sessions of every other Mac, one group per host.
 * A row opens the session in this window (128b: the route `remote-session`), without switching. Nothing renders without a group. The hook stays
 * mounted either way, so a notification click (`remote:open-session`) works while the section is hidden.
 */
export function RemoteSection(): React.JSX.Element | null {
  const { groups, open, retry, selected } = useRemoteOpen()
  if (!remoteSectionVisible(groups)) return null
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
                    <button key={s.id} className={`sp-session${selected !== null && selected.hostId === g.hostId && selected.sessionId === s.id ? ' selected' : ''}`} onClick={() => open({ hostId: g.hostId, sessionId: s.id })} title={`${statusTitle(s)} · ${g.name}`}>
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
    </nav>
  )
}

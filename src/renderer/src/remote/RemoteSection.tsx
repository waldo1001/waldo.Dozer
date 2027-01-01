import { useMemo } from 'react'
import { useRemoteOperators } from '../operators/remote/useRemoteOperators'
import { nestRowsByFirst } from '../nested/tree'
import { useOverview } from '../overview/OverviewProvider'
import { statusBadge, statusTitle } from '../overview/sessionTree'
import { useShell } from '../shell/ShellProvider'
import { SectionToggle } from '../shell/Sidebar'
import { folderGroups } from './remoteFolders'
import { mergeRemote } from './spaceMatch'
import { useRemote } from './useRemote'
import { REMOTE_HEADING, groupBody, moreLine, remoteOpenCount, remoteSectionVisible, withoutOperatorConversations } from './remoteSectionModel'
import { useRemoteOpen } from './useRemoteOpen'
import { useSpaceLinks } from './useSpaceLinks'
import './remote.css'

/**
 * Slice 127c (decisions 1491-1498): the section under Scheduled that lists the open sessions of every other Mac, one group per host.
 * Slice 131: the header folds like Chats and Scheduled (id `remote`) and shows the open count. A row opens the session in this window (128b: the route `remote-session`), without switching. Nothing renders without a group. The hook stays
 * mounted either way, so a notification click (`remote:open-session`) works while the section is hidden.
 */
export function RemoteSection(): React.JSX.Element | null {
  const { groups: all, open, retry, selected } = useRemoteOpen()
  const { collapsedSections } = useShell()
  const { spaces } = useOverview()
  const { status } = useRemote()
  // Slice 134b (P14): what merged into a space is not listed here, nor counted; the section lists what is left.
  const { links } = useSpaceLinks()
  const operatorGroups = useRemoteOperators() // slice 221 (B2): their conversations show under the operator only
  const groups = useMemo(() => mergeRemote(spaces ?? [], withoutOperatorConversations(all, operatorGroups), status.showsHost, links).leftovers, [spaces, all, operatorGroups, status.showsHost, links])
  if (!remoteSectionVisible(groups)) return null
  return (
    <nav className="sp-section remote-section" aria-label={REMOTE_HEADING}>
      <div className="section-head">
        <SectionToggle id="remote" label={REMOTE_HEADING} count={remoteOpenCount(groups)} />
        <span className="section-icon-slot" aria-hidden="true" />
      </div>
      {collapsedSections.has('remote') ? null : (
        <div id="section-remote">
          {groups.map((g) => {
            const body = groupBody(g)
            const more = moreLine(g)
            return (
              <div key={g.hostId ?? 'this-mac'} className="remote-group">
                <div className="remote-group-name">{g.name}</div>
                {body.kind === 'rows'
                  ? folderGroups(g.sessions).map((f) => (
                      <div key={f.key} className="remote-folder">
                        <div className="remote-folder-name" title={f.key}>
                          {f.label}
                        </div>
                        {nestRowsByFirst(f.sessions).map(({ session: s, depth }) => (
                          <button key={s.id} className={`sp-session${depth === 1 ? ' child' : ''}${selected !== null && selected.hostId === g.hostId && selected.sessionId === s.id ? ' selected' : ''}`} onClick={() => open({ hostId: g.hostId, sessionId: s.id })} title={`${statusTitle(s)} · ${g.name}`}>
                            {depth === 1 && (
                              <span className="sp-child-mark" aria-hidden>
                                ↳
                              </span>
                            )}
                            <span className="tr-badge">{statusBadge(s.status, s.unread, s.runningTasks)}</span>
                            <span className={`sp-session-title${s.unread ? ' unread' : ''}`}>{s.title || 'Untitled'}</span>
                          </button>
                        ))}
                      </div>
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
      )}
    </nav>
  )
}

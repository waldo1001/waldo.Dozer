import { useEffect, useMemo, useRef, useState } from 'react'
import type { SessionSummary } from '../../../shared/contracts'
import { useOverview } from '../overview/OverviewProvider'
import { statusBadge, statusTitle } from '../overview/sessionTree'
import { useShell } from '../shell/ShellProvider'
import { useSessionRowMenu } from '../sessionLinks/useSessionRowMenu'
import { SectionToggle } from '../shell/Sidebar'
import { ActionIcon } from '../sidebarActions/ActionIcon'
import { archiveRouteOf, historyMarker } from '../spaces/model'
import { ASSISTANT_TITLE } from '../../../shared/assistant'
import { useRemote } from '../remote/useRemote'
import { chatAccountLabel, CHAT_DONE_LIMIT, chatRowTitle, chatsOf } from './model'
import { shortcutLabel } from '../lib/platformKeys'
import './chats.css'

function shortDate(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

/** Slice 152e (E5): the Assistant's icon in front of its row. */
function AssistantRowIcon(): React.JSX.Element {
  return (
    <span className="sp-assistant-icon" aria-hidden>
      <ActionIcon kind="assistant" />
    </span>
  )
}

/**
 * Slice 45b (B14, P5, P18, P19): the Chats section above Spaces. All live chats, newest first; Done chats in a collapsed group (newest 50,
 * then a link to the Archive).
 */
export function ChatsSection(): React.JSX.Element {
  const { summaries, selectedId, selectSession, openNewChat, openAssistant, chatFolder, accounts } = useOverview()
  const { status: remote } = useRemote()
  const { state, select, collapsedSections } = useShell()
  const rowMenu = useSessionRowMenu()
  const route = state.route
  const activeId = route.kind === 'history' ? String(route['sessionId']) : selectedId
  const { live, done, doneCount } = useMemo(() => chatsOf(summaries, chatFolder), [summaries, chatFolder])

  // Decision 103 as in Spaces: a selected Done chat opens the group once; the same id never overrules a later collapse. Not remembered.
  const [doneOpen, setDoneOpen] = useState(false)
  const lastAuto = useRef<string | null>(null)
  useEffect(() => {
    if (activeId === null || activeId === lastAuto.current || !done.some((s) => s.id === activeId)) return
    lastAuto.current = activeId
    setDoneOpen(true)
  }, [activeId, done])

  const tooltip = (s: SessionSummary): string => `${statusTitle(s)} · ${chatAccountLabel(s, accounts)}`

  return (
    <nav className="sp-section chats-section" aria-label="Chats">
      <div className="section-head">
        <SectionToggle id="chats" label="Chats" count={live.length} />
        {!remote.showsHost && (
          <button className="icon-button" onClick={() => void openAssistant()} title={ASSISTANT_TITLE} aria-label={ASSISTANT_TITLE}>
            <ActionIcon kind="assistant" />
          </button>
        )}
        <button className="icon-button" onClick={() => openNewChat()} title={`New chat (${shortcutLabel(['primary', 'shift', 'N'])})`} aria-label="New chat">
          <ActionIcon kind="chat" />
        </button>
      </div>
      {collapsedSections.has('chats') ? null : (
        <div id="section-chats">
          {live.map((s) => (
            <button key={s.id} className={`sp-session${s.id === activeId ? ' selected' : ''}`} onClick={() => selectSession(s.id)} onContextMenu={(e) => rowMenu.open(e, s)} title={tooltip(s)}>
              <span className="tr-badge">{statusBadge(s.status, s.unread, s.runningTasks)}</span>
              {s.assistant === true && <AssistantRowIcon />}
              <span className={`sp-session-title${s.unread ? ' unread' : ''}`}>{chatRowTitle(s)}</span>
            </button>
          ))}
          {live.length === 0 && done.length === 0 && <p className="sidebar-note">No chats yet.</p>}
          {done.length > 0 && (
            <>
              <button className="sp-done-toggle" aria-expanded={doneOpen} onClick={() => setDoneOpen((open) => !open)}>
                <span className="sp-caret" aria-hidden>
                  {doneOpen ? '▾' : '▸'}
                </span>
                Done ({doneCount})
              </button>
              {doneOpen &&
                done.map((s) => (
                  <button key={s.id} className={`sp-session done${s.id === activeId ? ' selected' : ''}`} onClick={() => select({ kind: 'history', sessionId: s.id })} onContextMenu={(e) => rowMenu.open(e, s)} title={tooltip(s)}>
                    {s.assistant === true && <AssistantRowIcon />}
                    <span className="sp-session-title">{chatRowTitle(s)}</span>
                    {historyMarker(s) && <span className="sp-marker" title="From before Claunes or from outside it: opens read-only">history</span>}
                    <span className="sp-date">{shortDate(s.endedAt ?? s.startedAt)}</span>
                  </button>
                ))}
              {doneOpen && doneCount > CHAT_DONE_LIMIT && (
                <button className="sp-link" onClick={() => select(archiveRouteOf({ path: chatFolder, worktreePaths: [] }))}>
                  Show all {doneCount} in Archive
                </button>
              )}
            </>
          )}
        </div>
      )}
      {rowMenu.element}
    </nav>
  )
}

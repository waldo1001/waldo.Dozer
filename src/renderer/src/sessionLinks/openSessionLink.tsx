import { createContext } from 'react'
import type { SessionId } from '../../../shared/contracts'
import { sessionLinkOf } from '../../../shared/sessionLinks'

/**
 * Slice 48b (B25, B26): set by `SessionLinkProvider` so a session link in a reply opens that session. The provider wraps the whole app, so links are clickable
 * everywhere Markdown renders inside it (the Files tab preview and plan cards too). Default `null` (no provider, as in tests): inert. This file imports nothing from main or the bridge, so `Markdown.tsx` and the tests can use it without a window.
 */
export const OpenSessionLinkContext = createContext<((id: string) => void) | null>(null)

/** The anchor of a session link: a click opens the session and never navigates. Hook-free, so a test can reach `onClick`. */
export function sessionLinkAnchor(open: (id: string) => void, id: string, children: React.ReactNode, onContextMenu?: (event: React.MouseEvent) => void): React.JSX.Element {
  return (
    <a
      href={sessionLinkOf(id)}
      className="md-path"
      rel="noreferrer noopener"
      title="Open this session"
      onContextMenu={onContextMenu}
      onClick={(event) => {
        event.preventDefault()
        open(id)
      }}
    >
      {children}
    </a>
  )
}

export type SessionLinkTarget = { kind: 'session'; sessionId: SessionId } | { kind: 'history'; sessionId: SessionId }

/** B26: where a click on a link goes. A Done session opens read-only in history, any other live; an unknown id nowhere. */
export function sessionLinkTarget(list: ReadonlyArray<{ id: string; status: string }>, id: string): SessionLinkTarget | null {
  const found = list.find((s) => s.id === id)
  if (!found) return null
  return found.status === 'done' ? { kind: 'history', sessionId: id } : { kind: 'session', sessionId: id }
}

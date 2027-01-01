import { createContext } from 'react'
import type { SessionId } from '../../../shared/contracts'
import { sessionRefOf } from '../../../shared/sessionLinks'

/** Slice 258h (B11.3): `computer` is the name in a link of another computer; without one the session is one of this side. */
export type OpenSessionLink = (id: string, computer?: string | null) => void

/**
 * Slice 48b (B25, B26): set by `SessionLinkProvider` so a session link in a reply opens that session. The provider wraps the whole app, so links are clickable
 * everywhere Markdown renders inside it (the Files tab preview and plan cards too). Default `null` (no provider, as in tests): inert. This file imports nothing from main or the bridge, so `Markdown.tsx` and the tests can use it without a window.
 */
export const OpenSessionLinkContext = createContext<OpenSessionLink | null>(null)

export const sessionLinkTitle = (computer: string | null): string => (computer === null ? 'Open this session' : `Open this session on ${computer}`)

/** A link without a computer calls `open` with the id alone. */
export const openSessionRef = (open: OpenSessionLink, id: string, computer: string | null): void => (computer === null ? open(id) : open(id, computer))

/** The anchor of a session link: a click opens the session and never navigates. Hook-free, so a test can reach `onClick`. */
export function sessionLinkAnchor(open: OpenSessionLink, id: string, children: React.ReactNode, onContextMenu?: (event: React.MouseEvent) => void, computer: string | null = null): React.JSX.Element {
  return (
    <a
      href={sessionRefOf({ id, computer })}
      className="md-path"
      rel="noreferrer noopener"
      title={sessionLinkTitle(computer)}
      onContextMenu={onContextMenu}
      onClick={(event) => {
        event.preventDefault()
        openSessionRef(open, id, computer)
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

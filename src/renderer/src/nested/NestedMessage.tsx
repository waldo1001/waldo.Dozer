import { useContext } from 'react'
import { parseNestedHeader, type NestedFrom } from '../../../shared/nestedSessions'
import { UserText } from '../chat/UserText'
import { OpenSessionLinkContext, sessionLinkAnchor } from '../sessionLinks/openSessionLink'
import './nested.css'

/** Hook-free body of `NestedMessage`, so a test can reach the link's `onClick`. `open` null: the title is plain text. */
export function NestedMessageView({ from, text, open }: { from: NestedFrom; text: string; open: ((id: string) => void) | null }): React.JSX.Element {
  const body = parseNestedHeader(text)?.body ?? text
  const title = from.title || 'Untitled'
  return (
    <div className={`user-message nested-message ${from.direction}`}>
      <div className="nested-head">
        <span className="nested-from">{from.direction === 'parent' ? 'From parent session' : 'From nested session'}</span>{' '}
        {open ? sessionLinkAnchor(open, from.sessionId, title) : <span className="nested-title">{title}</span>}
      </div>
      {body && <UserText text={body} />}
    </div>
  )
}

/** Slice 62b (B26, P10): a nested message (the parent's prompt in a child, the done notice in a parent) as its own marked block, never like your own. */
export function NestedMessage(props: { from: NestedFrom; text: string }): React.JSX.Element {
  const open = useContext(OpenSessionLinkContext)
  return <NestedMessageView from={props.from} text={props.text} open={open} />
}

import { useContext } from 'react'
import { parseNestedHeader, type NestedFrom } from '../../../shared/nestedSessions'
import { UserText } from '../chat/UserText'
import { OpenSessionLinkContext, sessionLinkAnchor, type OpenSessionLink } from '../sessionLinks/openSessionLink'
import './nested.css'

/** Slice 121c (B13.1): who the block comes from; a `peer` is a session that is neither the parent nor a child. */
const FROM_LABEL: Record<NestedFrom['direction'], string> = { parent: 'From parent session', child: 'From nested session', peer: 'From session' }

/** Hook-free body of `NestedMessage`, so a test can reach the link's `onClick`. `open` null: the title is plain text. */
export function NestedMessageView({ from, text, open }: { from: NestedFrom; text: string; open: OpenSessionLink | null }): React.JSX.Element {
  const body = parseNestedHeader(text)?.body ?? text
  const title = from.title || 'Untitled'
  return (
    <div className={`user-message nested-message ${from.direction}`}>
      <div className="nested-head">
        <span className="nested-from">{FROM_LABEL[from.direction]}</span>{' '}
        {open ? sessionLinkAnchor(open, from.sessionId, title, undefined, from.computer) : <span className="nested-title">{title}</span>}
        {from.computer === undefined ? null : ` on ${from.computer}`}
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

import { useMemo, useState } from 'react'
import type { PermissionAnswer } from '../../../shared/contracts'
import type { ChatEvent } from '../../../shared/contracts'
import { Composer } from './Composer'
import { MessageList } from './MessageList'
import { reduceEvents } from './model'
import { useAttachments } from './useAttachments'
import './highlight.css'
import './chat.css'

export interface ChatPaneProps {
  events: ChatEvent[]
  onSend: (text: string, attachments: string[]) => void
  onAnswer: (requestId: string, answer: PermissionAnswer) => void
  onStop: () => void
  /** Archive replay (slice 11): no composer, no answering. */
  readOnly?: boolean
  /** Decision 76 (empty session): composer placeholder and focus-on-mount. */
  composerPlaceholder?: string
  autoFocusComposer?: boolean
}

/**
 * The conversation for one session, rendered from its ChatEvent log. It knows nothing about where the events
 * come from, so it also renders fixtures and archive replays.
 */
export function ChatPane({ events, onSend, onAnswer, onStop, readOnly = false, composerPlaceholder, autoFocusComposer }: ChatPaneProps): React.JSX.Element {
  const view = useMemo(() => reduceEvents(events), [events])
  const attachments = useAttachments()
  const [dragging, setDragging] = useState(false)

  return (
    <div
      className={`chat${dragging ? ' dragging' : ''}`}
      // Always swallow drops: an unhandled file drop would navigate the whole app window to the file.
      onDragOver={(event) => {
        event.preventDefault()
        if (!readOnly && event.dataTransfer.types.includes('Files')) setDragging(true)
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
      }}
      onDrop={(event) => {
        event.preventDefault()
        setDragging(false)
        if (!readOnly && view.waitingKind !== 'permission' && event.dataTransfer.files.length > 0) {
          void attachments.addFiles(event.dataTransfer.files)
        }
      }}
    >
      <MessageList view={view} readOnly={readOnly} onAnswer={onAnswer} />
      {!readOnly && (
        <div className="chat-footer">
          <div className="chat-column">
            <Composer status={view.status} waitingKind={view.waitingKind} attachments={attachments} onSend={onSend} onStop={onStop} placeholder={composerPlaceholder} autoFocus={autoFocusComposer} />
          </div>
        </div>
      )}
      {dragging && <div className="drop-hint">Drop files to attach (5 MB each)</div>}
    </div>
  )
}

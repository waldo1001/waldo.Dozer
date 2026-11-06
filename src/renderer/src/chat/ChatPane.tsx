import { useMemo, useState } from 'react'
import type { AccountUsage, ChatEvent, PermissionAnswer, TerminalRunResult } from '../../../shared/contracts'
import { Composer } from './Composer'
import type { SendFn } from './drafts'
import { MessageList } from './MessageList'
import { reduceEvents } from './model'
import { RunScriptContext } from './runScript'
import { UsageBand } from './UsageBandView'
import { useAttachments } from './useAttachments'
import './highlight.css'
import './chat.css'

export interface ChatPaneProps {
  events: ChatEvent[]
  /** Slice 32: the key of this chat's composer draft (its session id); required so a missed call site does not compile. */
  draftKey: string
  onSend: SendFn
  onAnswer: (requestId: string, answer: PermissionAnswer) => void
  onStop: () => void
  /** Archive replay (slice 11): no composer, no answering. */
  readOnly?: boolean
  /** Decision 76 (empty session): composer placeholder and focus-on-mount. */
  composerPlaceholder?: string
  autoFocusComposer?: boolean
  /** Slice 27: the plan limits of this session's account; shown above the composer. */
  usage?: AccountUsage | null
  /** Slice 24b: runs a shell block in this session's terminal. Only SessionView passes it, so replay and fixtures show no Run. */
  onRunScript?: (text: string) => Promise<TerminalRunResult>
  /** Slice 21b: false in the unfocused pane of a split; the composer then registers no Cmd+Shift+A (default true). */
  shortcutsActive?: boolean
}

/**
 * The conversation for one session, rendered from its ChatEvent log. It knows nothing about where the events
 * come from, so it also renders fixtures and archive replays.
 */
export function ChatPane({
  events,
  draftKey,
  onSend,
  onAnswer,
  onStop,
  readOnly = false,
  composerPlaceholder,
  autoFocusComposer,
  usage,
  onRunScript,
  shortcutsActive
}: ChatPaneProps): React.JSX.Element {
  const view = useMemo(() => reduceEvents(events), [events])
  const attachments = useAttachments(draftKey)
  const [dragging, setDragging] = useState(false)

  return (
    <RunScriptContext.Provider value={onRunScript ?? null}>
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
              {usage && <UsageBand usage={usage} />}
              <Composer
                draftKey={draftKey}
                status={view.status}
                waitingKind={view.waitingKind}
                attachments={attachments}
                onSend={onSend}
                onStop={onStop}
                placeholder={composerPlaceholder}
                autoFocus={autoFocusComposer}
                shortcutsActive={shortcutsActive}
              />
            </div>
          </div>
        )}
        {dragging && <div className="drop-hint">Drop files to attach</div>}
      </div>
    </RunScriptContext.Provider>
  )
}

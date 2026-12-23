import { useMemo, useState } from 'react'
import type { PathRef } from '../../../shared/chatPaths'
import type { ChatEvent, PermissionAnswer, TerminalRunResult } from '../../../shared/contracts'
import { AgentNameContext } from './agentName'
import { Composer } from './Composer'
import type { SendFn } from './drafts'
import { MessageList } from './MessageList'
import { reduceEvents } from './model'
import { OfflineContext } from './offline'
import { OpenPathContext } from './openPath'
import { RunScriptContext } from './runScript'
import { ToolJumpContext, type ToolJump } from './toolJump'
import { historyEntries } from './promptHistory'
import { useAttachments } from './useAttachments'
import { useSuggestionsOn } from './useSuggestionsOn'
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
  /** Slice 209 (B6): a change focuses the composer with the caret at the end (the New schedule button of the right panel). */
  composerFocusSignal?: number
  /** Slice 24b: runs a shell block in this session's terminal. Only SessionView passes it, so replay and fixtures show no Run. */
  onRunScript?: (text: string) => Promise<TerminalRunResult>
  /** Slice 21b: false in the unfocused pane of a split; the composer then registers no Cmd+Shift+A (default true). */
  shortcutsActive?: boolean
  /** Slice 17b: opens a path from a tool card or the text in the Files tab. Only SessionView passes it (a live session), so replay and fixtures show nothing clickable. */
  onOpenPath?: (ref: PathRef) => void
  /** Slice 17c (T10): the tool card the Tasks section wants shown. Only SessionView passes it; replay and fixtures leave it out, so nothing changes there. */
  toolJump?: ToolJump | null
  /** Slice 45b (B17, P12): false in a plain chat; passed on to the composer (default true). */
  slashMenu?: boolean
  /** Slice 73b: a Codex session; passed on to the composer (skills grouped, a pick inserts `$name`; default false). */
  codex?: boolean
  /** Slice 128b (rule 8): the session is open inline and not connected to its Mac; send, stop and answering are off with this tooltip (the draft stays). */
  offlineReason?: string | null
  /** Slice 221 (P1): the session's agent, named on its permission cards (default 'Claude'). */
  agentName?: string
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
  composerFocusSignal,
  onRunScript,
  shortcutsActive,
  onOpenPath,
  toolJump,
  slashMenu = true,
  codex = false,
  offlineReason = null,
  agentName = 'Claude'
}: ChatPaneProps): React.JSX.Element {
  const view = useMemo(() => reduceEvents(events), [events])
  const history = useMemo(() => historyEntries(view.items), [view.items]) // slice 159
  const suggestionsOn = useSuggestionsOn() // slice 150 (P7): unticking the Settings switch hides it at once
  const attachments = useAttachments(draftKey)
  const [dragging, setDragging] = useState(false)

  return (
    <AgentNameContext.Provider value={agentName}>
    <OfflineContext.Provider value={offlineReason}>
    <RunScriptContext.Provider value={onRunScript ?? null}>
      <OpenPathContext.Provider value={onOpenPath ?? null}>
        <ToolJumpContext.Provider value={toolJump ?? null}>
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
            <MessageList view={view} readOnly={readOnly} sessionId={draftKey} onAnswer={onAnswer} />
            {!readOnly && (
              <div className="chat-footer">
                <div className="chat-column">
                  <Composer
                    draftKey={draftKey}
                    status={view.status}
                    waitingKind={view.waitingKind}
                    attachments={attachments}
                    onSend={onSend}
                    onStop={onStop}
                    placeholder={composerPlaceholder}
                    autoFocus={autoFocusComposer}
                    focusSignal={composerFocusSignal}
                    shortcutsActive={shortcutsActive}
                    slashMenu={slashMenu}
                    codex={codex}
                    suggestion={suggestionsOn ? view.suggestion : null}
                    history={history}
                  />
                </div>
              </div>
            )}
            {dragging && <div className="drop-hint">Drop files to attach</div>}
          </div>
        </ToolJumpContext.Provider>
      </OpenPathContext.Provider>
    </RunScriptContext.Provider>
    </OfflineContext.Provider>
    </AgentNameContext.Provider>
  )
}

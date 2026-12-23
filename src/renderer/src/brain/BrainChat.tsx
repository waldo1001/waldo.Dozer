import { useEffect, useState } from 'react'
import type { PermissionAnswer, SessionId } from '../../../shared/contracts'
import { ChatPane } from '../chat/ChatPane'
import { useSessionEvents } from '../chat/useSessionEvents'
import { api } from '../lib/api'

/** The message of a rejected remote call without the `Error invoking remote method '…': (Error: )` prefix (as SessionView `report`). */
export function chatErrorText(e: unknown): string {
  return e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)
}

/**
 * Slice 105b B5: the live chat of one agent in the side panel: messages, permission and question cards, composer and Stop.
 * No pickers, slash menu, Run or file links (P15). Opening marks the session read.
 */
export function BrainChat({ sessionId, title, codex, unread }: { sessionId: SessionId; title: string; codex: boolean; unread: boolean }): React.JSX.Element {
  const events = useSessionEvents(sessionId)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => setError(null), [sessionId])
  // Opening marks read; so does an unread result that arrives while the panel is open (as SessionView).
  useEffect(() => {
    void api.sessions.markRead(sessionId)
  }, [sessionId])
  useEffect(() => {
    if (unread) void api.sessions.markRead(sessionId)
  }, [sessionId, unread])
  return (
    <>
      {error !== null ? (
        <div className="brain-error" role="alert" onClick={() => setError(null)}>
          {error}
        </div>
      ) : null}
      <ChatPane
        key={sessionId}
        draftKey={sessionId}
        events={events}
        composerPlaceholder={`Message ${title}`}
        autoFocusComposer
        slashMenu={false}
        codex={codex}
        agentName={codex ? 'Codex' : 'Claude'}
        onSend={(text, attachments) => api.sessions.send(sessionId, text, attachments)}
        onAnswer={(requestId, answer: PermissionAnswer) => void api.sessions.answer(sessionId, requestId, answer).catch((e: unknown) => setError(chatErrorText(e)))}
        onStop={() => void api.sessions.stop(sessionId).catch((e: unknown) => setError(chatErrorText(e)))}
      />
    </>
  )
}

import { useState } from 'react'
import type { ChatEvent } from '../../../shared/contracts'
import { ChatPane } from './ChatPane'
import { FIXTURE_DRAFT_KEY } from './drafts'
import { CHAT_FIXTURE } from './fixtures'

/** True when the app was opened with `?fixture=chat` (the main process adds it when CLAUNES_FIXTURE=chat is set). */
export function chatFixtureRequested(): boolean {
  return new URLSearchParams(window.location.search).get('fixture') === 'chat'
}

let counter = 0
const now = (): string => new Date().toISOString()

/** The chat pane on a canned log, with just enough behaviour to click through it. Slice 05 removes this route. */
export function ChatFixtureRoute(): React.JSX.Element {
  const [events, setEvents] = useState<ChatEvent[]>(CHAT_FIXTURE)
  const append = (...more: ChatEvent[]): void => setEvents((current) => [...current, ...more])
  return (
    <div style={{ height: '100vh' }}>
      <ChatPane
        draftKey={FIXTURE_DRAFT_KEY}
        events={events}
        onSend={(text, attachments) =>
          append(
            {
              type: 'user_message',
              id: `fx-${++counter}`,
              text,
              attachments: attachments.filter((a): a is string => typeof a === 'string'),
              files: attachments.flatMap((a) => (typeof a === 'string' ? [] : [{ name: a.name, kind: a.kind, size: 0, delivery: 'inline' as const }])),
              at: now()
            },
            { type: 'status', status: 'working', waitingKind: null, at: now() }
          )
        }
        onAnswer={(requestId, answer) => append({ type: 'permission_resolved', requestId, answer }, { type: 'status', status: 'working', waitingKind: null, at: now() })}
        onStop={() => append({ type: 'status', status: 'idle', waitingKind: null, at: now() })}
      />
    </div>
  )
}

import type { ChatEvent } from '../../../shared/contracts'
import { translateCopilotEvent, type CopilotEvent } from './translate'

/**
 * Slice 74b, B8 (P13): the earlier conversation of a reopened Copilot session, rebuilt from the events `getEvents()` answers after
 * `resumeSession`. Pure. Copilot's own record is the source; Claunes keeps no copy of the conversation.
 */
export const OLDER_NOTICE = 'Older messages of this Copilot session are not shown.'
export const HISTORY_EVENTS = 300

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Only what the user typed: not a skill that the runtime injected, not the message autopilot sends itself to go on. */
function typedByUser(data: Record<string, unknown>): boolean {
  if (data['isAutopilotContinuation'] === true) return false
  const source = data['source']
  return source === undefined || source === 'user'
}

/**
 * `events` oldest first. A `user.message` becomes `user_message` (its text from `content`); every other event goes through the same
 * `translateCopilotEvent` as live, with `at` from its own timestamp. Streaming pieces and live output are not replayed: the completed
 * message and the tool result are the record. More than 300 events: the newest 300, after the older notice.
 */
export function historyEvents(events: CopilotEvent[], ctx: { model: string | null; now?: () => Date }): ChatEvent[] {
  const fallback = ctx.now?.() ?? new Date(0)
  const out: ChatEvent[] = []
  const cut = events.length > HISTORY_EVENTS
  if (cut) out.push({ type: 'notice', level: 'info', text: OLDER_NOTICE, at: fallback.toISOString() })
  const shown = cut ? events.slice(-HISTORY_EVENTS) : events
  const offset = events.length - shown.length
  shown.forEach((event, index) => {
    const stamp = event.timestamp ? new Date(event.timestamp) : fallback
    const at = Number.isNaN(stamp.getTime()) ? fallback : stamp
    const data = isObject(event.data) ? event.data : {}
    switch (event.type) {
      case 'user.message': {
        const text = typeof data['content'] === 'string' ? data['content'] : ''
        if (text === '' || !typedByUser(data)) return
        const id = typeof data['messageId'] === 'string' && data['messageId'] !== '' ? data['messageId'] : `history-${offset + index}`
        out.push({ type: 'user_message', id, text, attachments: [], at: at.toISOString() })
        return
      }
      case 'assistant.message_delta':
      case 'assistant.reasoning_delta':
      case 'tool.shell_output':
      case 'tool.execution_partial_result':
        return
      default:
        out.push(...translateCopilotEvent(event, { model: ctx.model, now: () => at }))
    }
  })
  return out
}

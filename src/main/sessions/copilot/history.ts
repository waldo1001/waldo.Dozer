import type { ChatEvent } from '../../../shared/contracts'
import { stripHandoverBlock } from '../../handover/copilot'
import { OPERATOR_TOOL_NAMES } from '../../operators/providers/toolNames'
import type { CopilotPictureSink } from './pictures'
import { translateCopilotEvent, type CopilotEvent } from './translate'

/**
 * Slice 74b, B8 (P13): the earlier conversation of a reopened Copilot session, rebuilt from the events `getEvents()` answers after
 * `resumeSession`. Pure. Copilot's own record is the source; Dozer keeps no copy of the conversation.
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
 * message and the tool result are the record. More than 300 events (`ctx.maxEvents`, slice 80b): the newest 300, after the older notice.
 */
export function historyEvents(events: CopilotEvent[], ctx: { model: string | null; now?: () => Date; maxEvents?: number; /** Slice 85a (B4.4): reads every event first; its pictures and notices keep their place in the order. */ pictures?: CopilotPictureSink }): ChatEvent[] {
  const fallback = ctx.now?.() ?? new Date(0)
  const out: ChatEvent[] = []
  // Slice 80b (B3.5): the archive replay passes `Infinity` (its own limits apply after); every other caller keeps the 300 of 74b.
  const max = ctx.maxEvents ?? HISTORY_EVENTS
  const cut = events.length > max
  if (cut) out.push({ type: 'notice', level: 'info', text: OLDER_NOTICE, at: fallback.toISOString() })
  const shown = cut ? events.slice(-max) : events
  const offset = events.length - shown.length
  shown.forEach((event, index) => {
    const stamp = event.timestamp ? new Date(event.timestamp) : fallback
    const at = Number.isNaN(stamp.getTime()) ? fallback : stamp
    const data = isObject(event.data) ? event.data : {}
    if (ctx.pictures) out.push(...ctx.pictures.observe(event, at.toISOString())) // before the translation, as the live runner does
    switch (event.type) {
      case 'user.message': {
        const text = typeof data['content'] === 'string' ? stripHandoverBlock(data['content']) : '' // slice 84a (B5): a carried block is never the user's text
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
        out.push(...translateCopilotEvent(event, { model: ctx.model, now: () => at, extraNames: OPERATOR_TOOL_NAMES }))
    }
  })
  return out
}

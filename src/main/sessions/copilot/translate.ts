import type { ChatEvent } from '../../../shared/contracts'
import { SCHEDULE_TOOL_NAMES } from '../../schedules/providerTools'
import { LINK_TOOL_NAMES } from '../codex/linkTools'

/**
 * Slice 74a, B7: what Copilot's session events become in the chat. Pure. The event shapes are read from `@github/copilot-sdk`
 * `generated/session-events.d.ts` (1.0.34); only the fields used here are named. Slice 85a: `session.binary_asset` gives nothing here (the picture sink of `pictures.ts` reads it first). Events the runner reads itself (`session.title_changed`,
 * `session.error`, `session.idle`) and every other type give nothing.
 */
export interface CopilotEvent {
  type: string
  data?: unknown
  timestamp?: string
}

/** B7: a tool result is cut to this many characters. */
export const RESULT_CUT = 20_000
export const COMPACTION_NOTICE = 'Copilot compacted the conversation.'
/** Slice 83a (B2.7): the name of a link tool call in the chat, and how long its result stays. */
export const LINK_TOOL_USE = 'DozerLink'
export const LINK_RESULT_CUT = 2_000

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const str = (value: unknown): string => (typeof value === 'string' ? value : '')
const cut = (text: string): string => (text.length > RESULT_CUT ? text.slice(0, RESULT_CUT) : text)

type AssistantBlocks = Extract<ChatEvent, { type: 'assistant_message' }>['blocks']

/** B7 for one event. `model` is the summary's model (empty when none is chosen). */
/** `extraNames`: the tools of an operator of this session (slice 214a, B4.3); a call shows its name, never its arguments (a note, an instruction text, a prompt). */
export function translateCopilotEvent(event: CopilotEvent, ctx: { model: string | null; now: () => Date; extraNames?: readonly string[] }): ChatEvent[] {
  const data = isObject(event.data) ? event.data : undefined
  if (!data) return []
  const at = (): string => ctx.now().toISOString()
  const message = (messageId: string, blocks: AssistantBlocks): ChatEvent => ({ type: 'assistant_message', messageId, blocks, model: ctx.model ?? '', at: at() })
  switch (event.type) {
    case 'assistant.message_delta':
      return [{ type: 'text_delta', messageId: str(data['messageId']), blockIndex: 0, text: str(data['deltaContent']) }]
    case 'assistant.message':
      return str(data['content']) === '' ? [] : [message(str(data['messageId']), [{ type: 'text', text: str(data['content']) }])]
    case 'assistant.reasoning_delta':
      return [{ type: 'thinking_delta', messageId: str(data['reasoningId']), blockIndex: 0, text: str(data['deltaContent']) }]
    case 'assistant.reasoning':
      return str(data['content']) === '' ? [] : [message(str(data['reasoningId']), [{ type: 'thinking', text: str(data['content']) }])]
    case 'tool.execution_start': {
      const id = str(data['toolCallId'])
      const args = isObject(data['arguments']) ? data['arguments'] : {}
      const shell = isObject(data['shellToolInfo']) ? data['shellToolInfo'] : undefined
      const toolName = str(data['toolName'])
      let name: string
      let input: Record<string, unknown>
      if (shell) {
        name = 'Bash'
        input = { command: str(shell['displayCommand']) || str(args['command']) }
      } else if (typeof data['mcpServerName'] === 'string') {
        name = 'CopilotMcpCall'
        input = { server: str(data['mcpServerName']), tool: str(data['mcpToolName']) }
      } else if ((SCHEDULE_TOOL_NAMES as readonly string[]).includes(toolName)) {
        // Slice 213a (B3.4): a call of a schedule tool shows its name or id, never the prompt (the schedule card shows that).
        name = LINK_TOOL_USE
        input =
          toolName === 'schedule_prompt'
            ? { tool: toolName, name: str(args['name']).slice(0, 300) }
            : toolName === 'update_schedule'
              ? { tool: toolName, id: str(args['id']).slice(0, 300) }
              : { tool: toolName, news: args['news'] === true }
      } else if ((LINK_TOOL_NAMES as readonly string[]).includes(toolName)) {
        // Slice 83a (B2.7, P8): a call of Dozer' own link tools; a start shows its title, never the prompt (the start card shows that).
        name = LINK_TOOL_USE
        // Slice 121b (B11.4): a send shows its link, never the message (the send card shows that); a list has no argument.
        // Slice 175b (B8): a start with a space also shows the space (a path, never the prompt); the space and profile lists have no argument either.
        // Slice 258f: a start and the space and profile lists also name the other computer.
        const computer = str(args['computer']) !== '' ? { computer: str(args['computer']).slice(0, 300) } : {}
        input =
          toolName === 'start_session'
            ? { tool: toolName, title: str(args['title']).slice(0, 300), ...(str(args['space']) !== '' ? { space: str(args['space']).slice(0, 300) } : {}), ...computer }
            : toolName === 'list_spaces' || toolName === 'list_profiles'
              ? { tool: toolName, ...computer }
              : toolName === 'list_sessions'
                ? { tool: toolName }
                : { tool: toolName, link: str(args['link']).slice(0, 300) }
      } else if (ctx.extraNames?.includes(toolName)) {
        // Slice 214a (B4.3): a call of an operator's tool; a start shows its title and space, never the prompt (the start card shows that).
        name = LINK_TOOL_USE
        input = toolName === 'start_in_space' ? { tool: toolName, title: str(args['title']).slice(0, 300), space: str(args['space']).slice(0, 300) } : { tool: toolName }
      } else {
        name = toolName
        input = args
      }
      return [message(`tool:${id}`, [{ type: 'tool_use', id, name, input }])]
    }
    case 'tool.shell_output':
      return str(data['text']) === '' ? [] : [{ type: 'tool_output_delta', toolUseId: str(data['toolCallId']), text: str(data['text']), at: at() }]
    case 'tool.execution_partial_result':
      return str(data['partialOutput']) === '' ? [] : [{ type: 'tool_output_delta', toolUseId: str(data['toolCallId']), text: str(data['partialOutput']), at: at() }]
    case 'tool.execution_complete': {
      const success = data['success'] === true
      const result = isObject(data['result']) ? str(data['result']['content']) : ''
      const error = isObject(data['error']) ? str(data['error']['message']) : ''
      return [{ type: 'tool_result', toolUseId: str(data['toolCallId']), content: cut(success ? result : result || error), isError: !success, at: at() }]
    }
    case 'session.compaction_complete':
      return [{ type: 'notice', level: 'info', text: COMPACTION_NOTICE, at: at() }]
    default:
      return []
  }
}

import type { ChatEvent } from '../../../shared/contracts'
import type { PictureRecorder } from './pictures'

/**
 * Slice 68a, B11 (decisions 675-695): what Codex sends, as chat events. Pure. The wire types below are the narrow subset this slice reads,
 * written by hand from the generated types of 0.169.0 (`codex app-server generate-ts --experimental`, P21); no generated file is committed.
 */

export type UserInput = { type: 'text'; text: string; text_elements: unknown[] } | { type: 'localImage'; path: string } | { type: 'skill'; name: string; path: string } // slice 73a (B5.3): a skill picked with `$name`

export type SandboxPolicy =
  | { type: 'readOnly'; networkAccess: boolean }
  | { type: 'workspaceWrite'; writableRoots: string[]; networkAccess: boolean; excludeTmpdirEnvVar: boolean; excludeSlashTmp: boolean }

export interface CollaborationMode {
  mode: 'plan' | 'default'
  settings: { model: string; reasoning_effort: string | null; developer_instructions: string | null }
}

export type FileChangeKind = { type: 'add' } | { type: 'delete' } | { type: 'update'; move_path?: string | null }
export interface FileUpdateChange {
  path: string
  kind: FileChangeKind
  diff: string
}

/** The items of a turn, as far as this slice reads them. Every field but `type` and `id` may be absent. */
export interface CodexItem {
  type: string
  id: string
  text?: string
  summary?: string[]
  content?: unknown[]
  command?: string
  status?: string
  exitCode?: number | null
  aggregatedOutput?: string | null
  changes?: FileUpdateChange[]
  query?: string
  server?: string
  tool?: string
  error?: { message?: string } | null
  /** Slice 75a: an `imageGeneration` item. `result` is base64 of the whole picture: it is never read, and never leaves `translateItem`. */
  result?: string
  savedPath?: string | null
  revisedPrompt?: string | null
  /** Slice 78a (B2.5): a `dynamicToolCall` item (generated types 0.169.0, [not verified live]); `tool` is shared with `mcpToolCall`. */
  arguments?: unknown
  contentItems?: unknown[] | null
  success?: boolean | null
}

export interface Turn {
  id: string
  status: 'completed' | 'interrupted' | 'failed' | 'inProgress'
  items?: CodexItem[]
  error?: { message?: string; codexErrorInfo?: unknown } | null
  durationMs?: number | null
}

export interface ToolRequestUserInputQuestion {
  id: string
  header: string
  question: string
  isOther: boolean
  isSecret: boolean
  options: Array<{ label: string; description: string }> | null
}
export interface ToolRequestUserInputParams {
  threadId?: string
  turnId?: string
  itemId?: string
  questions: ToolRequestUserInputQuestion[]
  isBlocking?: boolean
  autoResolutionMs?: number | null
}

export interface ModelListResponse {
  data: Array<{
    id: string
    model: string
    displayName: string
    description: string
    hidden: boolean
    isDefault: boolean
    defaultReasoningEffort: string
    inputModalities?: string[]
    supportedReasoningEfforts: Array<{ reasoningEffort: string; description: string }>
  }>
  nextCursor: string | null
}

/** Slice 78a (B2.5): what the card of a link tool call keeps of its input and of its result. */
export const DYNAMIC_INPUT_CUT = 300
export const DYNAMIC_RESULT_CUT = 2_000

/** B11: a command's output and a diff are cut to this many characters. */
export const OUTPUT_CUT = 20_000

/** Slice 75a (decision 797): the notice of a picture that was not made; `<reason>` is the error, else the status. */
export const pictureFailedNotice = (reason: string): string => `Codex could not make the picture: ${reason.replace(/\s+/g, ' ').trim().slice(0, 300).replace(/\.+$/, '')}.`
export const COMPACTION_NOTICE = 'Codex compacted the conversation.'

export function cut(text: string, limit = OUTPUT_CUT): string {
  return text.length > limit ? text.slice(0, limit) : text
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const str = (value: unknown): string => (typeof value === 'string' ? value : '')

/** The kind of a file change as a word the card and the log show: `add`, `delete` or `update`. */
export function kindName(kind: FileChangeKind | undefined): string {
  return kind?.type ?? 'update'
}

interface ItemContext {
  model: string | null
  at: string
  /** Slice 75a (B1.3): remembers where each picture is and reads its size from the file. Absent: the event comes with no size. */
  pictures?: PictureRecorder
}

function assistant(item: CodexItem, ctx: ItemContext, blocks: Extract<ChatEvent, { type: 'assistant_message' }>['blocks']): ChatEvent {
  return { type: 'assistant_message', messageId: item.id, blocks, model: ctx.model ?? '', at: ctx.at }
}

/** B11 for one item: `started` and `completed` give different events. Unknown and unshown item types give nothing. */
export function translateItem(item: CodexItem, phase: 'started' | 'completed', ctx: ItemContext = { model: null, at: new Date().toISOString() }): ChatEvent[] {
  switch (item.type) {
    case 'agentMessage':
    case 'plan':
      return phase === 'completed' && str(item.text) !== '' ? [assistant(item, ctx, [{ type: 'text', text: str(item.text) }])] : []
    case 'reasoning': {
      const text = (item.summary ?? []).join('\n')
      return phase === 'completed' && text !== '' ? [assistant(item, ctx, [{ type: 'thinking', text }])] : []
    }
    case 'commandExecution':
      if (phase === 'started') return [assistant(item, ctx, [{ type: 'tool_use', id: item.id, name: 'Bash', input: { command: str(item.command) } }])]
      return [
        {
          type: 'tool_result',
          toolUseId: item.id,
          content: cut(item.aggregatedOutput ?? ''),
          isError: item.status !== 'completed' || (item.exitCode ?? 0) !== 0,
          at: ctx.at
        }
      ]
    case 'fileChange': {
      const changes = item.changes ?? []
      if (phase === 'started') {
        return [assistant(item, ctx, [{ type: 'tool_use', id: item.id, name: 'CodexFileChange', input: { changes: changes.map((c) => ({ path: c.path, kind: kindName(c.kind) })) } }])]
      }
      const lines = changes.map((c) => `${kindName(c.kind)} ${c.path}`)
      lines.push(`(${str(item.status)})`)
      return [{ type: 'tool_result', toolUseId: item.id, content: lines.join('\n'), isError: item.status === 'failed', at: ctx.at }]
    }
    case 'webSearch': {
      // Codex starts the item before it knows the query: a card without the query says nothing, so the card appears with the first query it
      // has (started or completed). The runner drops a second tool_use of the same id.
      const query = str(item.query)
      const use = query === '' ? [] : [assistant(item, ctx, [{ type: 'tool_use', id: item.id, name: 'WebSearch', input: { query } }])]
      return phase === 'started' ? use : [...use, { type: 'tool_result', toolUseId: item.id, content: query, isError: false, at: ctx.at }]
    }
    case 'mcpToolCall':
      if (phase === 'started') return [assistant(item, ctx, [{ type: 'tool_use', id: item.id, name: 'CodexMcpCall', input: { server: str(item.server), tool: str(item.tool) } }])]
      return [
        {
          type: 'tool_result',
          toolUseId: item.id,
          content: item.status === 'failed' && item.error?.message ? item.error.message : `${str(item.server)} ${str(item.tool)} (${str(item.status)})`,
          isError: item.status === 'failed',
          at: ctx.at
        }
      ]
    case 'dynamicToolCall': {
      // Slice 78a (B2.5): Dozer' own link tools. The card shows the tool and the link or the title (cut to 300 characters), never the prompt.
      if (phase === 'started') {
        const args = isObject(item.arguments) ? item.arguments : {}
        const input: Record<string, unknown> = { tool: str(item.tool) }
        if (typeof args['link'] === 'string') input['link'] = args['link'].slice(0, DYNAMIC_INPUT_CUT)
        if (typeof args['title'] === 'string') input['title'] = args['title'].slice(0, DYNAMIC_INPUT_CUT)
        // Slice 258h (B11.1): a start and the space and profile lists also name the other computer, as the Copilot line does.
        const added = item.tool === 'start_session' ? ['space', 'computer'] : item.tool === 'list_spaces' || item.tool === 'list_profiles' ? ['computer'] : []
        for (const key of added) if (str(args[key]) !== '') input[key] = str(args[key]).slice(0, DYNAMIC_INPUT_CUT)
        return [assistant(item, ctx, [{ type: 'tool_use', id: item.id, name: 'DozerLink', input }])]
      }
      const text = (item.contentItems ?? []).flatMap((part) => (isObject(part) && typeof part['text'] === 'string' ? [part['text']] : [])).join('\n')
      return [{ type: 'tool_result', toolUseId: item.id, content: cut(text, DYNAMIC_RESULT_CUT), isError: item.success === false || item.status === 'failed', at: ctx.at }]
    }
    case 'imageGeneration': {
      if (phase !== 'completed') return []
      const savedPath = str(item.savedPath)
      if (item.status !== 'completed' || savedPath === '') {
        const reason = item.error?.message || (item.status !== 'completed' && item.status ? item.status : 'no file was saved')
        return [{ type: 'notice', level: 'warning', text: pictureFailedNotice(reason), at: ctx.at }]
      }
      // B1.2: the size comes from the file, never from `result` (base64 of the whole picture, dropped here).
      const size = ctx.pictures?.record(item.id, savedPath) ?? { bytes: 0, width: null, height: null }
      return [{ type: 'codex_picture', itemId: item.id, bytes: size.bytes, width: size.width, height: size.height, prompt: typeof item.revisedPrompt === 'string' ? item.revisedPrompt : null, at: ctx.at }]
    }
    case 'contextCompaction':
      return phase === 'completed' ? [{ type: 'notice', level: 'info', text: COMPACTION_NOTICE, at: ctx.at }] : []
    default:
      return [] // userMessage and every other item type
  }
}

/** B11 for a notification. `thread/name/updated` and the turn and error notifications are the runner's; here they give nothing. */
export function translateNotification(method: string, params: unknown, ctx: { model: string | null; now: () => Date; pictures?: PictureRecorder }): ChatEvent[] {
  if (!isObject(params)) return []
  switch (method) {
    case 'item/agentMessage/delta':
    case 'item/plan/delta':
      return [{ type: 'text_delta', messageId: str(params['itemId']), blockIndex: 0, text: str(params['delta']) }]
    case 'item/reasoning/summaryTextDelta':
      return [{ type: 'thinking_delta', messageId: str(params['itemId']), blockIndex: 0, text: str(params['delta']) }]
    case 'item/commandExecution/outputDelta':
      // Decision 702: what a running command prints, as it prints it. The runner shows it only for a command whose card is on screen.
      return str(params['delta']) === '' ? [] : [{ type: 'tool_output_delta', toolUseId: str(params['itemId']), text: str(params['delta']), at: ctx.now().toISOString() }]
    case 'item/started':
    case 'item/completed':
      return isObject(params['item'])
        ? translateItem(params['item'] as unknown as CodexItem, method === 'item/started' ? 'started' : 'completed', { model: ctx.model, at: ctx.now().toISOString(), ...(ctx.pictures ? { pictures: ctx.pictures } : {}) })
        : []
    default:
      return []
  }
}

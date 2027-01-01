import type { CodexMode } from '../../../shared/contracts'
import { SCHEDULE_TOOL_NAMES, scheduleInstruction, scheduleToolSpecs } from '../../schedules/providerTools'
import type { ScheduleFlags } from '../../schedules/tools'

/**
 * Slice 78a, B2 (decisions 640, 821; P4): Dozer' session link tools for a Codex session, as dynamic tools of `thread/start` (generated types of
 * 0.169.0: `DynamicToolSpec { type: 'function', name, description, inputSchema }`; a call comes as the server request `item/tool/call`
 * `{ threadId, turnId, callId, namespace, tool, arguments }` and is answered `{ contentItems: [{ type: 'inputText', text }], success }`).
 * [Not verified live: probe D-10 saw `thread/start` accept `dynamicTools`, a call back was never seen.] Pure: the service behind it is injected.
 */
// Slice 175b (B8): `list_spaces` and `list_profiles` join `start_session` (a start with a `space` is a linked session, slice 175a).
export const LINK_TOOL_NAMES = ['read_session', 'wait_for_session', 'start_session', 'list_spaces', 'list_profiles', 'mark_session_done', 'send_to_session', 'list_sessions'] as const
export type LinkToolName = (typeof LINK_TOOL_NAMES)[number]

export interface DynamicToolSpec {
  type: 'function'
  name: string
  description: string
  inputSchema: unknown
}

export type LinkToolResult = { text: string; isError: boolean }

export interface LinkToolDeps {
  read(link: string, opts: { before?: number; after?: number; entry?: number }): Promise<LinkToolResult>
  wait(link: string): Promise<LinkToolResult>
  /** Slice 175b (B8): with `space` (and maybe `profile`) a linked session; without, a nested one. Slice 258f: `computer` for one elsewhere. */
  start(title: string, prompt: string, space?: string, profile?: string, computer?: string): Promise<LinkToolResult>
  /** Slice 175b (B8): `list_spaces`. */
  listSpaces?(computer?: string): Promise<LinkToolResult>
  /** Slice 175b (B8): `list_profiles`. */
  listProfiles?(computer?: string): Promise<LinkToolResult>
  /** Slice 232b (B6.1): `mark_session_done`. */
  markDone?(link: string): Promise<LinkToolResult>
  /** Slice 121b (B11.2): `send_to_session`. */
  send(link: string, message: string): Promise<LinkToolResult>
  /** Slice 121b (B11.2): `list_sessions`. */
  list(): Promise<LinkToolResult>
  /** Slice 213a (B3.2): `schedule_prompt`, `update_schedule` and `report_run`. */
  schedule?(tool: string, args: Record<string, unknown>): Promise<LinkToolResult>
}

/** What a Codex runner gets to answer the link tools of its session (`CodexRunnerDeps.links`). `signal` ends with Stop and with the process. */
export interface CodexLinks {
  /** Whether this session may start sessions and list spaces and profiles (slice 175b, B8: every session in a folder, a nested one and a run included; nested ones without a space are refused by the service). */
  nest: boolean
  /** Slice 121b (B2, B11.2): whether this session may send messages and list sessions (a folder session, not a chat; slice 175b, B8: a scheduled run too). */
  message: boolean
  /** Slice 213a (B3.2): which of the schedule tools this session gets; absent where the schedule handlers are not wired. */
  schedule?: ScheduleFlags
  /** Slice 213a (B3.1): whose tools these are (the mode sentence of `schedule_prompt` names the provider's modes); absent counts as Codex. */
  provider?: 'codex' | 'copilot'
  /** Slice 214a (B4.3): the tools of an operator (memory and reach) beside the link tools: their specs, their names and what answers their calls. */
  extra?: ExtraTools
  call(tool: string, args: unknown, signal?: AbortSignal): Promise<LinkToolResult>
}

/** Slice 214a (B4.3): tools of another source that ride the same path as the link tools. */
export interface ExtraTools {
  specs: DynamicToolSpec[]
  names: readonly string[]
  call(tool: string, args: unknown, signal?: AbortSignal): Promise<LinkToolResult>
}

export interface DynamicToolAnswer {
  contentItems: Array<{ type: 'inputText'; text: string }>
  success: boolean
}

// The descriptions of `sessionLinks/server.ts`, without its claude.ai and Chrome notes.
const READ_DESCRIPTION =
  "Read another Dozer session by its dozer://session/ link: status, the user's messages, replies, tool calls and results in short. Use after= for what is new, before= for older, entry= for one entry in full."
const WAIT_DESCRIPTION =
  'Wait until another Dozer session, given by its dozer://session/ link, finishes, needs the user or fails, for up to 10 minutes. Call again to keep waiting.'
// Slice 175b (B8): the wording of `sessionLinks/server.ts` (B5.2, B5.3, B5.4), without the Claude Code notes (a Codex or Copilot session has neither SendMessage nor AskUserQuestion).
const START_DESCRIPTION =
  'Start a Dozer session for a task. Without space: a nested session on this profile, in this folder, shown under this one; you get a message when its task ends. With space (a path from list_spaces) and optionally profile (from list_profiles): a linked session, its own session in that space, in default mode; no message when it ends, wait for it only if you need its result. When more than one space could fit, ask the user first. The user may have to approve it first. Returns its link at once. With computer (a name from list_spaces) and space: a linked session on that computer.'
const SPACES_DESCRIPTION = "List the user's spaces (folders with sessions): name, path and the profile a session there would use. Take the space for start_session from here. With computer: those of that computer."
const PROFILES_DESCRIPTION = 'List the Claude profiles a linked session can use, with their account. With computer: those of that computer.'
// Slice 232b (B6.1): the description and the sentence of `sessionLinks/server.ts` (232a, B1.2, B1.3).
const DONE_DESCRIPTION =
  "Mark a Dozer session Done, given by its dozer://session/ link: only a nested or linked session this session started. Use it when that session's work is finished and you no longer need it. A working or waiting session is refused. Done only hides it; it stays in the archive."
const INSTRUCTION = "A link like dozer://session/<id> in the user's message names another Dozer session. A link that ends in @<computer> names a session on another computer; use the link exactly as given. Use read_session to see it and wait_for_session to wait for it. Read-only."
const NEST_INSTRUCTION =
  ' Use start_session when the user asks to do something in a nested session, or with a space from list_spaces to start a fresh linked session there; when more than one space could fit, ask the user first. Use mark_session_done on a nested or linked session you started once its work is finished.'
// Slice 121b (B11.1): the descriptions of B3 and the sentence of B3.4.
const SEND_DESCRIPTION =
  'Send a message into another Dozer session, given by its dozer://session/ link: a nested session you started, or one found with list_sessions. It arrives like a message typed there. The user may have to approve it first. You get a message when the turn it starts ends. A link ending in @<computer> is a session on another computer.'
const LIST_DESCRIPTION = 'List the open Dozer sessions on this computer and on every connected computer: title, link, status, account, provider and folder. Use it to find a session to send to. It gives no access to read them.'
const MESSAGE_INSTRUCTION = ' Use list_sessions to find open sessions and send_to_session to send one a message.'

const cursor = { type: 'integer', minimum: 0 }
const computer = { type: 'string' }

export function linkToolSpecs(opts: { nest: boolean; message?: boolean; schedule?: ScheduleFlags | undefined; provider?: 'codex' | 'copilot' | undefined; extra?: Pick<ExtraTools, 'specs'> | undefined }): DynamicToolSpec[] {
  const specs: DynamicToolSpec[] = [
    { type: 'function', name: 'read_session', description: READ_DESCRIPTION, inputSchema: { type: 'object', properties: { link: { type: 'string' }, before: cursor, after: cursor, entry: cursor }, required: ['link'], additionalProperties: false } },
    { type: 'function', name: 'wait_for_session', description: WAIT_DESCRIPTION, inputSchema: { type: 'object', properties: { link: { type: 'string' } }, required: ['link'], additionalProperties: false } }
  ]
  if (opts.nest) {
    specs.push({ type: 'function', name: 'start_session', description: START_DESCRIPTION, inputSchema: { type: 'object', properties: { title: { type: 'string' }, prompt: { type: 'string' }, space: { type: 'string' }, profile: { type: 'string' }, computer }, required: ['title', 'prompt'], additionalProperties: false } })
    specs.push({ type: 'function', name: 'list_spaces', description: SPACES_DESCRIPTION, inputSchema: { type: 'object', properties: { computer }, additionalProperties: false } })
    specs.push({ type: 'function', name: 'list_profiles', description: PROFILES_DESCRIPTION, inputSchema: { type: 'object', properties: { computer }, additionalProperties: false } })
    specs.push({ type: 'function', name: 'mark_session_done', description: DONE_DESCRIPTION, inputSchema: { type: 'object', properties: { link: { type: 'string' } }, required: ['link'], additionalProperties: false } })
  }
  if (opts.message) {
    specs.push({ type: 'function', name: 'send_to_session', description: SEND_DESCRIPTION, inputSchema: { type: 'object', properties: { link: { type: 'string' }, message: { type: 'string' } }, required: ['link', 'message'], additionalProperties: false } })
    specs.push({ type: 'function', name: 'list_sessions', description: LIST_DESCRIPTION, inputSchema: { type: 'object', properties: {}, additionalProperties: false } })
  }
  specs.push(...scheduleToolSpecs(opts.schedule, opts.provider ?? 'codex')) // slice 213a (B3.2)
  if (opts.extra) specs.push(...opts.extra.specs) // slice 214a (B4.3)
  return specs
}

/** The sentence added to the developer instructions of a thread that got the tools. */
export function linkInstruction(opts: { nest: boolean; message?: boolean; schedule?: ScheduleFlags | undefined }): string {
  return INSTRUCTION + (opts.nest ? NEST_INSTRUCTION : '') + (opts.message ? MESSAGE_INSTRUCTION : '') + scheduleInstruction(opts.schedule)
}

/** The words of a Codex mode in the start card (the labels of the mode menu; the main process cannot import the renderer's). */
export function codexModeWords(mode: CodexMode | null | undefined): string {
  switch (mode) {
    case 'readOnly':
      return 'Ask before every change'
    case 'plan':
      return 'Plan'
    default:
      return 'Edit in folder'
  }
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const answer = (text: string, success: boolean): DynamicToolAnswer => ({ contentItems: [{ type: 'inputText', text }], success })
const fromResult = (result: LinkToolResult): DynamicToolAnswer => answer(result.text, !result.isError)
const COMPUTER_NOT_TEXT = 'computer is text.'
const notText = (value: unknown): boolean => value !== undefined && typeof value !== 'string'
const optionalCursor = (value: unknown): number | undefined | null => (value === undefined || value === null ? undefined : typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null)

/** B2.2: one `item/tool/call`. Never throws: a bad argument or a failing service is an error answer the model can read. */
export async function answerToolCall(params: unknown, deps: LinkToolDeps): Promise<DynamicToolAnswer> {
  const p = isObject(params) ? params : {}
  const tool = typeof p['tool'] === 'string' ? p['tool'] : ''
  const args = isObject(p['arguments']) ? p['arguments'] : {}
  try {
    switch (tool) {
      case 'read_session': {
        if (typeof args['link'] !== 'string') return answer('read_session needs a link as text.', false)
        const before = optionalCursor(args['before'])
        const after = optionalCursor(args['after'])
        const entry = optionalCursor(args['entry'])
        if (before === null || after === null || entry === null) return answer('before, after and entry are whole numbers from 0.', false)
        return fromResult(await deps.read(args['link'], { ...(before !== undefined ? { before } : {}), ...(after !== undefined ? { after } : {}), ...(entry !== undefined ? { entry } : {}) }))
      }
      case 'wait_for_session':
        if (typeof args['link'] !== 'string') return answer('wait_for_session needs a link as text.', false)
        return fromResult(await deps.wait(args['link']))
      case 'start_session':
        if (typeof args['title'] !== 'string' || typeof args['prompt'] !== 'string') return answer('start_session needs a title and a prompt as text.', false)
        if ((args['space'] !== undefined && typeof args['space'] !== 'string') || (args['profile'] !== undefined && typeof args['profile'] !== 'string')) return answer('space and profile are text.', false)
        if (notText(args['computer'])) return answer(COMPUTER_NOT_TEXT, false)
        return fromResult(await deps.start(args['title'], args['prompt'], args['space'] as string | undefined, args['profile'] as string | undefined, args['computer'] as string | undefined))
      case 'list_spaces':
        if (!deps.listSpaces) return answer('Dozer has no tool list_spaces.', false)
        return notText(args['computer']) ? answer(COMPUTER_NOT_TEXT, false) : fromResult(await deps.listSpaces(args['computer'] as string | undefined))
      case 'list_profiles':
        if (!deps.listProfiles) return answer('Dozer has no tool list_profiles.', false)
        return notText(args['computer']) ? answer(COMPUTER_NOT_TEXT, false) : fromResult(await deps.listProfiles(args['computer'] as string | undefined))
      case 'mark_session_done':
        if (typeof args['link'] !== 'string') return answer('mark_session_done needs a link as text.', false)
        return deps.markDone ? fromResult(await deps.markDone(args['link'])) : answer('Dozer has no tool mark_session_done.', false)
      case 'send_to_session':
        if (typeof args['link'] !== 'string' || typeof args['message'] !== 'string') return answer('send_to_session needs a link and a message as text.', false)
        return fromResult(await deps.send(args['link'], args['message']))
      case 'list_sessions':
        return fromResult(await deps.list())
      case 'schedule_prompt':
      case 'update_schedule':
      case 'report_run':
        // Slice 213a (B3.2): `answerLinkCall` has checked the flag; a caller of `answerToolCall` without `schedule` knows none of the three.
        return deps.schedule ? fromResult(await deps.schedule(tool, args)) : answer(`Dozer has no tool ${tool}.`, false)
      default:
        return answer(`Dozer has no tool ${tool}.`, false)
    }
  } catch (error) {
    return answer(error instanceof Error ? error.message : String(error), false)
  }
}

/** B2.2: the answer of the runner to `item/tool/call`; a session without the tools (the route failed, or none wired) knows none. */
export async function answerLinkCall(params: unknown, links: CodexLinks | undefined, signal?: AbortSignal): Promise<DynamicToolAnswer> {
  // Slice 214a (B4.3): a tool of the operator goes to its own call; it never reaches the link tools, so a name that both have is the operator's.
  const extra = links?.extra
  const wanted = isObject(params) && typeof params['tool'] === 'string' ? params['tool'] : ''
  if (extra && extra.names.includes(wanted)) {
    try {
      return fromResult(await extra.call(wanted, isObject(params) && isObject(params['arguments']) ? params['arguments'] : {}, signal))
    } catch (error) {
      return answer(error instanceof Error ? error.message : String(error), false)
    }
  }
  const call = (tool: string, args: unknown): Promise<LinkToolResult> => {
    const scheduleTool = (SCHEDULE_TOOL_NAMES as readonly string[]).includes(tool)
    // Slice 213a (B3.2): a schedule tool only where its flag is set.
    const scheduleOff = scheduleTool && !(tool === 'schedule_prompt' ? links?.schedule?.create : tool === 'update_schedule' ? links?.schedule?.update : links?.schedule?.report)
    if (!links || scheduleOff || ((tool === 'start_session' || tool === 'list_spaces' || tool === 'list_profiles' || tool === 'mark_session_done') && !links.nest) || ((tool === 'send_to_session' || tool === 'list_sessions') && !links.message)) return Promise.resolve({ text: `Dozer has no tool ${tool}.`, isError: true })
    return links.call(tool, args, signal)
  }
  return answerToolCall(params, {
    read: (link, opts) => call('read_session', { link, ...opts }),
    wait: (link) => call('wait_for_session', { link }),
    start: (title, prompt, space, profile, computer) => call('start_session', { title, prompt, ...(space !== undefined ? { space } : {}), ...(profile !== undefined ? { profile } : {}), ...(computer !== undefined ? { computer } : {}) }),
    listSpaces: (computer) => call('list_spaces', computer !== undefined ? { computer } : {}),
    listProfiles: (computer) => call('list_profiles', computer !== undefined ? { computer } : {}),
    markDone: (link) => call('mark_session_done', { link }),
    send: (link, message) => call('send_to_session', { link, message }),
    list: () => call('list_sessions', {}),
    schedule: (tool, args) => call(tool, args)
  })
}

import type { CodexMode } from '../../../shared/contracts'

/**
 * Slice 78a, B2 (decisions 640, 821; P4): Claunes' session link tools for a Codex session, as dynamic tools of `thread/start` (generated types of
 * 0.169.0: `DynamicToolSpec { type: 'function', name, description, inputSchema }`; a call comes as the server request `item/tool/call`
 * `{ threadId, turnId, callId, namespace, tool, arguments }` and is answered `{ contentItems: [{ type: 'inputText', text }], success }`).
 * [Not verified live: probe D-10 saw `thread/start` accept `dynamicTools`, a call back was never seen.] Pure: the service behind it is injected.
 */
export const LINK_TOOL_NAMES = ['read_session', 'wait_for_session', 'start_session', 'send_to_session', 'list_sessions'] as const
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
  start(title: string, prompt: string): Promise<LinkToolResult>
  /** Slice 121b (B11.2): `send_to_session`. */
  send(link: string, message: string): Promise<LinkToolResult>
  /** Slice 121b (B11.2): `list_sessions`. */
  list(): Promise<LinkToolResult>
}

/** What a Codex runner gets to answer the link tools of its session (`CodexRunnerDeps.links`). `signal` ends with Stop and with the process. */
export interface CodexLinks {
  /** Whether this session may start nested sessions (a folder session that is not itself nested; decisions 583, 587). */
  nest: boolean
  /** Slice 121b (B2, B11.2): whether this session may send messages and list sessions (a folder session, not a chat, not a scheduled run). */
  message: boolean
  call(tool: string, args: unknown, signal?: AbortSignal): Promise<LinkToolResult>
}

export interface DynamicToolAnswer {
  contentItems: Array<{ type: 'inputText'; text: string }>
  success: boolean
}

// The descriptions of `sessionLinks/server.ts`, without its claude.ai and Chrome notes.
const READ_DESCRIPTION =
  "Read another Claunes session by its claunes://session/ link: status, the user's messages, replies, tool calls and results in short. Use after= for what is new, before= for older, entry= for one entry in full."
const WAIT_DESCRIPTION =
  'Wait until another Claunes session, given by its claunes://session/ link, finishes, needs the user or fails, for up to 10 minutes. Call again to keep waiting.'
const START_DESCRIPTION =
  'Start a nested Claunes session for a task: a real session on this profile, in this folder, shown under this one. The user approves it first. Returns its link at once; you get a message when that task ends.'
const INSTRUCTION = "A link like claunes://session/<id> in the user's message names another Claunes session. Use read_session to see it and wait_for_session to wait for it. Read-only."
const NEST_INSTRUCTION = ' Use start_session when the user asks to do something in a nested session.'
// Slice 121b (B11.1): the descriptions of B3 and the sentence of B3.4.
const SEND_DESCRIPTION =
  'Send a message into another Claunes session, given by its claunes://session/ link: a nested session you started, or one found with list_sessions. It arrives like a message typed there. The user may have to approve it first. You get a message when the turn it starts ends.'
const LIST_DESCRIPTION = 'List the open Claunes sessions on this Mac: title, link, status, account, provider and folder. Use it to find a session to send to. It gives no access to read them.'
const MESSAGE_INSTRUCTION = ' Use list_sessions to find open sessions and send_to_session to send one a message.'

const cursor = { type: 'integer', minimum: 0 }

export function linkToolSpecs(opts: { nest: boolean; message?: boolean }): DynamicToolSpec[] {
  const specs: DynamicToolSpec[] = [
    { type: 'function', name: 'read_session', description: READ_DESCRIPTION, inputSchema: { type: 'object', properties: { link: { type: 'string' }, before: cursor, after: cursor, entry: cursor }, required: ['link'], additionalProperties: false } },
    { type: 'function', name: 'wait_for_session', description: WAIT_DESCRIPTION, inputSchema: { type: 'object', properties: { link: { type: 'string' } }, required: ['link'], additionalProperties: false } }
  ]
  if (opts.nest) {
    specs.push({ type: 'function', name: 'start_session', description: START_DESCRIPTION, inputSchema: { type: 'object', properties: { title: { type: 'string' }, prompt: { type: 'string' } }, required: ['title', 'prompt'], additionalProperties: false } })
  }
  if (opts.message) {
    specs.push({ type: 'function', name: 'send_to_session', description: SEND_DESCRIPTION, inputSchema: { type: 'object', properties: { link: { type: 'string' }, message: { type: 'string' } }, required: ['link', 'message'], additionalProperties: false } })
    specs.push({ type: 'function', name: 'list_sessions', description: LIST_DESCRIPTION, inputSchema: { type: 'object', properties: {}, additionalProperties: false } })
  }
  return specs
}

/** The sentence added to the developer instructions of a thread that got the tools. */
export function linkInstruction(opts: { nest: boolean; message?: boolean }): string {
  return INSTRUCTION + (opts.nest ? NEST_INSTRUCTION : '') + (opts.message ? MESSAGE_INSTRUCTION : '')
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
        return fromResult(await deps.start(args['title'], args['prompt']))
      case 'send_to_session':
        if (typeof args['link'] !== 'string' || typeof args['message'] !== 'string') return answer('send_to_session needs a link and a message as text.', false)
        return fromResult(await deps.send(args['link'], args['message']))
      case 'list_sessions':
        return fromResult(await deps.list())
      default:
        return answer(`Claunes has no tool ${tool}.`, false)
    }
  } catch (error) {
    return answer(error instanceof Error ? error.message : String(error), false)
  }
}

/** B2.2: the answer of the runner to `item/tool/call`; a session without the tools (the route failed, or none wired) knows none. */
export function answerLinkCall(params: unknown, links: CodexLinks | undefined, signal?: AbortSignal): Promise<DynamicToolAnswer> {
  const call = (tool: string, args: unknown): Promise<LinkToolResult> => {
    if (!links || (tool === 'start_session' && !links.nest) || ((tool === 'send_to_session' || tool === 'list_sessions') && !links.message)) return Promise.resolve({ text: `Claunes has no tool ${tool}.`, isError: true })
    return links.call(tool, args, signal)
  }
  return answerToolCall(params, {
    read: (link, opts) => call('read_session', { link, ...opts }),
    wait: (link) => call('wait_for_session', { link }),
    start: (title, prompt) => call('start_session', { title, prompt }),
    send: (link, message) => call('send_to_session', { link, message }),
    list: () => call('list_sessions', {})
  })
}

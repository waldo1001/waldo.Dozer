import { createSdkMcpServer, tool, type McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import { scheduleTools, type ScheduleFlags, type ScheduleHandlers } from '../schedules/tools'
import { CHROME_OFF_NOTE, CHROME_SKIPPED_NOTE, type ChromeNote } from '../sessions/chrome'
import { mcpSignInNote, type SignInNote } from '../sessions/mcpSignInNote'
import type { LinkResult, LinkService } from './service'

/** Slice 48 (B15-B18, decisions 366, 367, 387): the in-process MCP server with the two tools. One per launch, bound to one reader. */

export const LINK_SERVER = 'dozer-links'
export const LINK_TOOLS = ['mcp__dozer-links__read_session', 'mcp__dozer-links__wait_for_session'] as const
/** Slice 62 (B2): the third tool, only on the server of a session that may start nested sessions. */
export const NEST_TOOL = 'mcp__dozer-links__start_session'
/** Slice 175 (B1.2): the two tools that go with `start_session`, offered wherever it is: the spaces and profiles a linked session can use. */
export const SPACE_TOOLS = ['mcp__dozer-links__list_spaces', 'mcp__dozer-links__list_profiles'] as const
/** Slice 232 (B1.1): goes with `start_session`: marks a session this one started Done. */
export const DONE_TOOL = 'mcp__dozer-links__mark_session_done'
/** Slice 121 (B3.1): the two message tools, on the server of a session that has the `message` flag. */
export const MESSAGE_TOOLS = ['mcp__dozer-links__send_to_session', 'mcp__dozer-links__list_sessions'] as const
export const SEND_TOOL = MESSAGE_TOOLS[0]

/** Holds a 10 minute wait (WAIT_MAX_MS) with a minute to spare; `docs/SDK-FACTS.md`: the server `timeout` is the cap of a tool call. */
const SERVER_TIMEOUT_MS = 660_000

const INSTRUCTIONS =
  "A link like dozer://session/<id> in the user's message names another Dozer session; use these dozer-links tools for it, never SendMessage or ListAgents. A link that ends in @<computer> names a session on another computer; use the link exactly as given. Use read_session to see it and wait_for_session to wait for it. Read-only. Use start_session when the user asks to do something in a nested session, or with a space from list_spaces to start a fresh linked session there; when more than one space could fit, ask the user with AskUserQuestion first."

/** Slice 64 (B2): the instructions of one server; a session without Chrome tools is told so, and how to turn them on. */
export function linkInstructions(opts: { nest: boolean; message?: boolean; chrome?: ChromeNote; schedule?: ScheduleFlags; signIn?: SignInNote }): string {
  // Slice 88b (B4.5): what the schedule tools are for, only where they are offered.
  const schedule = `${opts.schedule?.create ? ' Use schedule_prompt when the user asks to run a prompt on a schedule; each run is a new session.' : ''}${opts.schedule?.report ? (opts.nest ? ' This is a scheduled run: wait for your nested sessions with wait_for_session, then call report_run before you finish.' : ' This is a scheduled run: call report_run before you finish.') : ''}`
  // Slice 121 (B3.4): right after the schedule sentence, before the Chrome note.
  const message = opts.message ? ' Use list_sessions to find open sessions and send_to_session to send one a message.' : ''
  // Slice 232 (B1.3): after the message sentence, before the Chrome note.
  const done = opts.nest ? ' Use mark_session_done on a nested or linked session you started once its work is finished.' : ''
  const base = opts.chrome === undefined ? `${INSTRUCTIONS}${schedule}${message}${done}` : `${INSTRUCTIONS}${schedule}${message}${done} ${opts.chrome === 'off' ? CHROME_OFF_NOTE : CHROME_SKIPPED_NOTE}`
  // Slice 96a (B2.1): the MCP sign-in note comes last, only for a real Claude session.
  return opts.signIn ? `${base} ${mcpSignInNote(opts.signIn)}` : base
}

const READ_DESCRIPTION =
  "Read another Dozer session by its dozer://session/ link: status, the user's messages, replies, tool calls and results in short. Use after= for what is new, before= for older, entry= for one entry in full."
const WAIT_DESCRIPTION =
  'Wait until another Dozer session, given by its dozer://session/ link, finishes, needs the user or fails, for up to 10 minutes. Call again to keep waiting.'
const START_DESCRIPTION =
  'Start a Dozer session for a task. Without space: a nested session in this folder, shown under this one, on this profile or on the profile you name (from list_profiles); you get a message when its task ends. With space (a path from list_spaces) and optionally profile (from list_profiles): a linked session, its own session in that space, in Auto mode when this session is in Auto, else in default mode; no message when it ends, wait for it only if you need its result. When more than one space could fit, ask the user with AskUserQuestion first. The user may have to approve it first. Returns its link at once. With computer (a name from list_spaces) and space: a linked session on that computer.'
const SPACES_DESCRIPTION = "List the user's spaces (folders with sessions): name, path and the profile a session there would use. Take the space for start_session from here. With computer: those of that computer."
const PROFILES_DESCRIPTION = 'List the Claude profiles a nested or linked session can use, with their account. With computer: those of that computer.'
const DONE_DESCRIPTION =
  'Mark a Dozer session Done, given by its dozer://session/ link: only a nested or linked session this session started. Use it when that session\'s work is finished and you no longer need it. A working or waiting session is refused. Done only hides it; it stays in the archive.'

const SEND_DESCRIPTION =
  'Send a message into another Dozer session, given by its dozer://session/ link: a nested session you started, or one found with list_sessions. It arrives like a message typed there. The user may have to approve it first. You get a message when the turn it starts ends. A link ending in @<computer> is a session on another computer.'
const LIST_DESCRIPTION = 'List the open Dozer sessions on this computer and on every connected computer: title, link, status, account, provider and folder. Use it to find a session to send to. It gives no access to read them.'

export interface LinkHandlers {
  read(input: unknown, signal?: AbortSignal): Promise<LinkResult>
  wait(input: unknown, signal?: AbortSignal): Promise<LinkResult>
  /** Slice 62: only on a server built with `nest: true`. */
  start?(input: unknown, signal?: AbortSignal): Promise<LinkResult>
  /** Slice 121: only on a server built with `message: true`. */
  send?(input: unknown, signal?: AbortSignal): Promise<LinkResult>
  list?(): Promise<LinkResult>
  /** Slice 175: only on a server built with `nest: true`, beside `start`. */
  listSpaces?(input?: unknown): Promise<LinkResult>
  listProfiles?(input?: unknown): Promise<LinkResult>
  /** Slice 232: only on a server built with `nest: true`. */
  markDone?(input: unknown, signal?: AbortSignal): Promise<LinkResult>
  /** Slice 88b: only on a server built with the matching schedule flag and handlers. */
  schedule?(input: unknown, signal?: AbortSignal): Promise<LinkResult>
  update?(input: unknown, signal?: AbortSignal): Promise<LinkResult>
  report?(input: unknown): Promise<LinkResult>
}

const handlersByConfig = new WeakMap<object, LinkHandlers>()

const cursor = z.number().int().nonnegative().optional()

const asContent = (result: LinkResult) => ({ content: [{ type: 'text' as const, text: result.text }], ...(result.isError ? { isError: true } : {}) })

/** The reader id is fixed here, when the server is built; no tool input can change it. */
export function linkServer(
  service: LinkService,
  readerId: string,
  opts: { nest: boolean; message?: boolean; readAsk?: boolean; chrome?: ChromeNote; schedule?: ScheduleFlags; signIn?: SignInNote; scheduleHandlers?: ScheduleHandlers } = { nest: false }
): McpSdkServerConfigWithInstance {
  const read = (input: unknown, signal?: AbortSignal): Promise<LinkResult> => {
    const { link, before, after, entry } = input as { link: string; before?: number; after?: number; entry?: number }
    // Slice 152d (D8): only the server of an Assistant chat asks a read card. Slice 258e (B8.0): a Stop ends a read on another computer, for every session.
    return service.read(readerId, { link, before, after, entry }, opts.readAsk === true ? { readAsk: true } : {}, signal)
  }
  const wait = (input: unknown, signal?: AbortSignal): Promise<LinkResult> =>
    opts.readAsk === true ? service.wait(readerId, { link: (input as { link: string }).link }, signal, { readAsk: true }) : service.wait(readerId, { link: (input as { link: string }).link }, signal)
  const start = (input: unknown, signal?: AbortSignal): Promise<LinkResult> => {
    const { title, prompt, space, profile, computer } = input as { title: string; prompt: string; space?: string; profile?: string; computer?: string }
    return service.start(readerId, { title, prompt, ...(space !== undefined ? { space } : {}), ...(profile !== undefined ? { profile } : {}), ...(computer !== undefined ? { computer } : {}) }, signal)
  }
  const send = (input: unknown, signal?: AbortSignal): Promise<LinkResult> => {
    const { link, message } = input as { link: string; message: string }
    return service.send(readerId, { link, message }, signal)
  }
  const list = (): Promise<LinkResult> => service.list(readerId)
  const computerOf = (input: unknown): string | undefined => (input as { computer?: string } | undefined)?.computer
  const listSpaces = (input?: unknown): Promise<LinkResult> => service.listSpaces(readerId, computerOf(input))
  const listProfiles = (input?: unknown): Promise<LinkResult> => service.listProfiles(readerId, computerOf(input))
  const markDone = (input: unknown, signal?: AbortSignal): Promise<LinkResult> => service.markDone(readerId, { link: (input as { link: string }).link }, signal)
  // Slice 88b (B4.3): the schedule tools only where the flag is set and the handlers exist; the reader id is fixed here too.
  const scheduleHandlers = opts.schedule && opts.scheduleHandlers ? opts.scheduleHandlers : undefined
  const flags: ScheduleFlags | undefined = opts.schedule && scheduleHandlers ? opts.schedule : undefined
  const config = createSdkMcpServer({
    name: LINK_SERVER,
    timeout: SERVER_TIMEOUT_MS,
    instructions: linkInstructions({ ...opts, schedule: flags }),
    tools: [
      tool('read_session', READ_DESCRIPTION, { link: z.string(), before: cursor, after: cursor, entry: cursor }, async (args, extra) => asContent(await read(args, (extra as { signal?: AbortSignal } | undefined)?.signal)), {
        annotations: { readOnlyHint: true },
        searchHint: 'dozer session link read another session'
      }),
      tool('wait_for_session', WAIT_DESCRIPTION, { link: z.string() }, async (args, extra) => asContent(await wait(args, (extra as { signal?: AbortSignal } | undefined)?.signal)), {
        annotations: { readOnlyHint: true },
        searchHint: 'dozer session link read another session'
      }),
      ...(opts.nest
        ? [
            tool('start_session', START_DESCRIPTION, { title: z.string(), prompt: z.string(), space: z.string().optional(), profile: z.string().optional(), computer: z.string().optional() }, async (args, extra) => asContent(await start(args, (extra as { signal?: AbortSignal } | undefined)?.signal)), {
              searchHint: 'dozer nested linked session start space'
            }),
            tool('list_spaces', SPACES_DESCRIPTION, { computer: z.string().optional() }, async (args) => asContent(await listSpaces(args)), {
              annotations: { readOnlyHint: true },
              searchHint: 'dozer list spaces folders linked session'
            }),
            tool('list_profiles', PROFILES_DESCRIPTION, { computer: z.string().optional() }, async (args) => asContent(await listProfiles(args)), {
              annotations: { readOnlyHint: true },
              searchHint: 'dozer list profiles linked session'
            }),
            tool('mark_session_done', DONE_DESCRIPTION, { link: z.string() }, async (args, extra) => asContent(await markDone(args, (extra as { signal?: AbortSignal } | undefined)?.signal)), {
              searchHint: 'dozer mark session done close nested linked'
            })
          ]
        : []),
      ...(opts.message
        ? [
            tool('send_to_session', SEND_DESCRIPTION, { link: z.string(), message: z.string() }, async (args, extra) => asContent(await send(args, (extra as { signal?: AbortSignal } | undefined)?.signal)), {
              searchHint: 'dozer message link session send dozer://'
            }),
            tool('list_sessions', LIST_DESCRIPTION, {}, async () => asContent(await list()), {
              annotations: { readOnlyHint: true },
              searchHint: 'dozer list find open sessions link'
            })
          ]
        : []),
      ...(flags && scheduleHandlers ? scheduleTools(readerId, flags, scheduleHandlers) : [])
    ]
  })
  handlersByConfig.set(config, {
    read,
    wait,
    ...(opts.nest ? { start, listSpaces, listProfiles, markDone } : {}),
    ...(opts.message ? { send, list } : {}),
    ...(flags?.create && scheduleHandlers ? { schedule: (input: unknown, signal?: AbortSignal) => scheduleHandlers.schedule(readerId, input, signal) } : {}),
    ...(flags?.update && scheduleHandlers ? { update: (input: unknown, signal?: AbortSignal) => scheduleHandlers.update(readerId, input, signal) } : {}),
    ...(flags?.report && scheduleHandlers ? { report: (input: unknown) => scheduleHandlers.report(readerId, input) } : {})
  })
  return config
}

/** The handlers of a server built by `linkServer`, for the dev fake SDK and tests. */
export function linkHandlersOf(config: unknown): LinkHandlers | undefined {
  return typeof config === 'object' && config !== null ? handlersByConfig.get(config) : undefined
}

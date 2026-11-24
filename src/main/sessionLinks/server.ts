import { createSdkMcpServer, tool, type McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import { scheduleTools, type ScheduleFlags, type ScheduleHandlers } from '../schedules/tools'
import { CHROME_OFF_NOTE, CHROME_SKIPPED_NOTE, type ChromeNote } from '../sessions/chrome'
import { mcpSignInNote, type SignInNote } from '../sessions/mcpSignInNote'
import type { LinkResult, LinkService } from './service'

/** Slice 48 (B15-B18, decisions 366, 367, 387): the in-process MCP server with the two tools. One per launch, bound to one reader. */

export const LINK_SERVER = 'claunes-links'
export const LINK_TOOLS = ['mcp__claunes-links__read_session', 'mcp__claunes-links__wait_for_session'] as const
/** Slice 62 (B2): the third tool, only on the server of a session that may start nested sessions. */
export const NEST_TOOL = 'mcp__claunes-links__start_session'

/** Holds a 10 minute wait (WAIT_MAX_MS) with a minute to spare; `docs/SDK-FACTS.md`: the server `timeout` is the cap of a tool call. */
const SERVER_TIMEOUT_MS = 660_000

const INSTRUCTIONS = "A link like claunes://session/<id> in the user's message names another Claunes session. Use read_session to see it and wait_for_session to wait for it. Read-only. Use start_session when the user asks to do something in a nested session."

/** Slice 64 (B2): the instructions of one server; a session without Chrome tools is told so, and how to turn them on. */
export function linkInstructions(opts: { nest: boolean; chrome?: ChromeNote; schedule?: ScheduleFlags; signIn?: SignInNote }): string {
  // Slice 88b (B4.5): what the schedule tools are for, only where they are offered.
  const schedule = `${opts.schedule?.create ? ' Use schedule_prompt when the user asks to run a prompt on a schedule; each run is a new session.' : ''}${opts.schedule?.report ? ' This is a scheduled run: call report_run before you finish.' : ''}`
  const base = opts.chrome === undefined ? `${INSTRUCTIONS}${schedule}` : `${INSTRUCTIONS}${schedule} ${opts.chrome === 'off' ? CHROME_OFF_NOTE : CHROME_SKIPPED_NOTE}`
  // Slice 96a (B2.1): the MCP sign-in note comes last, only for a real Claude session.
  return opts.signIn ? `${base} ${mcpSignInNote(opts.signIn)}` : base
}

const READ_DESCRIPTION =
  "Read another Claunes session by its claunes://session/ link: status, the user's messages, replies, tool calls and results in short. Use after= for what is new, before= for older, entry= for one entry in full."
const WAIT_DESCRIPTION =
  'Wait until another Claunes session, given by its claunes://session/ link, finishes, needs the user or fails, for up to 10 minutes. Call again to keep waiting.'
const START_DESCRIPTION =
  'Start a nested Claunes session for a task: a real session on this profile, in this folder, shown under this one. The user may have to approve it first. Returns its link at once; you get a message when that task ends.'

export interface LinkHandlers {
  read(input: unknown): Promise<LinkResult>
  wait(input: unknown, signal?: AbortSignal): Promise<LinkResult>
  /** Slice 62: only on a server built with `nest: true`. */
  start?(input: unknown, signal?: AbortSignal): Promise<LinkResult>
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
  opts: { nest: boolean; chrome?: ChromeNote; schedule?: ScheduleFlags; signIn?: SignInNote; scheduleHandlers?: ScheduleHandlers } = { nest: false }
): McpSdkServerConfigWithInstance {
  const read = (input: unknown): Promise<LinkResult> => {
    const { link, before, after, entry } = input as { link: string; before?: number; after?: number; entry?: number }
    return service.read(readerId, { link, before, after, entry })
  }
  const wait = (input: unknown, signal?: AbortSignal): Promise<LinkResult> => service.wait(readerId, { link: (input as { link: string }).link }, signal)
  const start = (input: unknown, signal?: AbortSignal): Promise<LinkResult> => {
    const { title, prompt } = input as { title: string; prompt: string }
    return service.start(readerId, { title, prompt }, signal)
  }
  // Slice 88b (B4.3): the schedule tools only where the flag is set and the handlers exist; the reader id is fixed here too.
  const scheduleHandlers = opts.schedule && opts.scheduleHandlers ? opts.scheduleHandlers : undefined
  const flags: ScheduleFlags | undefined = opts.schedule && scheduleHandlers ? opts.schedule : undefined
  const config = createSdkMcpServer({
    name: LINK_SERVER,
    timeout: SERVER_TIMEOUT_MS,
    instructions: linkInstructions({ ...opts, schedule: flags }),
    tools: [
      tool('read_session', READ_DESCRIPTION, { link: z.string(), before: cursor, after: cursor, entry: cursor }, async (args) => asContent(await read(args)), {
        annotations: { readOnlyHint: true },
        searchHint: 'claunes session link read another session'
      }),
      tool('wait_for_session', WAIT_DESCRIPTION, { link: z.string() }, async (args, extra) => asContent(await wait(args, (extra as { signal?: AbortSignal } | undefined)?.signal)), {
        annotations: { readOnlyHint: true },
        searchHint: 'claunes session link read another session'
      }),
      ...(opts.nest
        ? [
            tool('start_session', START_DESCRIPTION, { title: z.string(), prompt: z.string() }, async (args, extra) => asContent(await start(args, (extra as { signal?: AbortSignal } | undefined)?.signal)), {
              searchHint: 'claunes nested session start child session'
            })
          ]
        : []),
      ...(flags && scheduleHandlers ? scheduleTools(readerId, flags, scheduleHandlers) : [])
    ]
  })
  handlersByConfig.set(config, {
    read,
    wait,
    ...(opts.nest ? { start } : {}),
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

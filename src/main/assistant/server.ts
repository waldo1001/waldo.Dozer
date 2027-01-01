import { createSdkMcpServer, tool, type McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import { ASSISTANT_SERVER } from '../../shared/assistant'
import type { LinkResult } from '../sessionLinks/service'
import type { AssistantActions } from './actions'

/** Slice 152d (D1, D7): the in-process `dozer-assistant` server with six tools. One per launch, bound to one Assistant chat, shaped like the link server. */

/** Holds a card that waits for the user with a minute to spare; `docs/SDK-FACTS.md`: the server `timeout` is the cap of a tool call. */
const SERVER_TIMEOUT_MS = 660_000

const INSTRUCTIONS =
  "These tools act for the user in Dozer, and the app shows the user a card to approve start_session, schedule_prompt and update_schedule each time. list_spaces and list_profiles show where a session or a schedule can go; take a space path from list_spaces, never invent one."

export interface AssistantHandlers {
  listSpaces(computer?: string, signal?: AbortSignal): Promise<LinkResult>
  listProfiles(computer?: string, signal?: AbortSignal): Promise<LinkResult>
  start(input: unknown, signal?: AbortSignal): Promise<LinkResult>
  schedule(input: unknown, signal?: AbortSignal): Promise<LinkResult>
  listSchedules(): Promise<LinkResult>
  update(input: unknown, signal?: AbortSignal): Promise<LinkResult>
}

const LIST_SPACES = "List the user's spaces (folders with sessions): name, path and the profile a session there would use. Take the space path for start_session and schedule_prompt from here. With computer: those of that computer."
const LIST_PROFILES = 'List the Dozer profiles that can run a session or a schedule, with their account. Use a name from here as profile. With computer: those of that computer.'
const START =
  "Start a session in one of the user's spaces, from list_spaces, with a title and the task as a prompt. The user approves it first. Returns its link; read it with read_session and wait for it with wait_for_session. With computer (a name from list_spaces) and space: a session on that computer."
const SCHEDULE =
  "Create a schedule in one of the user's spaces: while Dozer runs, each slot of the cron timing (5 fields, local time, at most every 30 minutes) starts a new session with the prompt. Mode (default, acceptEdits, auto, dontAsk) defaults to default. The user approves it first."
const LIST_SCHEDULES = 'List the schedules: name, id, timing, next run or paused, folder and profile.'
const UPDATE = "Change a schedule, by the id from list_schedules: name, prompt, cron or paused. The user approves it first."

const handlersByConfig = new WeakMap<object, AssistantHandlers>()
const asContent = (result: LinkResult) => ({ content: [{ type: 'text' as const, text: result.text }], ...(result.isError ? { isError: true } : {}) })
const signalOf = (extra: unknown): AbortSignal | undefined => (extra as { signal?: AbortSignal } | undefined)?.signal

/** The assistant id is fixed here, when the server is built; no tool input can change it. */
export function assistantServer(actions: AssistantActions, assistantId: string): McpSdkServerConfigWithInstance {
  const handlers: AssistantHandlers = {
    listSpaces: (computer, signal) => actions.listSpaces(computer, signal),
    listProfiles: (computer, signal) => actions.listProfiles(computer, signal),
    start: (input, signal) => actions.start(assistantId, input, signal),
    schedule: (input, signal) => actions.schedule(assistantId, input, signal),
    listSchedules: () => actions.listSchedules(),
    update: (input, signal) => actions.update(assistantId, input, signal)
  }
  const readOnly = { annotations: { readOnlyHint: true } }
  const config = createSdkMcpServer({
    name: ASSISTANT_SERVER,
    timeout: SERVER_TIMEOUT_MS,
    instructions: INSTRUCTIONS,
    tools: [
      tool('list_spaces', LIST_SPACES, { computer: z.string().optional() }, async (args, extra) => asContent(await handlers.listSpaces(args.computer, signalOf(extra))), { ...readOnly, searchHint: 'dozer assistant list spaces folders' }),
      tool('list_profiles', LIST_PROFILES, { computer: z.string().optional() }, async (args, extra) => asContent(await handlers.listProfiles(args.computer, signalOf(extra))), { ...readOnly, searchHint: 'dozer assistant list profiles accounts' }),
      tool('start_session', START, { space: z.string(), computer: z.string().optional(), profile: z.string().optional(), title: z.string(), prompt: z.string() }, async (args, extra) => asContent(await handlers.start(args, signalOf(extra))), {
        searchHint: 'dozer assistant start session in a space'
      }),
      tool(
        'schedule_prompt',
        SCHEDULE,
        { space: z.string(), profile: z.string().optional(), name: z.string(), prompt: z.string(), cron: z.string(), mode: z.string().optional() },
        async (args, extra) => asContent(await handlers.schedule(args, signalOf(extra))),
        { searchHint: 'dozer assistant schedule recurring prompt cron' }
      ),
      tool('list_schedules', LIST_SCHEDULES, {}, async () => asContent(await handlers.listSchedules()), { ...readOnly, searchHint: 'dozer assistant list schedules' }),
      tool(
        'update_schedule',
        UPDATE,
        { id: z.string().optional(), name: z.string().optional(), prompt: z.string().optional(), cron: z.string().optional(), paused: z.boolean().optional() },
        async (args, extra) => asContent(await handlers.update(args, signalOf(extra))),
        { searchHint: 'dozer assistant change pause resume schedule' }
      )
    ]
  })
  handlersByConfig.set(config, handlers)
  return config
}

/** The handlers of a server built by `assistantServer`, for the dev fake SDK and tests. */
export function assistantHandlersOf(config: unknown): AssistantHandlers | undefined {
  return typeof config === 'object' && config !== null ? handlersByConfig.get(config) : undefined
}

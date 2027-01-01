import { createSdkMcpServer, tool, type McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import { OPERATOR_SERVER, type OPERATOR_TOOL_NAMES } from '../../../shared/operatorReach'
import type { LinkResult } from '../../sessionLinks/service'
import type { ReachActions } from './actions'

/** Slice 212 (B2): the in-process `dozer-operator` server with eleven tools. One per launch, bound to one session of an operator's folder, shaped like the Assistant's. */

/** Holds a card that waits for the user with a minute to spare; `docs/SDK-FACTS.md`: the server `timeout` is the cap of a tool call. */
const SERVER_TIMEOUT_MS = 660_000

const INSTRUCTIONS =
  'These tools are your own settings and your reach in Dozer. The app shows the user a card before anything that gives you more reach. Take a space path from list_my_spaces or list_spaces, never invent one.'

export type ReachToolName = (typeof OPERATOR_TOOL_NAMES)[number]
/** One method per tool; the caller (the session) is fixed when the server is built. */
export type ReachHandlers = Record<ReachToolName, (input?: unknown, signal?: AbortSignal) => Promise<LinkResult>>

const DESCRIPTIONS: Record<ReachToolName, string> = {
  get_operator: 'Your own settings: name, profile, instructions, spaces, schedules and limits.',
  list_my_spaces: 'The spaces you may work in.',
  start_in_space:
    "Start a session in one of your spaces, on that space's profile, with a title and the task as a prompt. The user approves it unless the space is always allowed. Returns its link. With computer: the space on that computer.",
  schedule_prompt:
    'Create a schedule of yours: each slot of the cron timing (5 fields, local time, at most every 30 minutes) starts a new session with the prompt, in one of your spaces or, without space, in your own folder. Mode (default, acceptEdits, auto, dontAsk) defaults to default. The user approves it first.',
  list_schedules: 'Your schedules: name, id, timing, next run or paused, and where each runs.',
  update_schedule: 'Change a schedule of yours. Pausing happens at once; any other change the user approves first.',
  rename_operator: 'Change your own name.',
  set_instructions: 'Replace your instructions. The user approves it first. New conversations use them.',
  add_space: 'Ask the user to add one of their spaces to yours. With computer: a space of that computer.',
  remove_space: 'Take a space off your list. With computer: the one on that computer.',
  set_always_allow: "Switch whether sessions you start in a space need the user's approval each time. Switching it on asks the user. With computer: the space on that computer."
}

const handlersByConfig = new WeakMap<object, ReachHandlers>()
const asContent = (result: LinkResult) => ({ content: [{ type: 'text' as const, text: result.text }], ...(result.isError ? { isError: true } : {}) })
const signalOf = (extra: unknown): AbortSignal | undefined => (extra as { signal?: AbortSignal } | undefined)?.signal

/** The session id is fixed here, when the server is built; no tool input can change it. */
export function reachServer(actions: ReachActions, sessionId: string): McpSdkServerConfigWithInstance {
  const handlers: ReachHandlers = {
    get_operator: () => actions.getOperator(sessionId),
    list_my_spaces: (_input, signal) => actions.listMySpaces(sessionId, signal),
    start_in_space: (input, signal) => actions.startInSpace(sessionId, input, signal),
    schedule_prompt: (input, signal) => actions.schedulePrompt(sessionId, input, signal),
    list_schedules: () => actions.listSchedules(sessionId),
    update_schedule: (input, signal) => actions.updateSchedule(sessionId, input, signal),
    rename_operator: (input) => actions.renameOperator(sessionId, input),
    set_instructions: (input, signal) => actions.setInstructions(sessionId, input, signal),
    add_space: (input, signal) => actions.addSpace(sessionId, input, signal),
    remove_space: (input) => actions.removeSpace(sessionId, input),
    set_always_allow: (input, signal) => actions.setAlwaysAllow(sessionId, input, signal)
  }
  const readOnly = { annotations: { readOnlyHint: true } }
  const config = createSdkMcpServer({
    name: OPERATOR_SERVER,
    timeout: SERVER_TIMEOUT_MS,
    instructions: INSTRUCTIONS,
    tools: [
      tool('get_operator', DESCRIPTIONS.get_operator, {}, async () => asContent(await handlers.get_operator()), { ...readOnly, searchHint: 'dozer operator own settings' }),
      tool('list_my_spaces', DESCRIPTIONS.list_my_spaces, {}, async (_args, extra) => asContent(await handlers.list_my_spaces(undefined, signalOf(extra))), { ...readOnly, searchHint: 'dozer operator list my spaces' }),
      tool('start_in_space', DESCRIPTIONS.start_in_space, { space: z.string(), computer: z.string().optional(), title: z.string(), prompt: z.string() }, async (args, extra) => asContent(await handlers.start_in_space(args, signalOf(extra))), {
        searchHint: 'dozer operator start session in a space'
      }),
      tool(
        'schedule_prompt',
        DESCRIPTIONS.schedule_prompt,
        { space: z.string().optional(), name: z.string(), prompt: z.string(), cron: z.string(), mode: z.string().optional() },
        async (args, extra) => asContent(await handlers.schedule_prompt(args, signalOf(extra))),
        { searchHint: 'dozer operator schedule recurring prompt cron' }
      ),
      tool('list_schedules', DESCRIPTIONS.list_schedules, {}, async () => asContent(await handlers.list_schedules()), { ...readOnly, searchHint: 'dozer operator list schedules' }),
      tool(
        'update_schedule',
        DESCRIPTIONS.update_schedule,
        { id: z.string(), name: z.string().optional(), prompt: z.string().optional(), cron: z.string().optional(), paused: z.boolean().optional() },
        async (args, extra) => asContent(await handlers.update_schedule(args, signalOf(extra))),
        { searchHint: 'dozer operator change pause resume schedule' }
      ),
      tool('rename_operator', DESCRIPTIONS.rename_operator, { name: z.string() }, async (args) => asContent(await handlers.rename_operator(args)), { searchHint: 'dozer operator rename' }),
      tool('set_instructions', DESCRIPTIONS.set_instructions, { text: z.string() }, async (args, extra) => asContent(await handlers.set_instructions(args, signalOf(extra))), {
        searchHint: 'dozer operator change instructions'
      }),
      tool('add_space', DESCRIPTIONS.add_space, { space: z.string(), computer: z.string().optional() }, async (args, extra) => asContent(await handlers.add_space(args, signalOf(extra))), { searchHint: 'dozer operator add space' }),
      tool('remove_space', DESCRIPTIONS.remove_space, { space: z.string(), computer: z.string().optional() }, async (args) => asContent(await handlers.remove_space(args)), { searchHint: 'dozer operator remove space' }),
      tool('set_always_allow', DESCRIPTIONS.set_always_allow, { space: z.string(), computer: z.string().optional(), on: z.boolean() }, async (args, extra) => asContent(await handlers.set_always_allow(args, signalOf(extra))), {
        searchHint: 'dozer operator always allow sessions in a space'
      })
    ]
  })
  handlersByConfig.set(config, handlers)
  return config
}

/** The handlers of a server built by `reachServer`, for the dev fake SDK and tests. */
export function reachHandlersOf(config: unknown): ReachHandlers | undefined {
  return typeof config === 'object' && config !== null ? handlersByConfig.get(config) : undefined
}

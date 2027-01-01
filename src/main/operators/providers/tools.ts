import type { Operator, OperatorId } from '../../../shared/contracts'
import { keepsMemory, operatorOfPath } from '../../../shared/operators'
import { COPILOT_RUN_MODES, CODEX_RUN_MODES } from '../../schedules/providerTools'
import type { DynamicToolSpec, LinkToolResult } from '../../sessions/codex/linkTools'
import { createMemoryStore, type MemoryStore } from '../memory/store'
import { memoryHandlersOf, memoryServer } from '../memory/tools'
import type { ReachActions } from '../reach/actions'
import { reachHandlersOf, reachServer } from '../reach/server'

/**
 * Slice 214a (B4.1, B4.2, P3, P11): the nine memory tools and the eleven tools of the operator as plain tool specs for Codex and Copilot, and the
 * calls behind them. No tool logic is written here: a call runs the handler of the Claude server (`memoryServer`, `reachServer`), cards included.
 */
export interface ProviderToolRow {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  server: 'memory' | 'operator'
}

const string = { type: 'string' }
const boolean = { type: 'boolean' }

/** An object schema that mirrors a zod shape: `required` is left out when empty, as a zod object with only optional keys has none. */
function schema(properties: Record<string, unknown>, required: string[] = []): Record<string, unknown> {
  return { type: 'object', properties, ...(required.length > 0 ? { required } : {}), additionalProperties: false }
}

// The descriptions are those of `memory/tools.ts` (211 B5) and `reach/server.ts` (212 B2.4); a test compares each one with its server.
export const operatorToolTable: readonly ProviderToolRow[] = [
  {
    server: 'memory',
    name: 'save_note',
    description: 'Create a note, or replace the text of the note with this title. One topic per note, with a clear title of at most 60 characters; the text is at most 20,000 characters. Link related notes as [title](file.md).',
    inputSchema: schema({ title: string, text: string }, ['title', 'text'])
  },
  { server: 'memory', name: 'rename_note', description: 'Give a note another title. Links in your other notes keep pointing at it.', inputSchema: schema({ title: string, new_title: string }, ['title', 'new_title']) },
  { server: 'memory', name: 'read_note', description: 'Read the text of one note by its title. Use it for a note that is listed as not loaded.', inputSchema: schema({ title: string }, ['title']) },
  { server: 'memory', name: 'list_notes', description: 'List your notes: title, file, size and the day each last changed.', inputSchema: schema({}) },
  { server: 'memory', name: 'remove_note', description: 'Remove a note you no longer need. It is moved aside, never deleted; the user can bring it back.', inputSchema: schema({ title: string }, ['title']) },
  { server: 'memory', name: 'add_log', description: 'Add one dated line to your log, after finishing something worth knowing later (at most 500 characters).', inputSchema: schema({ text: string }, ['text']) },
  { server: 'memory', name: 'list_inbox', description: 'List what waits in your inbox: name and size of each item.', inputSchema: schema({}) },
  {
    server: 'memory',
    name: 'read_inbox_item',
    description: 'Read one inbox item by its name. A text item comes back as text; for any other file you get the path to open with your Read tool.',
    inputSchema: schema({ name: string }, ['name'])
  },
  { server: 'memory', name: 'file_inbox_item', description: 'Mark an inbox item as filed, after you put what matters into notes. It is moved aside, never deleted.', inputSchema: schema({ name: string }, ['name']) },
  { server: 'operator', name: 'get_operator', description: 'Your own settings: name, profile, instructions, spaces, schedules and limits.', inputSchema: schema({}) },
  { server: 'operator', name: 'list_my_spaces', description: 'The spaces you may work in.', inputSchema: schema({}) },
  {
    server: 'operator',
    name: 'start_in_space',
    description: "Start a session in one of your spaces, on that space's profile, with a title and the task as a prompt. The user approves it unless the space is always allowed. Returns its link. With computer: the space on that computer.",
    inputSchema: schema({ space: string, computer: string, title: string, prompt: string }, ['space', 'title', 'prompt'])
  },
  {
    server: 'operator',
    name: 'schedule_prompt',
    description:
      'Create a schedule of yours: each slot of the cron timing (5 fields, local time, at most every 30 minutes) starts a new session with the prompt, in one of your spaces or, without space, in your own folder. Mode (default, acceptEdits, auto, dontAsk) defaults to default. The user approves it first.',
    inputSchema: schema({ space: string, name: string, prompt: string, cron: string, mode: string }, ['name', 'prompt', 'cron'])
  },
  { server: 'operator', name: 'list_schedules', description: 'Your schedules: name, id, timing, next run or paused, and where each runs.', inputSchema: schema({}) },
  {
    server: 'operator',
    name: 'update_schedule',
    description: 'Change a schedule of yours. Pausing happens at once; any other change the user approves first.',
    inputSchema: schema({ id: string, name: string, prompt: string, cron: string, paused: boolean }, ['id'])
  },
  { server: 'operator', name: 'rename_operator', description: 'Change your own name.', inputSchema: schema({ name: string }, ['name']) },
  { server: 'operator', name: 'set_instructions', description: 'Replace your instructions. The user approves it first. New conversations use them.', inputSchema: schema({ text: string }, ['text']) },
  { server: 'operator', name: 'add_space', description: 'Ask the user to add one of their spaces to yours. With computer: a space of that computer.', inputSchema: schema({ space: string, computer: string }, ['space']) },
  { server: 'operator', name: 'remove_space', description: 'Take a space off your list. With computer: the one on that computer.', inputSchema: schema({ space: string, computer: string }, ['space']) },
  {
    server: 'operator',
    name: 'set_always_allow',
    description: "Switch whether sessions you start in a space need the user's approval each time. Switching it on asks the user. With computer: the space on that computer.",
    inputSchema: schema({ space: string, computer: string, on: boolean }, ['space', 'on'])
  }
]

/** What the calls are built from. Everything outside is injected. */
export interface OperatorCallsDeps {
  operators(): Operator[]
  memoryDirOf(id: OperatorId): string
  /** `operators:memory-changed` for this operator. */
  onMemoryChanged(id: OperatorId): void
  /** The reach actions of the running app (a function: they are built on first use). */
  actions(): ReachActions
  now?(): Date
}

export interface OperatorCalls {
  specs: DynamicToolSpec[]
  names: readonly string[]
  call(tool: string, args: unknown, signal?: AbortSignal): Promise<LinkToolResult>
}

const MODE_SENTENCE = 'Mode (default, acceptEdits, auto, dontAsk)'

/** B5.2: the description of `schedule_prompt` names the modes of the provider. */
function descriptionFor(row: ProviderToolRow, provider: 'codex' | 'copilot' | undefined): string {
  if (row.name !== 'schedule_prompt' || provider === undefined) return row.description
  const own = row.description.replace(MODE_SENTENCE, `Mode (${(provider === 'codex' ? CODEX_RUN_MODES : COPILOT_RUN_MODES).join(', ')})`).replace('defaults to default', `defaults to ${provider === 'codex' ? CODEX_RUN_MODES[0] : COPILOT_RUN_MODES[0]}`)
  // A space runs on its own (Claude) profile: its modes are the Claude ones, whatever the operator's provider.
  return own.replace(' The user approves it first.', ' In one of your spaces the mode is one of that space\'s Claude modes (default, acceptEdits, auto, dontAsk). The user approves it first.')
}

const noTool = (tool: string): LinkToolResult => ({ text: `Dozer has no tool ${tool}.`, isError: true })

/**
 * B4.2: the tools and calls of the operator whose folder is `projectPath`, for the session `sessionId`; `undefined` when the folder belongs to no
 * operator. The memory rows only with `keepMemory`. The Claude servers are built once, on the first call, and only their handlers are used.
 * `provider` shapes the description of `schedule_prompt` (B5.2) and the answer for an inbox file that is not text (B4.5).
 */
export function operatorCalls(deps: OperatorCallsDeps, sessionId: string, projectPath: string, provider?: 'codex' | 'copilot'): OperatorCalls | undefined {
  const op = operatorOfPath(deps.operators(), projectPath)
  if (op === undefined) return undefined
  const keeps = keepsMemory(op)
  const rows = operatorToolTable.filter((row) => row.server === 'operator' || keeps)
  const specs: DynamicToolSpec[] = rows.map((row) => ({ type: 'function', name: row.name, description: descriptionFor(row, provider), inputSchema: row.inputSchema }))
  let store: MemoryStore | undefined
  let handlers: Record<string, (input?: unknown, signal?: AbortSignal) => Promise<LinkToolResult>> | undefined
  const handlersOf = (): NonNullable<typeof handlers> => {
    if (handlers) return handlers
    const memoryStore = createMemoryStore(deps.memoryDirOf(op.id), deps.now ?? (() => new Date()))
    store = memoryStore
    const memory = keeps ? memoryHandlersOf(memoryServer(memoryStore, () => deps.onMemoryChanged(op.id))) : undefined
    const reach = reachHandlersOf(reachServer(deps.actions(), sessionId))
    handlers = { ...(memory ?? {}), ...(reach ?? {}) } as NonNullable<typeof handlers>
    return handlers
  }
  return {
    specs,
    names: specs.map((s) => s.name),
    async call(tool, args, signal) {
      if (!specs.some((s) => s.name === tool)) return noTool(tool)
      try {
        const all = handlersOf()
        const handler = all[tool]
        if (!handler) return noTool(tool)
        // B4.5: Codex reads no file of the memory folder itself, so a file that is not text is not readable there.
        if (provider === 'codex' && tool === 'read_inbox_item' && store) {
          const name = typeof (args as { name?: unknown } | null)?.name === 'string' ? (args as { name: string }).name : ''
          const read = store.readInboxForOperator(name)
          if (read.ok && read.kind !== 'text') return { text: `${name} is not text and cannot be read here.`, isError: false }
        }
        return await handler(args, signal)
      } catch (error) {
        return { text: error instanceof Error ? error.message : String(error), isError: true }
      }
    }
  }
}

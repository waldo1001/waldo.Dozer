/**
 * Fake SDK for checking the app without a login (DOZER_FAKE_SDK=1). It is an `SdkClient` that spawns no process,
 * reads no config dir and writes nothing: it answers from a script chosen by the text of the prompt.
 *
 *   contains "auth"        -> assistant text and an error result with the observed authentication failure
 *   contains "read link <link>", "read id <uuid>", "wait link <link>" -> calls the link tool of this run and shows its result; "say link <link>" -> a reply with the link (slice 48)
 *   contains "nest <title>|<prompt>" -> calls the start_session tool of this run (the card, then the child) and shows its result (slice 62)
 *   a line starting with "nestp <profile>|<title>|<prompt>" -> calls start_session with that profile and no space (a nested session on it, slice 262)
 *   a line starting with "done <link>" -> calls mark_session_done with that link (slice 232)
 *   a line starting with "link <space>|<title>|<prompt>" -> calls start_session with that space (a linked session, slice 175); "list spaces" -> calls list_spaces
 *   contains "usage limit" -> a rejected `rate_limit_event` (5-hour, resets in 2 h), a text and an error result (slice 22)
 *   contains "fail"        -> an error result
 *   contains "plan", or the session is in plan mode -> asks `ExitPlanMode` through `canUseTool` with a plan text (slice 12);
 *                           approving leaves plan mode (a `system/status` message), "Keep planning" stays in it
 *   contains "unchecked"   -> asks to run `Bash` (`sh proof.sh`) through `canUseTool` without suggestions, the way the CLI asks for an action Auto cannot check; `autoModeUnchecked` only in Auto (slice 201)
 *   contains "permission"  -> asks to run `Bash` through `canUseTool`
 *   contains "recommended question" -> asks two AskUserQuestion questions with (Recommended) options (slice 104)
 *   contains "question"    -> asks `AskUserQuestion` through `canUseTool`
 *   contains "subagent tree" -> an `Agent` card with a nested one, four task rows (one with a lost parent, one with no card), 200 lines of text, then
 *                           waits 20 s (or an abort, or `stopTask`) and ends the tasks (slice 17c)
 *   contains "subagent text" -> an `Agent` card whose subagent sends streamed text, a thinking-and-text message and a `Bash` step, as a forwarded subagent does (slice 34b)
 *   contains "compact"     -> a reply and a `compact_boundary`, after which the context numbers drop (slice 17c)
 *   contains "read file"   -> a `Read` card on `package.json` of the project folder (slice 17b smoke: its path is clickable)
 *   contains "outside paths" -> a streamed reply with a folder and a `file://` link outside the project, one with a space, and a project folder (slice 91 smoke)
 *   contains "script"      -> a reply with shell blocks (two `bash`, one `console`, one `ts`) for the Run button smoke (slice 24b)
 *   anything else          -> a short streamed markdown reply and a success result
 *   getContextUsage()      -> 15k of 1M tokens, growing 1.2k per turn (slice 17c); mcpServerStatus() -> `fake-docs` connected, `fake-broken` failed until reconnected, `fake-signin` (project), `fake-profile` (dynamic) and `fake-plugin` (plugin) needing a login, `fake-signin` connected once reconnected (slice 96b)
 *   usage()                -> 5h 24 % (100 % after "usage limit"), 7d 60 %, Fable 0 % (slice 27)
 *
 * Title requests (one turn, no tools, see overview/titles.ts) get a short fake title and never run the scripts.
 * Only src/main/index.ts loads this module, and only when the environment variable is set.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { McpServerStatus, Options, PermissionResult, SDKControlGetContextUsageResponse, SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import {
  assistantText,
  assistantToolUse,
  compactBoundary,
  messageStart,
  promptSuggestion,
  rateLimitEvent,
  resultError,
  resultSuccess,
  statusMessage,
  systemInit,
  taskNotification,
  taskProgress,
  taskStarted,
  textDelta,
  toolResult,
  usageResponse
} from './fakeMessages'
import { log } from '../platform/log'
import { sessionLinkOf } from '../../shared/sessionLinks'
import { BROWSER_SERVER, browserToolName } from '../../shared/browser'
import { browserHandlersOf } from '../browser/server'
import { memoryHandlersOf } from '../operators/memory/tools'
import { MEMORY_SERVER } from '../../shared/operatorMemory'
import { OPERATOR_SERVER } from '../../shared/operatorReach'
import { reachHandlersOf, type ReachToolName } from '../operators/reach/server'
import { DONE_TOOL, LINK_SERVER, LINK_TOOLS, MESSAGE_TOOLS, NEST_TOOL, SPACE_TOOLS, linkHandlersOf } from '../sessionLinks/server'
import { HELP_SERVER, HELP_TOOLS } from '../../shared/help'
import { helpHandlersOf } from '../help/server'
import { assistantHandlersOf } from '../assistant/server'
import { ASSISTANT_ACTION_TOOLS, ASSISTANT_SERVER } from '../../shared/assistant'
import { REPORT_RUN_TOOL, SCHEDULE_TOOL, UPDATE_SCHEDULE_TOOL } from '../schedules/tools'
import type { SdkClient, SdkQueryHandle, SdkStartParams } from './sdkClient'

/** The text observed in docs/SDK-FACTS.md ("Observed in slice 06"). */
export const FAKE_AUTH_FAILURE_TEXT = 'Failed to authenticate: OAuth session expired and could not be refreshed'
export const FAKE_FAILURE_TEXT = 'Fake failure: the scripted run ended with an error'

/** What `supportedModels()` answers in fake mode (slice 12). Fake-only: the real list comes from the SDK. */
export const FAKE_MODELS = [
  { value: 'fake-large', displayName: 'Fake Large', description: 'Pretends to be the big model' },
  { value: 'fake-medium', displayName: 'Fake Medium', description: 'Pretends to be the everyday model' },
  { value: 'fake-small', displayName: 'Fake Small', description: 'Pretends to be the quick model' }
]

/** What `supportedCommands()` answers in fake mode (slice 42). Fake-only: the real list comes from the SDK. */
export const FAKE_COMMANDS = [
  { name: 'compact', description: 'Compact the conversation', argumentHint: '', builtin: true },
  { name: 'context', description: 'Show context usage', argumentHint: '', builtin: true },
  { name: 'clear', description: 'Clear the conversation', argumentHint: '', builtin: true },
  { name: 'model', description: 'Set the model', argumentHint: '', builtin: true },
  { name: 'shared:fake-skill', description: 'A fake skill', argumentHint: '<file>' },
  { name: 'fake-plugin:review', description: 'Reviews code', argumentHint: '' },
  { name: 'fx:hello (MCP)', description: 'A fake prompt', argumentHint: '' }
]

/** What `usage()` answers in fake mode (slice 27): percentages and minutes to the resets (3900 min = 2d17h). */
export const FAKE_USAGE = { fiveHour: 24, sevenDay: 60, fable: 0, fiveHourResetMin: 92, weekResetMin: 3900 }

export const FAKE_PLAN_TEXT = '## Plan\n\n1. Look at the folder\n2. Write a `README.md` with a short description\n3. Check that the file exists\n\n_Fake plan: nothing will be written._'

/** Slice 17c: the fake's context window and how it grows (tokens per turn). */
export const FAKE_CONTEXT_START = 15_000
export const FAKE_CONTEXT_STEP = 1200
const FAKE_CONTEXT_MAX = 1_000_000

function fakeContextUsage(total: number, cwd: string): SDKControlGetContextUsageResponse {
  const row = (id: string, name: string, tokens: number, kind: 'used' | 'free' | 'buffer' | 'deferred') => ({ id, name, tokens, color: 'x', kind, ...(kind === 'deferred' ? { isDeferred: true } : {}) })
  const fixed = 13_000 + 2_000
  return {
    categories: [
      row('system_tools', 'System tools', 13_000, 'used'),
      row('skills', 'Skills', 2_000, 'used'),
      row('messages', 'Messages', Math.max(0, total - fixed), 'used'),
      row('system_tools_deferred', 'System tools (deferred)', 19_900, 'deferred'),
      row('autocompact_buffer', 'Autocompact buffer', 33_000, 'buffer'),
      row('free_space', 'Free space', FAKE_CONTEXT_MAX - total - 33_000, 'free')
    ],
    totalTokens: total,
    maxTokens: FAKE_CONTEXT_MAX,
    rawMaxTokens: FAKE_CONTEXT_MAX,
    percentage: Math.round((total / FAKE_CONTEXT_MAX) * 100),
    gridRows: [],
    model: 'fake-model',
    memoryFiles: [{ path: `${cwd}/CLAUDE.md`, type: 'Project', tokens: 800 }],
    mcpTools: [
      { name: 'search', serverName: 'fake-docs', tokens: 400 },
      { name: 'fetch', serverName: 'fake-docs', tokens: 350 }
    ],
    agents: [],
    isAutoCompactEnabled: true,
    autoCompactThreshold: 967_000
  } as unknown as SDKControlGetContextUsageResponse
}

/** Two servers: one connected, one failed until it is reconnected; slice 96b: three that need a login (`fake-signin` heals when reconnected). */
function fakeConnectors(reconnected: ReadonlySet<string>): McpServerStatus[] {
  return [
    { name: 'fake-docs', status: 'connected', source: 'user', tools: [{ name: 'search' }, { name: 'fetch' }] },
    reconnected.has('fake-broken')
      ? { name: 'fake-broken', status: 'connected', source: 'user', tools: [{ name: 'ping' }] }
      : { name: 'fake-broken', status: 'failed', source: 'user', error: 'Connection closed (fake)' },
    reconnected.has('fake-signin')
      ? { name: 'fake-signin', status: 'connected', source: 'project', tools: [{ name: 'ping' }] }
      : { name: 'fake-signin', status: 'needs-auth', source: 'project' },
    { name: 'fake-profile', status: 'needs-auth', source: 'dynamic' },
    { name: 'fake-plugin', status: 'needs-auth', source: 'plugin' }
  ] as McpServerStatus[]
}

export interface DevFakeSdkOptions {
  /** Pause between streamed chunks, so statuses are visible. Default 250, or DOZER_FAKE_STEP_MS. */
  stepMs?: number
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

/** The user's own text: the first text block, without the `Attached file:` lines, so file names and contents never pick a script. */
function promptText(message: SDKUserMessage): string {
  const content = (message as unknown as { message?: { content?: unknown } }).message?.content
  const strip = (text: string): string => text.split('\n').filter((line) => !line.startsWith('Attached file: ')).join('\n')
  if (typeof content === 'string') return strip(content)
  if (!Array.isArray(content)) return ''
  const first = content.find((block) => isObject(block) && block['type'] === 'text' && typeof block['text'] === 'string')
  return isObject(first) ? strip(String(first['text'])) : ''
}

/**
 * Decision 79 (smoke): what the user message carried, as block types and sizes only (never text, paths or data), e.g.
 * `["text 120 B", "image 4.1 KB", "document 20.5 KB"]`. Written to the debug log and echoed in the reply when the
 * message had anything besides one text block.
 */
export function describeBlocks(message: SDKUserMessage): string[] {
  const content = (message as unknown as { message?: { content?: unknown } }).message?.content
  if (typeof content === 'string') return [`text ${content.length} chars`]
  if (!Array.isArray(content)) return []
  return content.map((block) => {
    if (!isObject(block)) return 'unknown'
    const type = String(block['type'])
    if (type === 'text') return `text ${String(block['text'] ?? '').length} chars`
    const source = block['source']
    const data = isObject(source) && typeof source['data'] === 'string' ? source['data'] : ''
    const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0
    return `${type} ${Math.floor((data.length * 3) / 4) - padding} bytes`
  })
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve()
    const timer = setTimeout(done, ms)
    function done(): void {
      clearTimeout(timer)
      signal.removeEventListener('abort', done)
      resolve()
    }
    signal.addEventListener('abort', done)
  })
}

function chunks(text: string): string[] {
  return text.match(/\S+\s*/g) ?? [text]
}

/**
 * Slice 14b: what a started run was given, reduced to names and paths (never env values, server configs or settings
 * content). Written to the debug log by every run and kept in `DevFakeSdk.started`, so a smoke run can see which setup
 * plugins, setting sources and MCP servers each session got (decision 63).
 */
export interface StartedSetup {
  sessionId: string
  title: boolean
  configDir: string | null
  settingSources: string[] | null
  plugins: string[]
  mcpServers: string[]
  additionalDirectories: string[]
  memoryFromAdditionalDirectories: boolean
  /** Top-level keys of the `settings` object. */
  settingsKeys: string[]
  /** Names (sorted, never values) of the env the run was given. */
  envNames: string[]
}

/** Decision 80: settings and MCP configs are files now. Their top-level names are read for the record; values never are. */
function fileObject(path: unknown): Record<string, unknown> | undefined {
  if (typeof path !== 'string') return undefined
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}

export function describeStart(options: Options): Omit<StartedSetup, 'sessionId'> {
  const settings = typeof options.settings === 'string' ? fileObject(options.settings) : options.settings
  const mcpFile = fileObject(options.extraArgs?.['mcp-config'])?.['mcpServers']
  const mcpNames = typeof mcpFile === 'object' && mcpFile !== null ? Object.keys(mcpFile) : []
  return {
    title: options.maxTurns === 1 && Array.isArray(options.tools) && options.tools.length === 0,
    configDir: options.env?.['CLAUDE_CONFIG_DIR'] ?? null,
    settingSources: options.settingSources ? [...options.settingSources] : null,
    plugins: (options.plugins ?? []).map((p) => p.path),
    mcpServers: [...Object.keys(options.mcpServers ?? {}), ...mcpNames],
    additionalDirectories: [...(options.additionalDirectories ?? [])],
    memoryFromAdditionalDirectories: options.env?.['CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD'] === '1',
    settingsKeys: typeof settings === 'object' && settings !== null ? Object.keys(settings) : [],
    envNames: Object.keys(options.env ?? {}).sort()
  }
}

export interface DevFakeSdk extends SdkClient {
  readonly started: StartedSetup[]
  /** Slice 17c: the panel calls the runs received (`reconnectMcpServer:<name>`, `stopTask:<id>`, `getContextUsage:<detail>`, `mcpServerStatus`), also in the debug log. */
  readonly calls: string[]
}

export function createDevFakeSdk(options: DevFakeSdkOptions = {}): DevFakeSdk {
  const stepMs = options.stepMs ?? (Number(process.env['DOZER_FAKE_STEP_MS']) || 250)
  let counter = 0
  const started: StartedSetup[] = []
  const calls: string[] = []
  return {
    started,
    calls,
    start: (params) => {
      const entry: StartedSetup = { sessionId: params.options.sessionId ?? params.options.resume ?? '', ...describeStart(params.options) }
      started.push(entry)
      log('debug', 'fake-sdk', 'run started', { ...entry })
      return startRun(params, stepMs, () => ++counter, calls)
    }
  }
}

function startRun({ prompt, options }: SdkStartParams, stepMs: number, nextId: () => number, calls: string[]): SdkQueryHandle {
  const sessionId = options.sessionId ?? options.resume ?? randomUUID()
  const isTitleRequest = options.maxTurns === 1 && Array.isArray(options.tools) && options.tools.length === 0
  let closed = false
  let turn: AbortController | null = null
  // Slice 12: the live mode and model, changed by setPermissionMode / setModel and used by the next turn.
  let mode: string = options.permissionMode ?? 'default'
  let model: string = options.model ?? 'claude-sonnet-5-5'
  // Slice 27: set when this run hit the (fake) usage limit; the 5-hour window then reads 100 %.
  let limited = false
  // Slice 17c: what the panel's calls see. The context grows with each turn and falls after a scripted compaction; `fake-broken` heals when reconnected; stopTask is passed to the running tree script.
  let contextTokens = FAKE_CONTEXT_START
  const reconnected = new Set<string>()
  const stopRequests: string[] = []
  const record = (call: string): void => {
    calls.push(call)
    log('debug', 'fake-sdk', 'panel call', { call })
  }

  async function* turns(): AsyncGenerator<SDKMessage> {
    let announced = false
    for await (const user of prompt) {
      if (closed) return
      if (!announced) {
        yield systemInit(sessionId, { model: options.model ?? 'fake-model' })
        announced = true
      }
      const controller = new AbortController()
      turn = controller
      contextTokens += isTitleRequest ? 0 : FAKE_CONTEXT_STEP
      try {
        const blocks = isTitleRequest ? [] : describeBlocks(user)
        if (blocks.length > 0) log('debug', 'fake-sdk', 'user message received', { sessionId, blocks })
        yield* isTitleRequest ? titleTurn(promptText(user)) : scriptTurn(promptText(user), controller.signal, blocks)
        // Slice 150 (rule 11): the suggestion comes after the turn's result, as the real CLI sends it; the capture is passed as is.
        const suggested = isTitleRequest || options.promptSuggestions !== true ? null : /\bsuggest next: ([^\n]{1,600})/i.exec(promptText(user))
        if (suggested) yield promptSuggestion(sessionId, suggested[1] as string)
      } finally {
        turn = null
      }
    }
  }

  async function* titleTurn(text: string): AsyncGenerator<SDKMessage> {
    const first = /First message:\n([\s\S]*?)\n\nFirst reply:/.exec(text)?.[1] ?? text
    const words = first.replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 0).slice(0, 3)
    yield assistantText(sessionId, `Fake ${words.join(' ') || 'conversation'}`, undefined, model)
    yield resultSuccess(sessionId)
  }

  async function* streamed(text: string, signal: AbortSignal): AsyncGenerator<SDKMessage> {
    const messageId = `msg_fake_${nextId()}`
    yield messageStart(sessionId, messageId)
    for (const piece of chunks(text)) {
      if (signal.aborted) return
      await sleep(stepMs, signal)
      yield textDelta(sessionId, piece)
    }
    yield assistantText(sessionId, text, messageId, model)
  }

  async function* interrupted(): AsyncGenerator<SDKMessage> {
    yield resultError(sessionId, ['Interrupted by the user'])
  }

  /** Slice 17c smoke: a nested pair of `Agent` cards, four tasks (A, B under A, C with a lost parent, D with no card), 200 lines, a 20 s wait, then the end of all four. */
  async function* subagentTree(signal: AbortSignal): AsyncGenerator<SDKMessage> {
    const ids = ['task-A', 'task-B', 'task-C', 'task-D']
    yield assistantToolUse(sessionId, 't-outer', 'Agent', { description: 'Outer agent', subagent_type: 'outer', prompt: 'outer' }, model)
    yield taskStarted(sessionId, { task_id: 'task-A', run_id: 'run-A', description: 'Outer agent', tool_use_id: 't-outer', subagent_type: 'outer', spawn_depth: 1, is_backgrounded: true })
    yield assistantToolUse(sessionId, 't-inner', 'Agent', { description: 'Inner agent', subagent_type: 'inner', prompt: 'inner' }, model, 't-outer')
    yield taskStarted(sessionId, { task_id: 'task-B', run_id: 'run-B', description: 'Inner agent', parent_task_id: 'task-A', tool_use_id: 't-inner', subagent_type: 'inner', spawn_depth: 2, is_backgrounded: false })
    yield taskProgress(sessionId, {
      task_id: 'task-B',
      run_id: 'run-B',
      description: 'Inner agent',
      tool_use_id: 't-inner',
      usage: { total_tokens: 12600, tool_uses: 1, duration_ms: 900 },
      last_tool_name: 'Bash',
      summary: 'halfway'
    })
    yield taskStarted(sessionId, { task_id: 'task-C', run_id: 'run-C', description: 'Orphan task', parent_task_id: 'gone', task_type: 'local_bash' })
    yield taskStarted(sessionId, { task_id: 'task-D', run_id: 'run-D', description: 'Task whose card is not in the chat', tool_use_id: 't-missing', subagent_type: 'general-purpose' })
    yield assistantText(sessionId, Array.from({ length: 200 }, (_, i) => `Line ${i + 1} of the fake reply`).join('\n\n'), undefined, model)
    const stopped = new Set<string>()
    for (let waited = 0; waited < 20_000 && !signal.aborted; waited += 100) {
      await sleep(100, signal)
      for (const stopId of stopRequests.splice(0)) {
        stopped.add(stopId)
        yield taskNotification(sessionId, { task_id: stopId, run_id: `run-${stopId.slice(-1)}`, status: 'stopped' })
      }
    }
    for (const taskId of ids) {
      if (!stopped.has(taskId)) yield taskNotification(sessionId, { task_id: taskId, run_id: `run-${taskId.slice(-1)}`, status: 'completed', usage: { total_tokens: 20000, tool_uses: 2, duration_ms: 20000 } })
    }
    if (signal.aborted) return yield* interrupted()
    yield resultSuccess(sessionId)
  }

  /** The frame as a forwarded subagent sends it: the same message with `parent_tool_use_id` set to its `Agent` tool_use id. */
  const inside = (message: SDKMessage, parent: string): SDKMessage => ({ ...(message as unknown as Record<string, unknown>), parent_tool_use_id: parent }) as unknown as SDKMessage

  /**
   * Slice 34b smoke: an `Agent` card `t-text` whose subagent talks (`forwardSubagentText`). The streamed "Working on it" has its own message id, so it
   * stays beside the final message here (the real CLI sent no subagent deltas in the probe, docs/SDK-FACTS.md "Observed in slice 34").
   */
  async function* subagentText(signal: AbortSignal): AsyncGenerator<SDKMessage> {
    yield assistantToolUse(sessionId, 't-text', 'Agent', { description: 'Talkative agent', subagent_type: 'general-purpose', prompt: 'Say what you do' }, model)
    const streamId = `msg_fake_${nextId()}`
    yield inside(messageStart(sessionId, streamId), 't-text')
    for (const piece of chunks('Working on it')) {
      await sleep(stepMs, signal)
      yield inside(textDelta(sessionId, piece), 't-text')
    }
    const finalId = `msg_fake_${nextId()}`
    yield {
      type: 'assistant',
      session_id: sessionId,
      uuid: randomUUID(),
      parent_tool_use_id: 't-text',
      message: {
        id: finalId,
        role: 'assistant',
        model,
        content: [
          { type: 'thinking', thinking: 'Fake subagent thinking: look, then answer.' },
          { type: 'text', text: 'Subagent final text (fake)' }
        ]
      }
    } as unknown as SDKMessage
    yield assistantToolUse(sessionId, 't-text-bash', 'Bash', { command: 'echo hi', description: 'Say hi' }, model, 't-text')
    yield inside(toolResult(sessionId, 't-text-bash', 'hi'), 't-text')
    yield toolResult(sessionId, 't-text', 'The subagent is done (fake).')
    if (signal.aborted) return yield* interrupted()
    yield* streamed('The subagent finished (fake).', signal)
    yield resultSuccess(sessionId)
  }

  async function* scriptTurn(text: string, signal: AbortSignal, blocks: string[] = []): AsyncGenerator<SDKMessage> {
    const lower = text.toLowerCase()
    const canUseTool = options.canUseTool
    const ask = async (toolName: string, input: Record<string, unknown>, toolUseID: string, destination: 'session' | 'localSettings' = 'session'): Promise<PermissionResult | null> =>
      canUseTool
        ? canUseTool(toolName, input, {
            signal,
            toolUseID,
            suggestions: [{ type: 'addRules', rules: [{ toolName }], behavior: 'allow', destination }]
          } as Parameters<NonNullable<Options['canUseTool']>>[2])
        : null

    // Slice 186b (smoke): `show endpoint` answers with what this process was given for a local model account: the address and the model, never the token.
    if (/\bshow endpoint\b/i.test(text)) {
      const env = options.env ?? {}
      yield* streamed(`Endpoint ${env['ANTHROPIC_BASE_URL'] ?? 'none'} model ${options.model ?? 'none'} suggestions ${options.promptSuggestions === true ? 'on' : 'off'}.`, signal)
      yield resultSuccess(sessionId)
      return
    }

    // Slice 211 (B5.6): `memory note <title>|<text>`, `memory log <text>` and `memory file <name>` call the memory tools of this run; the reply is the tool's answer. First match wins.
    const memoryCalls: Array<{ pattern: RegExp; tool: string; input: (m: RegExpExecArray) => Record<string, unknown> }> = [
      { pattern: /(?:^|\n)[ \t]*memory note ([^|\n]+)\|([^\n]+)/i, tool: 'save_note', input: (m) => ({ title: (m[1] as string).trim(), text: (m[2] as string).trim() }) },
      { pattern: /(?:^|\n)[ \t]*memory log ([^\n]+)/i, tool: 'add_log', input: (m) => ({ text: (m[1] as string).trim() }) },
      { pattern: /(?:^|\n)[ \t]*memory file ([^\n]+)/i, tool: 'file_inbox_item', input: (m) => ({ name: (m[1] as string).trim() }) }
    ]
    for (const call of memoryCalls) {
      const match = call.pattern.exec(text)
      if (!match) continue
      const handler = memoryHandlersOf(options.mcpServers?.[MEMORY_SERVER])?.[call.tool]
      if (!handler) {
        yield* streamed('No memory tools in this session (fake).', signal)
        yield resultSuccess(sessionId)
        return
      }
      const input = call.input(match)
      const toolUseId = `toolu_fake_${nextId()}`
      yield assistantToolUse(sessionId, toolUseId, `mcp__${MEMORY_SERVER}__${call.tool}`, input, model)
      const out = await handler(input)
      yield toolResult(sessionId, toolUseId, out.text, out.isError)
      if (signal.aborted) return yield* interrupted()
      yield* streamed(out.text, signal)
      yield resultSuccess(sessionId)
      return
    }
    // Slice 212 (B11): `operator me|spaces|add <path>|drop <path>|always <path>|start <path>|<title>|<prompt>|schedule <name>|<cron>|<prompt>|rename <name>` call the tools of the operator's own server; the reply is the tool's answer. First match wins.
    const word = (value: string | undefined): string => (value ?? '').trim()
    // Slice 258g: `<path> on <computer>` names a space of another computer.
    const spaceOn = (value: string | undefined): { space: string; computer?: string } => {
      const there = /^(.+?) on (.+)$/.exec(word(value))
      return there ? { space: there[1]!, computer: there[2]! } : { space: word(value) }
    }
    const operatorCalls: Array<{ pattern: RegExp; tool: ReachToolName; input: (m: RegExpExecArray) => Record<string, unknown> }> = [
      { pattern: /(?:^|\n)[ \t]*operator me\b/i, tool: 'get_operator', input: () => ({}) },
      { pattern: /(?:^|\n)[ \t]*operator spaces\b/i, tool: 'list_my_spaces', input: () => ({}) },
      { pattern: /(?:^|\n)[ \t]*operator add ([^\n]+)/i, tool: 'add_space', input: (m) => spaceOn(m[1]) },
      { pattern: /(?:^|\n)[ \t]*operator drop ([^\n]+)/i, tool: 'remove_space', input: (m) => spaceOn(m[1]) },
      { pattern: /(?:^|\n)[ \t]*operator always ([^\n]+)/i, tool: 'set_always_allow', input: (m) => ({ ...spaceOn(m[1]), on: true }) },
      { pattern: /(?:^|\n)[ \t]*operator start ([^|\n]+)\|([^|\n]+)\|([^\n]+)/i, tool: 'start_in_space', input: (m) => ({ ...spaceOn(m[1]), title: word(m[2]), prompt: word(m[3]) }) },
      { pattern: /(?:^|\n)[ \t]*operator schedule ([^|\n]+)\|([^|\n]+)\|([^\n]+)/i, tool: 'schedule_prompt', input: (m) => ({ name: word(m[1]), cron: word(m[2]), prompt: word(m[3]) }) },
      { pattern: /(?:^|\n)[ \t]*operator rename ([^\n]+)/i, tool: 'rename_operator', input: (m) => ({ name: word(m[1]) }) }
    ]
    for (const call of operatorCalls) {
      const match = call.pattern.exec(text)
      if (!match) continue
      const handler = reachHandlersOf(options.mcpServers?.[OPERATOR_SERVER])?.[call.tool]
      if (!handler) {
        yield* streamed('No operator tools in this session (fake).', signal)
        yield resultSuccess(sessionId)
        return
      }
      const input = call.input(match)
      const toolUseId = `toolu_fake_${nextId()}`
      yield assistantToolUse(sessionId, toolUseId, `mcp__${OPERATOR_SERVER}__${call.tool}`, input, model)
      const out = await handler(input, signal)
      yield toolResult(sessionId, toolUseId, out.text, out.isError)
      if (signal.aborted) return yield* interrupted()
      yield* streamed(out.text, signal)
      yield resultSuccess(sessionId)
      return
    }
    // Slice 152d (D10): the Assistant's tools, one per turn, first match in this order. Before every other word, so `assistant schedule <path>|...|<prompt>` is not read as the link tools' `schedule` or `report`.
    const assistantCalls: Array<{ pattern: RegExp; tool: number; run: (h: NonNullable<ReturnType<typeof assistantHandlersOf>>, m: RegExpExecArray, signal: AbortSignal) => Promise<{ text: string; isError: boolean }>; input: (m: RegExpExecArray) => Record<string, unknown> }> = [
      { pattern: /\bassistant spaces(?: on ([^\n]+))?/i, tool: 0, input: (m) => (m[1] ? { computer: m[1].trim() } : {}), run: (h, m, signal) => h.listSpaces(m[1]?.trim(), signal) },
      { pattern: /\bassistant profiles\b/i, tool: 1, input: () => ({}), run: (h) => h.listProfiles() },
      { pattern: /\bassistant schedules\b/i, tool: 4, input: () => ({}), run: (h) => h.listSchedules() },
      {
        pattern: /\bassistant start ([^|\n]+)\|([^|\n]+)\|([^\n]+)/i,
        tool: 2,
        input: (m) => ({ ...spaceOn(m[1]), title: (m[2] as string).trim(), prompt: (m[3] as string).trim() }),
        run: (h, m, signal) => h.start({ ...spaceOn(m[1]), title: (m[2] as string).trim(), prompt: (m[3] as string).trim() }, signal)
      },
      {
        pattern: /\bassistant schedule ([^|\n]+)\|([^|\n]+)\|([^|\n]+)\|([^\n]+)/i,
        tool: 3,
        input: (m) => ({ space: (m[1] as string).trim(), name: (m[2] as string).trim(), cron: (m[3] as string).trim(), prompt: (m[4] as string).trim() }),
        run: (h, m, signal) => h.schedule({ space: (m[1] as string).trim(), name: (m[2] as string).trim(), cron: (m[3] as string).trim(), prompt: (m[4] as string).trim() }, signal)
      },
      { pattern: /\bassistant pause (\S+)/i, tool: 5, input: (m) => ({ id: m[1], paused: true }), run: (h, m, signal) => h.update({ id: m[1], paused: true }, signal) },
      { pattern: /\bassistant resume (\S+)/i, tool: 5, input: (m) => ({ id: m[1], paused: false }), run: (h, m, signal) => h.update({ id: m[1], paused: false }, signal) }
    ]
    for (const call of assistantCalls) {
      const match = call.pattern.exec(text)
      if (!match) continue
      const handlers = assistantHandlersOf(options.mcpServers?.[ASSISTANT_SERVER])
      if (!handlers) {
        yield* streamed('No assistant tools in this session (fake).', signal)
        yield resultSuccess(sessionId)
        return
      }
      const toolUseId = `toolu_fake_${nextId()}`
      yield assistantToolUse(sessionId, toolUseId, ASSISTANT_ACTION_TOOLS[call.tool] as string, call.input(match), model)
      const out = await call.run(handlers, match, signal)
      yield toolResult(sessionId, toolUseId, out.text, out.isError)
      if (signal.aborted) return yield* interrupted()
      yield* streamed(out.text, signal)
      yield resultSuccess(sessionId)
      return
    }
    // Slice 152b (B10): `help search <text>`, `help read <page>` or `help read <page>|<section>`, `help new` or `help new <X.Y.Z>` call the guide tools of this run.
    const helpCall = /\bhelp (search|read|new)\b[ \t]*([^\n]*)/i.exec(text)
    if (helpCall) {
      const handlers = helpHandlersOf(options.mcpServers?.[HELP_SERVER])
      if (!handlers) {
        yield* streamed('No help tools in this session (fake).', signal)
        yield resultSuccess(sessionId)
        return
      }
      const verb = (helpCall[1] as string).toLowerCase()
      const arg = (helpCall[2] as string).trim()
      const [page = '', section] = arg.split('|').map((part) => part.trim())
      const call =
        verb === 'search'
          ? { tool: HELP_TOOLS[0], input: { query: arg }, run: () => handlers.search({ query: arg }) }
          : verb === 'read'
            ? { tool: HELP_TOOLS[1], input: { page, ...(section !== undefined ? { section } : {}) }, run: () => handlers.read({ page, ...(section !== undefined ? { section } : {}) }) }
            : { tool: HELP_TOOLS[2], input: arg === '' ? {} : { sinceVersion: arg }, run: () => handlers.whatsNew(arg === '' ? {} : { sinceVersion: arg }) }
      const toolUseId = `toolu_fake_${nextId()}`
      yield assistantToolUse(sessionId, toolUseId, call.tool, call.input, model)
      const out = call.run()
      yield toolResult(sessionId, toolUseId, out.text, out.isError)
      if (signal.aborted) return yield* interrupted()
      yield* streamed(out.text, signal)
      yield resultSuccess(sessionId)
      return
    }
    // Slice 48: the link tools. `read id <uuid>` builds the link from a bare id, so the text carries no link and gives no grant.
    const linkCall = /\b(read link|read id|wait link|say link) (\S+)/i.exec(text)
    if (linkCall) {
      const verb = (linkCall[1] as string).toLowerCase()
      const arg = linkCall[2] as string
      const link = verb === 'read id' ? sessionLinkOf(arg) : arg
      if (verb === 'say link') {
        yield* streamed(`Have a look at ${link} when you can.`, signal)
        yield resultSuccess(sessionId)
        return
      }
      const handlers = linkHandlersOf(options.mcpServers?.[LINK_SERVER])
      if (!handlers) {
        yield* streamed('This run has no link tools (fake).', signal)
        yield resultSuccess(sessionId)
        return
      }
      const toolUseId = `toolu_fake_${nextId()}`
      const reading = verb !== 'wait link'
      yield assistantToolUse(sessionId, toolUseId, LINK_TOOLS[reading ? 0 : 1], { link }, model)
      const out = await (reading ? handlers.read({ link }) : handlers.wait({ link }, signal))
      yield toolResult(sessionId, toolUseId, out.text, out.isError)
      if (signal.aborted) return yield* interrupted()
      yield* streamed('Done with the link (fake).', signal)
      yield resultSuccess(sessionId)
      return
    }
    // Slice 232 (B5): a line starting with `done <link>` calls mark_session_done.
    const doneCall = /(?:^|\n)[ \t]*done (dozer:\/\/session\/\S+)/i.exec(text)
    if (doneCall) {
      const handler = linkHandlersOf(options.mcpServers?.[LINK_SERVER])?.markDone
      if (!handler) {
        yield* streamed('This run cannot mark sessions done (fake).', signal)
        yield resultSuccess(sessionId)
        return
      }
      const input = { link: doneCall[1] as string }
      const toolUseId = `toolu_fake_${nextId()}`
      yield assistantToolUse(sessionId, toolUseId, DONE_TOOL, input, model)
      const out = await handler(input, signal)
      yield toolResult(sessionId, toolUseId, out.text, out.isError)
      if (signal.aborted) return yield* interrupted()
      yield* streamed(out.text, signal)
      yield resultSuccess(sessionId)
      return
    }
    // Slice 175 (B7b): `link <space>|<title>|<prompt>` calls the start tool with that space (a linked session), `list spaces` the list_spaces tool.
    const spaceStart = /(?:^|\n)[ \t]*link ([^|\n]+)\|([^|\n]{1,80})\|([^\n]+)/i.exec(text)
    const spacesCall = spaceStart ? null : /\blist spaces\b/i.exec(text)
    if (spaceStart || spacesCall) {
      const handlers = linkHandlersOf(options.mcpServers?.[LINK_SERVER])
      const handler = spaceStart ? handlers?.start : handlers?.listSpaces
      if (!handler) {
        yield* streamed('This run cannot start linked sessions (fake).', signal)
        yield resultSuccess(sessionId)
        return
      }
      const toolUseId = `toolu_fake_${nextId()}`
      const input = spaceStart ? { title: (spaceStart[2] as string).trim(), prompt: (spaceStart[3] as string).trim(), space: (spaceStart[1] as string).trim() } : {}
      yield assistantToolUse(sessionId, toolUseId, spaceStart ? NEST_TOOL : (SPACE_TOOLS[0] as string), input, model)
      const out = await (spaceStart ? handlers!.start!(input, signal) : handlers!.listSpaces!())
      yield toolResult(sessionId, toolUseId, out.text, out.isError)
      if (signal.aborted) return yield* interrupted()
      yield* streamed(spaceStart ? 'Done with the linked session (fake).' : 'Done with the spaces (fake).', signal)
      yield resultSuccess(sessionId)
      return
    }
    // Slice 62: `nest <title>|<prompt>` calls the start tool of this run, which raises the card and starts the child.
    // Slice 262b (B5.9): `nestp <profile>|<title>|<prompt>` does the same on a named profile.
    const profileCall = /(?:^|\n)[ \t]*nestp ([^|\n]+)\|([^|\n]{1,80})\|([^\n]+)/i.exec(text)
    const nestCall = profileCall ? null : /\bnest ([^|\n]{1,80})\|([^\n]+)/i.exec(text)
    if (profileCall || nestCall) {
      const input = profileCall
        ? { title: (profileCall[2] as string).trim(), prompt: (profileCall[3] as string).trim(), profile: (profileCall[1] as string).trim() }
        : { title: (nestCall![1] as string).trim(), prompt: (nestCall![2] as string).trim() }
      const handlers = linkHandlersOf(options.mcpServers?.[LINK_SERVER])
      if (!handlers?.start) {
        yield* streamed('This run cannot start nested sessions (fake).', signal)
        yield resultSuccess(sessionId)
        return
      }
      const toolUseId = `toolu_fake_${nextId()}`
      yield assistantToolUse(sessionId, toolUseId, NEST_TOOL, input, model)
      const out = await handlers.start(input, signal)
      yield toolResult(sessionId, toolUseId, out.text, out.isError)
      if (signal.aborted) return yield* interrupted()
      yield* streamed('Done with the nested session (fake).', signal)
      yield resultSuccess(sessionId)
      return
    }
    // Slice 121 (B12): `tell <link>|<message>` calls the send tool and `list sessions` the list tool of this run.
    const tellCall = /\btell (dozer:\/\/session\/\S+)\|([^\n]+)/i.exec(text)
    const listCall = tellCall ? null : /\blist sessions\b/i.exec(text)
    if (tellCall || listCall) {
      const handlers = linkHandlersOf(options.mcpServers?.[LINK_SERVER])
      const handler = tellCall ? handlers?.send : handlers?.list
      if (!handler) {
        yield* streamed('This run cannot message sessions (fake).', signal)
        yield resultSuccess(sessionId)
        return
      }
      const toolUseId = `toolu_fake_${nextId()}`
      const input = tellCall ? { link: tellCall[1] as string, message: (tellCall[2] as string).trim() } : {}
      yield assistantToolUse(sessionId, toolUseId, MESSAGE_TOOLS[tellCall ? 0 : 1], input, model)
      const out = await (tellCall ? handlers!.send!(input, signal) : handlers!.list!())
      yield toolResult(sessionId, toolUseId, out.text, out.isError)
      if (signal.aborted) return yield* interrupted()
      yield* streamed(tellCall ? 'Done with the message (fake).' : 'Done with the list (fake).', signal)
      yield resultSuccess(sessionId)
      return
    }
    // Slice 88b (B10): the schedule tools, in the order `reschedule`, `schedule`, `report`; a turn runs only the first that matches.
    const scheduleCalls: Array<{ pattern: RegExp; tool: string; handler: 'update' | 'schedule' | 'report'; input: (m: RegExpExecArray) => Record<string, unknown> }> = [
      { pattern: /\breschedule ([^\n]+)/i, tool: UPDATE_SCHEDULE_TOOL, handler: 'update', input: (m) => ({ cron: (m[1] as string).trim() }) },
      {
        pattern: /\bschedule ([^|\n]{1,60})\|([^|\n]+)\|([^\n]+)/i,
        tool: SCHEDULE_TOOL,
        handler: 'schedule',
        input: (m) => ({ name: (m[1] as string).trim(), cron: (m[2] as string).trim(), prompt: (m[3] as string).trim() })
      },
      {
        pattern: /\breport (news|quiet)(?:\|([^\n]+))?/i,
        tool: REPORT_RUN_TOOL,
        handler: 'report',
        input: (m) => ({ news: (m[1] as string).toLowerCase() === 'news', ...(m[2] !== undefined ? { summary: m[2].trim() } : {}) })
      }
    ]
    for (const call of scheduleCalls) {
      const match = call.pattern.exec(text)
      if (!match) continue
      const handlers = linkHandlersOf(options.mcpServers?.[LINK_SERVER])
      const handler = handlers?.[call.handler] as ((input: unknown, signal?: AbortSignal) => Promise<{ text: string; isError: boolean }>) | undefined
      if (!handler) {
        yield* streamed('No such tool here.', signal)
        yield resultSuccess(sessionId)
        return
      }
      const input = call.input(match)
      const toolUseId = `toolu_fake_${nextId()}`
      yield assistantToolUse(sessionId, toolUseId, call.tool, input, model)
      const out = await handler(input, signal)
      yield toolResult(sessionId, toolUseId, out.text, out.isError)
      if (signal.aborted) return yield* interrupted()
      yield* streamed(out.isError ? 'The schedule tool refused (fake).' : 'Done with the schedule tool (fake).', signal)
      yield resultSuccess(sessionId)
      return
    }
    // Slice 138 (B5, P21): `browser call <tool> <json>` calls any handler by name, so no later slice edits this file for a new tool.
    const toolCall = /\bbrowser call (\w+)(?: (\{.*\}))?\s*$/is.exec(text)
    if (toolCall) {
      const handlers = browserHandlersOf(options.mcpServers?.[BROWSER_SERVER])
      const name = toolCall[1] as string
      let input: unknown
      let reply = ''
      if (!handlers) reply = 'This run has no browser tools (fake).'
      else if (!Object.hasOwn(handlers, name)) reply = 'Unknown browser tool (fake).'
      else {
        try {
          input = JSON.parse(toolCall[2] ?? '{}')
        } catch {
          reply = 'Bad JSON (fake).'
        }
      }
      if (reply !== '') {
        yield* streamed(reply, signal)
        yield resultSuccess(sessionId)
        return
      }
      const toolUseId = `toolu_fake_${nextId()}`
      yield assistantToolUse(sessionId, toolUseId, browserToolName(name), input as Record<string, unknown>, model)
      const out = await (handlers as Record<string, (input: unknown) => Promise<{ text: string; isError?: boolean }>>)[name]!(input)
      yield toolResult(sessionId, toolUseId, out.text, out.isError)
      if (signal.aborted) return yield* interrupted()
      yield* streamed('Called (fake).', signal)
      yield resultSuccess(sessionId)
      return
    }
    // Slice 112 (B5.8): `browse <address>` navigates and reads the page, `browser click <x> <y>` clicks. The fake calls a handler directly, so an action tool raises no card here.
    const browseCall = /\bbrowse (\S+)/i.exec(text)
    const clickCall = /\bbrowser click (\d+) (\d+)/i.exec(text)
    if (browseCall || clickCall) {
      const handlers = browserHandlersOf(options.mcpServers?.[BROWSER_SERVER])
      if (!handlers) {
        yield* streamed('This run has no browser tools (fake).', signal)
        yield resultSuccess(sessionId)
        return
      }
      const steps: Array<{ tool: keyof typeof handlers; input: Record<string, unknown> }> = browseCall
        ? [{ tool: 'navigate', input: { url: browseCall[1] as string } }, { tool: 'read_page', input: {} }]
        : [{ tool: 'click', input: { x: Number(clickCall![1]), y: Number(clickCall![2]) } }]
      for (const step of steps) {
        const toolUseId = `toolu_fake_${nextId()}`
        yield assistantToolUse(sessionId, toolUseId, browserToolName(step.tool), step.input, model)
        const out = await handlers[step.tool](step.input)
        yield toolResult(sessionId, toolUseId, out.text, out.isError)
        if (signal.aborted) return yield* interrupted()
      }
      yield* streamed(browseCall ? 'Browsed (fake).' : 'Clicked (fake).', signal)
      yield resultSuccess(sessionId)
      return
    }
    if (lower.includes('usage limit')) {
      limited = true
      yield rateLimitEvent(sessionId, { status: 'rejected', rateLimitType: 'five_hour', resetsAt: Math.floor(Date.now() / 1000) + 2 * 3600 })
      yield assistantText(sessionId, "You've hit your limit (fake).", undefined, model)
      yield resultError(sessionId, ['Usage limit reached (fake)'])
      return
    }
    if (lower.includes('auth')) {
      yield assistantText(sessionId, FAKE_AUTH_FAILURE_TEXT, undefined, model)
      yield resultError(sessionId, [FAKE_AUTH_FAILURE_TEXT])
      return
    }
    if (lower.includes('fail')) {
      yield* streamed('Something is about to go wrong, on purpose.', signal)
      yield resultError(sessionId, [FAKE_FAILURE_TEXT])
      return
    }
    if (mode === 'plan' || lower.includes('plan')) {
      yield* streamed('I looked around and wrote down a plan.', signal)
      const toolUseId = `toolu_fake_${nextId()}`
      const input = { plan: FAKE_PLAN_TEXT }
      yield assistantToolUse(sessionId, toolUseId, 'ExitPlanMode', input, model)
      const decision = await ask('ExitPlanMode', input, toolUseId)
      if (signal.aborted) return yield* interrupted()
      if (decision?.behavior === 'allow') {
        // The real CLI leaves plan mode itself and says so with a system/status message.
        mode = 'default'
        yield statusMessage(sessionId, mode)
        yield toolResult(sessionId, toolUseId, 'User has approved your plan. You can now start coding.')
        yield* streamed('Plan approved (fake): nothing was written.', signal)
      } else {
        yield toolResult(sessionId, toolUseId, decision?.behavior === 'deny' ? decision.message : 'The plan was not approved.', true)
        yield* streamed('Understood, I will keep planning.', signal)
      }
      yield resultSuccess(sessionId)
      return
    }
    // Slice 201: an action the CLI's Auto mode cannot safety-check (a local model account): no suggestions, the CLI's reason and `autoModeUnchecked` in Auto only.
    if (lower.includes('unchecked')) {
      yield* streamed('I will run a script.', signal)
      const toolUseId = `toolu_fake_${nextId()}`
      const input = { command: 'sh proof.sh', description: 'Run a script' }
      yield assistantToolUse(sessionId, toolUseId, 'Bash', input, model)
      const decision = canUseTool
        ? await canUseTool('Bash', input, {
            signal,
            toolUseID: toolUseId,
            decisionReason: "Auto mode can't check actions in this session, so this one needs your approval",
            ...(mode === 'auto' ? { autoModeUnchecked: true } : {})
          } as Parameters<NonNullable<Options['canUseTool']>>[2])
        : null
      if (signal.aborted) return yield* interrupted()
      if (decision?.behavior === 'allow') {
        yield toolResult(sessionId, toolUseId, 'PROOF')
        yield* streamed('Ran the script (fake output, nothing was run).', signal)
      } else {
        yield toolResult(sessionId, toolUseId, 'The user declined this tool call.', true)
        yield* streamed('Understood, I did not run it.', signal)
      }
      yield resultSuccess(sessionId)
      return
    }
    // Slice 111 (B13): a connector tool whose only suggestion is `localSettings`, the shape that hid the "Allow for this session" bug.
    if (lower.includes('connector')) {
      yield* streamed('I will search the fake docs connector.', signal)
      const toolUseId = `toolu_fake_${nextId()}`
      const input = { query: 'dozer' }
      yield assistantToolUse(sessionId, toolUseId, 'mcp__fake_docs__search', input, model)
      const decision = await ask('mcp__fake_docs__search', input, toolUseId, 'localSettings')
      if (signal.aborted) return yield* interrupted()
      if (decision?.behavior === 'allow') {
        yield toolResult(sessionId, toolUseId, '3 fake results')
        yield* streamed('Found 3 results (fake).', signal)
      } else {
        yield toolResult(sessionId, toolUseId, 'The user declined this tool call.', true)
        yield* streamed('Understood, I did not run it.', signal)
      }
      yield resultSuccess(sessionId)
      return
    }
    if (lower.includes('permission')) {
      yield* streamed('I will list the files in this folder.', signal)
      const toolUseId = `toolu_fake_${nextId()}`
      const input = { command: 'ls', description: 'List the files in the project folder' }
      yield assistantToolUse(sessionId, toolUseId, 'Bash', input, model)
      const decision = await ask('Bash', input, toolUseId)
      if (signal.aborted) return yield* interrupted()
      if (decision?.behavior === 'allow') {
        yield toolResult(sessionId, toolUseId, 'README.md\npackage.json\nsrc')
        yield* streamed('Listed 3 entries (fake output, nothing was run).', signal)
      } else {
        yield toolResult(sessionId, toolUseId, 'The user declined this tool call.', true)
        yield* streamed('Understood, I did not run it.', signal)
      }
      yield resultSuccess(sessionId)
      return
    }
    if (lower.includes('recommended question')) {
      yield* streamed('I have two questions before I continue.', signal)
      const toolUseId = `toolu_fake_${nextId()}`
      const flavour = 'Which flavour should the fake pick?'
      const toppings = 'Which toppings should the fake add?'
      const input = {
        questions: [
          {
            question: flavour,
            header: 'Flavour',
            multiSelect: false,
            options: [
              { label: 'Vanilla (Recommended)', description: 'Plain and safe' },
              { label: 'Chocolate', description: 'Richer, a little riskier' }
            ]
          },
          {
            question: toppings,
            header: 'Toppings',
            multiSelect: true,
            options: [
              { label: 'Nuts (Recommended)', description: 'Crunch' },
              { label: 'Sprinkles', description: 'Colour' },
              { label: 'Sauce (Recommended)', description: 'Sweet' }
            ]
          }
        ]
      }
      yield assistantToolUse(sessionId, toolUseId, 'AskUserQuestion', input, model)
      const decision = await ask('AskUserQuestion', input, toolUseId)
      if (signal.aborted) return yield* interrupted()
      const answers = decision?.behavior === 'allow' && isObject(decision.updatedInput?.['answers']) ? (decision.updatedInput['answers'] as Record<string, unknown>) : {}
      const pickedFlavour = typeof answers[flavour] === 'string' ? (answers[flavour] as string) : null
      const pickedToppings = typeof answers[toppings] === 'string' ? (answers[toppings] as string) : null
      const answered = pickedFlavour !== null && pickedToppings !== null
      yield toolResult(sessionId, toolUseId, answered ? `User answered: ${pickedFlavour}; ${pickedToppings}` : 'The user did not answer.', !answered)
      yield* streamed(answered ? `You picked **${pickedFlavour}** with **${pickedToppings}**.` : 'No answer, so I will skip it.', signal)
      yield resultSuccess(sessionId)
      return
    }
    if (lower.includes('question')) {
      yield* streamed('I have a question before I continue.', signal)
      const toolUseId = `toolu_fake_${nextId()}`
      const question = 'Which flavour should the fake pick?'
      const input = {
        questions: [
          {
            question,
            header: 'Flavour',
            options: [
              { label: 'Vanilla', description: 'Plain and safe' },
              { label: 'Chocolate', description: 'Richer, a little riskier' }
            ],
            multiSelect: false
          }
        ]
      }
      yield assistantToolUse(sessionId, toolUseId, 'AskUserQuestion', input, model)
      const decision = await ask('AskUserQuestion', input, toolUseId)
      if (signal.aborted) return yield* interrupted()
      const answers = decision?.behavior === 'allow' && isObject(decision.updatedInput?.['answers']) ? (decision.updatedInput['answers'] as Record<string, unknown>) : {}
      const picked = typeof answers[question] === 'string' ? (answers[question] as string) : null
      yield toolResult(sessionId, toolUseId, picked ? `User answered: ${picked}` : 'The user did not answer.', picked === null)
      yield* streamed(picked ? `You picked **${picked}**.` : 'No answer, so I will skip it.', signal)
      yield resultSuccess(sessionId)
      return
    }

    if (lower.includes('subagent tree')) {
      yield* subagentTree(signal)
      return
    }
    if (lower.includes('subagent text')) {
      yield* subagentText(signal)
      return
    }
    if (lower.includes('compact')) {
      yield* streamed('Compacting the conversation (fake).', signal)
      const before = contextTokens
      contextTokens = Math.round(before / 8)
      yield compactBoundary(sessionId, before, contextTokens)
      yield resultSuccess(sessionId)
      return
    }
    if (lower.includes('read file')) {
      const toolUseId = `toolu_fake_${nextId()}`
      yield assistantToolUse(sessionId, toolUseId, 'Read', { file_path: `${options.cwd ?? '.'}/package.json` }, model)
      yield toolResult(sessionId, toolUseId, '{ "name": "fake" }')
      yield* streamed('Read the file (fake).', signal)
      yield resultSuccess(sessionId)
      return
    }

    if (lower.includes('outside paths')) {
      const cwd = options.cwd ?? '.'
      yield* streamed(
        [
          `Folder: \`${cwd}-outside/\``,
          `Index: [README](file://${encodeURI(`${cwd}-outside/README.md`)}#L2)`,
          `Spaced: [notes](file://${encodeURI(`${cwd}-outside/sub dir/notes.md`)})`,
          `In project: \`${cwd}/docs/\``
        ].join('\n\n'),
        signal
      )
      yield resultSuccess(sessionId)
      return
    }

    if (lower.includes('script')) {
      const fence = '```'
      yield* streamed(
        [
          'Here are some commands to run (fake):',
          '',
          fence + 'bash',
          'echo dozer-run-ok "$DOZER_SESSION" && pwd && echo "cfg=$CLAUDE_CONFIG_DIR"',
          fence,
          '',
          fence + 'console',
          '$ echo console-ok',
          'console-ok',
          fence,
          '',
          fence + 'bash',
          'sleep 5',
          fence,
          '',
          fence + 'ts',
          'const answer = 42',
          fence
        ].join('\n'),
        signal
      )
      if (signal.aborted) return yield* interrupted()
      yield resultSuccess(sessionId)
      return
    }

    const said = text.replace(/\s+/g, ' ').trim().slice(0, 60)
    const received = blocks.length > 1 ? `\n\nReceived: ${blocks.join(', ')}` : ''
    yield* streamed(
      `Here is a **fake** reply from the Fake SDK.\n\nYou said: "${said}"${received}\n\n- No Claude process was started\n- Nothing was written to any config dir\n\n\`\`\`ts\nconst answer = 42\n\`\`\``,
      signal
    )
    if (signal.aborted) return yield* interrupted()
    yield resultSuccess(sessionId)
  }

  const messages = turns()
  return {
    messages,
    interrupt: async () => {
      turn?.abort()
    },
    setPermissionMode: async (next) => {
      mode = next
    },
    setModel: async (next) => {
      model = next ?? 'claude-sonnet-5-5'
    },
    supportedModels: async () => FAKE_MODELS.map((m) => ({ ...m })),
    supportedCommands: async () => FAKE_COMMANDS.map((c) => ({ ...c })),
    getContextUsage: async (opts) => {
      record(`getContextUsage:${opts?.detail ?? 'summary'}`)
      return fakeContextUsage(contextTokens, options.cwd ?? '.')
    },
    mcpServerStatus: async () => {
      record('mcpServerStatus')
      return fakeConnectors(reconnected)
    },
    reconnectMcpServer: async (name) => {
      record(`reconnectMcpServer:${name}`)
      reconnected.add(name)
    },
    stopTask: async (taskId) => {
      record(`stopTask:${taskId}`)
      stopRequests.push(taskId)
    },
    usage: async () => {
      const now = Date.now()
      const reset = (minutes: number) => new Date(now + minutes * 60_000).toISOString()
      return usageResponse({
        five_hour: { utilization: limited ? 100 : FAKE_USAGE.fiveHour, resets_at: reset(FAKE_USAGE.fiveHourResetMin) },
        seven_day: { utilization: FAKE_USAGE.sevenDay, resets_at: reset(FAKE_USAGE.weekResetMin) },
        model_scoped: [{ display_name: 'Fable', utilization: FAKE_USAGE.fable, resets_at: reset(FAKE_USAGE.weekResetMin) }]
      })
    },
    close: () => {
      closed = true
      turn?.abort()
    }
  }
}

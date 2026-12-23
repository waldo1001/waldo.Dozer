import type { Account, ChatEvent, CommandList, ConnectorView, ContextUsageView, PermissionAnswer, PermissionRequest, UsageWindow } from '../../../shared/contracts'
import { canTransition, type SessionEvent } from '../../../shared/sessionState'
import { usageLimitFrom, usageNoticeText } from '../../../shared/usageLimit'
import { stopCopilotClient } from '../../copilot/client'
import type { CopilotAccountClient } from '../../copilot/connection'
import { copilotCallTokens } from '../../brain/tokens'
import { log } from '../../platform/log'
import { copilotAnswer, copilotPolicy, isInside, outsidePaths, unhandledText } from './approvals'
import { linkInstruction } from '../codex/linkTools'
import { historyEvents } from './history'
import { copilotPictureDir, createCopilotPictures, type CopilotPictureSink } from './pictures'
import type { CopilotHost } from './host'
import { copilotLinkTools, LINK_TOOLS_OFF_NOTICE, type CopilotLinks } from './linkTools'
import { agentModeFor, type CopilotRunMode } from './modes'
import { copilotConnectorViews, copilotContextView, creditsOf, usageInfoOf, withTools, type CopilotContextInfo } from './panel'
import type { CopilotSetup } from './setup'
import { builtinNames, builtinRefusedText, copilotSkillRows, isDangerousCommand, looseSlashName, needsWindowText, oauthHintText, SKILLS_AFTER_FIRST_MESSAGE_COPILOT, slashOf } from './skills'
import { LINK_RESULT_CUT, LINK_TOOL_USE, translateCopilotEvent, type CopilotEvent } from './translate'
import { COPILOT_QUOTA_MIN_INTERVAL_MS, copilotWindows, isUnlimitedQuota } from './usage'

/**
 * Slice 74a, B3 to B5 (decisions 704 to 724, 774 to 788): one Copilot session's runtime client, its SDK session and its turns, beside the
 * Claude and Codex paths. The runner only talks to its `CopilotHost`; it never touches the live session or the repository. One client per
 * session (decision 5), started by the first message and again, resuming the session by id, by the first message after the client ended.
 */
export interface CopilotRunnerDeps {
  host: CopilotHost
  account: Account
  /** The auth's `openCopilotClient`, or the dev fake. */
  open: (account: Account) => CopilotAccountClient
  /** The session's project folder, or the chat folder: the root of what Copilot may touch by itself (B5.1). */
  folder: string
  /** The mode a turn runs as, read at send time and for every request. */
  run: () => CopilotRunMode
  now?: () => Date
  /**
   * Slice 82b (B3.1, P14): the setup of a session (MCP servers, shared instructions, skill folders), read once per client start. Optional so
   * a runner without a manager (tests) runs with the defaults: in-memory OAuth, no config discovery, nothing else.
   */
  setup?: () => CopilotSetup
  /** Slice 81a (B2.1): the plan windows of a quota check of the running session; the manager feeds the usage meter with them (decision 800). */
  onUsage?: (windows: UsageWindow[]) => void
  /** Slice 97 (B1.3): input plus output tokens of one model call (`assistant.usage`); the manager adds them to the session's count. */
  onTokenDelta?: (delta: number) => void
  /**
   * Slice 83a (B2.1): the link tools of this session (`read_session`, `wait_for_session` and, with `nest`, `start_session`). Optional so a runner
   * without a manager (tests) runs without tools and without the instruction sentence.
   */
  links?: CopilotLinks
  /**
   * Slice 85a (B4.3): `<DOZER_HOME>/pictures/<account id>`, where Dozer writes the pictures Copilot makes. Optional so a runner without a manager
   * (tests) shows a picture as `it could not be saved`.
   */
  picturesRoot?: string
  /** Slice 214a (B4.5): folders a read is allowed in without a card besides the skill roots: the memory folder of an operator. */
  extraReadRoots?: () => string[]
}

export interface CopilotRunner {
  /** Starts or resumes the session on demand, then `send` (idle) or a steering `send` (a turn runs). Never throws: a failure ends the turn. */
  send(prompt: string, attachments: unknown[], displayPrompt?: string): Promise<void>
  /** B4.4: `abort()` of the running turn; cards that wait are answered `reject`. The manager applies `interrupt` itself. */
  stop(): Promise<void>
  /**
   * Slice 74b (B8): the earlier conversation of a reopened session: a client, `resumeSession` with the stored id, `getEvents()`. The client and
   * the session stay for the next message. A failure leaves nothing open and answers the notice (the next send resumes again, B8.2).
   */
  openHistory(): Promise<ChatEvent[]>
  /** Slice 81a (B3.8): the last context report of the session, `live` while its SDK session exists; `null` before the first report of a run. */
  context(): ContextUsageView | null
  /** Slice 81a (B3.9): the session's MCP servers with their tools; `[]` while there is no SDK session; throws when they cannot be read. */
  connectors(): Promise<ConnectorView[]>
  /**
   * Slice 82b (B4.2): the skills Copilot reports as rows of the `/` menu; the note before the first message; kept per SDK session. A failure
   * answers `state: 'failed'` and is asked again next time.
   */
  skills(): Promise<CommandList>
  /** B4.9: ends the turn, the SDK session and the client. Safe twice; the next `send` starts a new client. */
  close(): Promise<void>
}

type Session = Awaited<ReturnType<CopilotAccountClient['createSession']>>
type SessionConfig = Parameters<CopilotAccountClient['createSession']>[0]
type Request = Record<string, unknown>

/** Slice 81a (B2.2): the quota check of a running session may take this long. */
export const QUOTA_CHECK_CAP_MS = 20_000
/** Slice 81a (B3.9): one panel call (`mcp.list`, and all the `mcp.listTools` together) may take this long. */
export const PANEL_MCP_CAP_MS = 10_000
export const MCP_UNREADABLE = 'The MCP servers could not be read right now.'

/** B4.4: `abort()` gets this long. */
export const ABORT_TIMEOUT_MS = 20_000
/** B4.9: closing may not hang on a runtime that does not answer. */
export const CLOSE_ABORT_TIMEOUT_MS = 3_000
/** Decision 702: the output of a running command goes out at most once per command in this window ... */
export const LIVE_OUTPUT_WINDOW_MS = 100
/** ... and only the last 64 KB of it is ever kept: in the buffer, in the log and over IPC. */
export const LIVE_OUTPUT_KEEP = 64 * 1024
export const STEER_REFUSED_NOTICE = 'Copilot could not take this message into the running turn; it runs when the turn ends.'
export const PROCESS_ENDED_NOTICE = 'The Copilot process ended before the turn finished.'
export const SKIPPED_ANSWER = 'The user skipped this question.'
export const KEEP_PLANNING = 'Keep planning.'
/** B5.3: a diff of a card is cut to 20,000 characters and says so; the arguments of a connector call to 2,000. */
const DIFF_CUT = 20_000
const ARGS_CUT = 2_000

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const str = (value: unknown): string => (typeof value === 'string' ? value : '')
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))
const first300 = (text: string): string => text.slice(0, 300)
const noDot = (text: string): string => text.replace(/\.+$/, '')
/** What the SDK says when its connection to the runtime is gone (it has no event for it, SDK 1.0.34). */
const CONNECTION_GONE = /connection (is )?(closed|lost|disposed)|disconnected|not connected|\bEPIPE\b|\bECONNRESET\b|process (has )?exited/i
const LIMIT_WORDS = /quota|rate_limit/i
const LOGIN_ERROR = /No GitHub OAuth token/i
const REJECT = { kind: 'reject' } as const
/** Slice 82b (B4.2, B4.3, B4.5): `skills.list`, the built-in `commands.list` and `commands.invoke` may each take this long. */
export const SLASH_CALL_CAP_MS = 20_000
/** Slice 82b (B4.5): a `text` result of a skill is cut to this many characters. */
const SLASH_TEXT_CUT = 20_000
const DEFAULT_SETUP: CopilotSetup = { session: { mcpOAuthTokenStorage: 'in-memory', enableConfigDiscovery: false }, skillRoots: [], notices: [] }

function withCap<T>(promise: Promise<T>, ms: number): Promise<T | 'cap'> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const capped = new Promise<'cap'>((resolve) => {
    timer = setTimeout(() => resolve('cap'), ms)
  })
  return Promise.race([promise, capped]).finally(() => clearTimeout(timer))
}

/** Slice 83a (B2.5): a JSON-RPC error answer (vscode-jsonrpc `ResponseError`, not exported by the SDK) carries a numeric `code`; a connection error does not. */
const isRpcError = (error: unknown): boolean => typeof error === 'object' && error !== null && typeof (error as { code?: unknown }).code === 'number'

const cutText = (text: string, limit: number): string => (text.length > limit ? `${text.slice(0, limit)}\n… (cut)` : text)

export function createCopilotRunner(deps: CopilotRunnerDeps): CopilotRunner {
  const { host, account } = deps
  const now = deps.now ?? ((): Date => new Date())
  /** Slice 85a (B4.2): the folder of this session's pictures; null while it has no Copilot session id (or the runner has no root). */
  const pictureDir = (): string | null => (deps.picturesRoot ? copilotPictureDir(deps.picturesRoot, host.summary().copilotSessionId) : null)
  const makePictures = (): CopilotPictureSink => createCopilotPictures({ dir: pictureDir, root: deps.picturesRoot ?? '', now })
  let pictures: CopilotPictureSink | null = null

  let client: CopilotAccountClient | null = null
  let session: Session | null = null
  let unsubscribe: (() => void) | null = null
  /** The model and effort the SDK session runs with: what `setModel` has to change before a send. */
  let applied: { model: string | null; effort: string | null } = { model: null, effort: null }
  let busy = false
  let turnStartedAt = 0
  let turnErrors: string[] = []
  let authNoticed = false
  let limitNoticed = false
  /** Counts the Stops and closes the user asked for: a send that began before one does not go on. */
  let stops = 0
  /** Counts up on Stop, close and the end of the runtime: a card that is answered from now on answers `reject`. */
  let epoch = 0
  /** Stops whose aborted `session.idle` has not come yet: that idle ends nothing. */
  let abortsPending = 0
  const cancels = new Set<() => void>()
  /** Slice 81a (B3.6): the last context report and the last credit total of this runner; they outlive the SDK session. */
  let contextInfo: CopilotContextInfo | null = null
  let credits: number | null = null
  /** Slice 81a (B2.2): when the last quota check started (`now()` in ms), or null. */
  let lastQuotaAt: number | null = null
  let tail: Promise<void> = Promise.resolve()
  /** Slice 82b (B3.4): the setup the SDK session runs with, until `dropClient`/`runtimeEnded`; its `skillRoots` feed the read policy (B5). */
  let current: CopilotSetup | null = null
  /** Slice 82b (B4.2, B4.3): what `skills.list` and the built-in `commands.list` answered, kept per SDK session. */
  let skillsKept: CommandList | null = null
  let builtinsKept: Set<string> | null = null
  /** Slice 82b (B3.3): the servers whose login hint was already shown (once per server per runner). */
  const oauthNoticed = new Set<string>()
  /** Slice 82b (B4.5): a `commands.invoke` is in flight; a `user.message` meanwhile means the runtime started the turn itself. */
  let invoking = false
  let startedByRuntime = false
  let slashMessages = 0
  /** Slice 83a (B2.4, P13): ends the link calls in flight; aborted and replaced by Stop, close and the end of the runtime. */
  let callAbort = new AbortController()
  /** Slice 83a (B2.5, P4): the session got the notice that its link tools are off (once per runner). */
  let linksOffNoticed = false
  /** Slice 83a (B2.7): the `toolCallId`s of the link calls shown in the chat; their results are cut short. */
  const linkCalls = new Set<string>()

  /** What is open in the chat: text and reasoning that streamed without a completed message, tool uses without a result. */
  const openText = new Map<string, { type: 'text' | 'thinking'; text: string }>()
  const openTools = new Set<string>()
  /** Live output of the commands that run: what waits for the next window, what already went out (its tail), the window's timer. */
  const live = new Map<string, { pending: string; cut: boolean; kept: string; timer: ReturnType<typeof setTimeout> | undefined }>()

  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = tail.then(fn, fn)
    tail = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }

  const safeApply = (event: SessionEvent): void => {
    if (canTransition(host.summary().status, event)) host.apply(event)
  }

  const turnResult = (success: boolean, errors: string[], durationMs = 0): void =>
    host.turnResult({ type: 'turn_result', success, numTurns: 1, costUsd: 0, durationMs, errors, at: now().toISOString() })

  // ---- live output (decision 702) ----

  function flushLive(toolUseId: string): void {
    const state = live.get(toolUseId)
    if (!state) return
    if (state.timer !== undefined) clearTimeout(state.timer)
    state.timer = undefined
    if (state.pending === '') return
    const all = state.kept + state.pending
    const at = now().toISOString()
    if (state.cut || all.length > LIVE_OUTPUT_KEEP) {
      state.kept = all.slice(-LIVE_OUTPUT_KEEP)
      host.append({ type: 'tool_output_delta', toolUseId, text: state.kept, replace: true, at })
    } else {
      state.kept = all
      host.append({ type: 'tool_output_delta', toolUseId, text: state.pending, at })
    }
    state.pending = ''
    state.cut = false
  }

  function endLive(toolUseId: string): void {
    flushLive(toolUseId)
    live.delete(toolUseId)
  }

  function endAllLive(): void {
    for (const id of [...live.keys()]) endLive(id)
  }

  function bufferLive(toolUseId: string, text: string): void {
    let state = live.get(toolUseId)
    if (!state) {
      state = { pending: '', cut: false, kept: '', timer: undefined }
      live.set(toolUseId, state)
    }
    state.pending += text
    if (state.pending.length > LIVE_OUTPUT_KEEP) {
      state.pending = state.pending.slice(-LIVE_OUTPUT_KEEP)
      state.cut = true
    }
    if (state.timer === undefined) state.timer = setTimeout(() => flushLive(toolUseId), LIVE_OUTPUT_WINDOW_MS)
  }

  /** Every event of a turn goes through here, so what is open is known. */
  function emit(event: ChatEvent): void {
    if (event.type === 'text_delta' || event.type === 'thinking_delta') {
      const type = event.type === 'text_delta' ? 'text' : 'thinking'
      const open = openText.get(event.messageId)
      openText.set(event.messageId, { type, text: (open?.type === type ? open.text : '') + event.text })
    } else if (event.type === 'assistant_message') {
      openText.delete(event.messageId)
      for (const block of event.blocks) if (block.type === 'tool_use') openTools.add(block.id)
    } else if (event.type === 'tool_result') {
      if (!openTools.has(event.toolUseId)) return // a result of a tool that was closed (Stop) or never shown
      endLive(event.toolUseId) // what waited goes out first; nothing follows the result
      openTools.delete(event.toolUseId)
    } else if (event.type === 'tool_output_delta') {
      if (openTools.has(event.toolUseId)) bufferLive(event.toolUseId, event.text) // not shown, resulted or cut short: dropped (decision 702)
      return
    }
    host.append(event)
  }

  /**
   * A turn was cut short (Stop, the runtime ended, an abort): what is open would look as if it still runs. Text that streamed gets its message
   * with what arrived (the same message id replaces the deltas), a tool use without a result gets `Stopped.`.
   */
  function closeOpen(): void {
    endAllLive()
    const at = now().toISOString()
    const model = host.summary().model ?? ''
    for (const [messageId, open] of openText) {
      if (open.text !== '') host.append({ type: 'assistant_message', messageId, blocks: [{ type: open.type, text: open.text }], model, at })
    }
    for (const toolUseId of openTools) host.append({ type: 'tool_result', toolUseId, content: 'Stopped.', isError: true, at })
    openText.clear()
    openTools.clear()
  }

  // ---- requests (B5) ----

  /** The card of a request, or `'cancelled'` when Stop, close or the end of the runtime came first. */
  async function ask(request: Omit<PermissionRequest, 'id' | 'sessionId' | 'createdAt'>): Promise<PermissionAnswer | 'cancelled'> {
    const started = epoch
    let cancel: (() => void) | undefined
    const cancelled = new Promise<'cancelled'>((resolve) => {
      cancel = () => resolve('cancelled')
      cancels.add(cancel)
    })
    try {
      const answer = await Promise.race([host.requestPermission(request), cancelled])
      return epoch !== started ? 'cancelled' : answer
    } finally {
      if (cancel) cancels.delete(cancel)
    }
  }

  function cancelCards(): void {
    for (const cancel of [...cancels]) cancel()
    cancels.clear()
  }

  /** B5.3: what the card shows of a request, and the path that made it ask when that lies outside the folder. */
  function cardOf(request: Request): { input: Record<string, unknown>; blockedPath: string | null } {
    const kind = str(request['kind'])
    const offered = request['canOfferSessionApproval'] === true
    switch (kind) {
      case 'read': {
        const path = str(request['path'])
        return { input: { kind, path }, blockedPath: isInside(str(request['resolvedPath']) || path, deps.folder) ? null : path || null }
      }
      case 'write': {
        const fileName = str(request['fileName'])
        return { input: { kind, fileName, diff: cutText(str(request['diff']), DIFF_CUT), ...(offered ? { canOfferSession: true } : {}) }, blockedPath: isInside(str(request['resolvedPath']) || fileName, deps.folder) ? null : fileName || null }
      }
      case 'shell':
        return { input: { kind, command: str(request['fullCommandText']), ...(offered ? { canOfferSession: true } : {}) }, blockedPath: outsidePaths(request, deps.folder)[0] ?? null }
      case 'url':
        return { input: { kind, url: str(request['url']) }, blockedPath: null }
      default: {
        let args = ''
        try {
          args = JSON.stringify(request['args'] ?? null) ?? ''
        } catch {
          args = ''
        }
        return { input: { kind, serverName: str(request['serverName']), toolName: str(request['toolName']), args: cutText(args, ARGS_CUT) }, blockedPath: null }
      }
    }
  }

  async function onPermission(request: Request): Promise<Record<string, unknown>> {
    const kind = str(request['kind'])
    const policy = copilotPolicy(deps.run(), request, deps.folder, undefined, [...(current?.skillRoots ?? []), ...(deps.extraReadRoots?.() ?? [])], deps.links?.extra?.names ?? [])
    if (policy === 'allow') return { kind: 'approve-once' }
    if (typeof policy === 'object') {
      if (policy.deny === unhandledText(kind)) host.notice('info', policy.deny)
      return { kind: 'reject', feedback: policy.deny }
    }
    const { input, blockedPath } = cardOf(request)
    const answer = await ask({ toolName: 'CopilotRequest', input, hasSuggestions: false, blockedPath, decisionReason: str(request['intention']) || null })
    if (answer === 'cancelled') return { ...REJECT }
    if (answer.kind === 'stop') {
      void stopTurn(true)
      return { ...REJECT }
    }
    return copilotAnswer(answer, request)
  }

  async function onUserInput(request: Request): Promise<{ answer: string; wasFreeform: boolean }> {
    const question = str(request['question'])
    const choices = Array.isArray(request['choices']) ? (request['choices'] as unknown[]).filter((c): c is string => typeof c === 'string') : []
    const input = { questions: [{ question, header: 'Copilot asks', multiSelect: false, options: choices.map((label) => ({ label, description: '' })) }] }
    const answer = await ask({ toolName: 'AskUserQuestion', input, hasSuggestions: false, blockedPath: null, decisionReason: null })
    if (answer !== 'cancelled' && answer.kind === 'answer') {
      const given = isObject(answer.updatedInput['answers']) ? answer.updatedInput['answers'][question] : undefined
      if (typeof given === 'string' && given !== '') return { answer: given, wasFreeform: !choices.includes(given) }
    }
    return { answer: SKIPPED_ANSWER, wasFreeform: true }
  }

  async function onExitPlan(request: Request): Promise<Record<string, unknown>> {
    const plan = str(request['planContent']) || str(request['summary'])
    const answer = await ask({ toolName: 'ExitPlanMode', input: { plan }, hasSuggestions: false, blockedPath: null, decisionReason: null })
    if (answer === 'cancelled') return { approved: false, feedback: KEEP_PLANNING }
    if (answer.kind === 'allow_once' || answer.kind === 'allow_session') {
      host.update({ copilotMode: 'ask' }) // B5.6: the approved plan continues in `Ask before changes`
      return { approved: true, selectedAction: 'interactive' }
    }
    if (answer.kind === 'stop') void stopTurn(true)
    return { approved: false, feedback: answer.kind === 'deny' && answer.note ? answer.note : KEEP_PLANNING }
  }

  // ---- usage and panel data (slice 81a) ----

  /**
   * B2.2: asks `account.getQuota` on the session's own client and hands a window to `onUsage`. Not awaited by the turn; never throws; at most once
   * a minute. An unlimited answer, an empty list, an error and the cap do nothing.
   */
  function checkQuota(): void {
    const onUsage = deps.onUsage
    const c = client
    if (!onUsage || !c) return
    const at = now().getTime()
    if (lastQuotaAt !== null && at - lastQuotaAt < COPILOT_QUOTA_MIN_INTERVAL_MS) return
    lastQuotaAt = at
    void (async (): Promise<void> => {
      try {
        const answer = await withCap(Promise.resolve(c.rpc.account.getQuota({})), QUOTA_CHECK_CAP_MS)
        if (answer === 'cap' || isUnlimitedQuota(answer)) return
        const windows = copilotWindows(answer, now().getTime())
        if (windows.length > 0) onUsage(windows)
      } catch (error) {
        log('debug', 'copilot', 'quota check failed', { sessionId: host.summary().id, error: messageOf(error) })
      }
    })()
  }

  /** B3.6, B3.7: what the context bar and the credits line need, from the events before they are translated. */
  function readUsageEvent(event: { type: string; data?: unknown; timestamp?: string }): void {
    if (event.type === 'session.usage_info') {
      contextInfo = usageInfoOf(event.data, event.timestamp ?? now().toISOString()) ?? contextInfo
    } else if (event.type === 'session.usage_checkpoint') {
      credits = creditsOf(event.data) ?? credits
    } else if (event.type === 'assistant.usage') {
      const delta = copilotCallTokens(event.data) // slice 97 (B1.3)
      if (delta !== null) deps.onTokenDelta?.(delta)
    }
  }

  // ---- the client and its session ----

  /** B3.3 (P3): never a login, never a token, never an address opened; the hint is shown once per server. */
  async function onMcpAuth(request: Request): Promise<{ kind: 'cancelled' }> {
    const name = str(request['serverName'])
    if (!oauthNoticed.has(name)) {
      oauthNoticed.add(name)
      host.notice('info', oauthHintText(name))
    }
    return { kind: 'cancelled' }
  }

  /**
   * B3.1, P18: the setup first, then the runner's own fields, so a setup can never replace a handler; `enableConfigDiscovery: false` is sent
   * explicitly on create and on resume, and `trustWorkingDirectory` never (a cloned repo's `.mcp.json` and hooks stay unloaded).
   */
  function sessionConfig(setup: CopilotSetup, withLinks: boolean): SessionConfig {
    const summary = host.summary()
    const fromSetup: Record<string, unknown> = { ...setup.session }
    delete fromSetup['trustWorkingDirectory']
    const links = withLinks ? deps.links : undefined
    // Slice 83a (B2.2, P1, P3): the tools, and the instruction appended after the shared instructions of the setup (slice 82b), never replacing them.
    const instruction = links ? linkInstruction(links) : null
    const base = setup.session.systemMessage?.content
    return {
      ...fromSetup,
      ...(links ? { tools: copilotLinkTools(links, () => callAbort.signal) } : {}),
      ...(instruction !== null ? { systemMessage: { mode: 'append', content: base ? `${base}\n\n${instruction}` : instruction } } : {}),
      workingDirectory: deps.folder,
      streaming: true,
      imageGeneration: { enabled: true, saveToDisk: false }, // slice 85a (B4.1, P1): the SDK leaves it off without this; not persisted, so create and every resume send it. saveToDisk false (decision 963): Dozer keeps its own copy, the runtime saves none and adds no `saved_to` line
      ...(summary.model ? { model: summary.model } : {}),
      ...(summary.effort ? { reasoningEffort: summary.effort } : {}),
      onPermissionRequest: (request: unknown) => onPermission(isObject(request) ? request : {}),
      onUserInputRequest: (request: unknown) => onUserInput(isObject(request) ? request : {}),
      onExitPlanModeRequest: (request: unknown) => onExitPlan(isObject(request) ? request : {}),
      onMcpAuthRequest: (request: unknown) => onMcpAuth(isObject(request) ? request : {}),
      mcpOAuthTokenStorage: 'in-memory',
      enableConfigDiscovery: false
    } as unknown as SessionConfig
  }

  async function dropClient(): Promise<void> {
    const c = client
    client = null
    session = null
    current = null
    skillsKept = null
    builtinsKept = null
    unsubscribe?.()
    unsubscribe = null
    if (c) await stopCopilotClient(c)
  }

  /** B1.3, B3.2, B8.1: the client starts with the first message; the SDK session is created, or resumed when its id is stored. */
  async function ensureSession(): Promise<Session> {
    if (session) return session
    const setup = deps.setup ? deps.setup() : DEFAULT_SETUP // B3.1: once per client, before the client opens; a throw fails the start
    const opened = deps.open(account)
    client = opened
    let created: Session
    let toolsOff = false
    try {
      await opened.start()
      const stored = host.summary().copilotSessionId
      const open = (config: SessionConfig): Promise<Session> => (stored ? opened.resumeSession(stored, config as never) : opened.createSession(config))
      try {
        created = await open(sessionConfig(setup, true))
      } catch (error) {
        // Slice 83a (B2.5, P4): a JSON-RPC error answer to the call with the tools: once more without them, on the same client. Any other error is thrown.
        if (!deps.links || !isRpcError(error)) throw error
        log('warn', 'copilot', 'the link tools were refused', { sessionId: host.summary().id, error: messageOf(error) })
        created = await open(sessionConfig(setup, false))
        toolsOff = true
      }
    } catch (error) {
      await dropClient()
      throw error
    }
    session = created
    current = setup
    skillsKept = null
    builtinsKept = null
    abortsPending = 0
    const summary = host.summary()
    applied = { model: summary.model ?? null, effort: summary.effort ?? null }
    unsubscribe = created.on(((event: CopilotEvent) => {
      if (session === created) onEvent(event)
    }) as never)
    if (summary.copilotSessionId !== created.sessionId) host.update({ copilotSessionId: created.sessionId }) // stored before the first send
    for (const notice of setup.notices) host.notice(notice.level, notice.text) // B3.2: once per client start, after the session exists
    if (toolsOff && !linksOffNoticed) {
      linksOffNoticed = true
      host.notice('warn', LINK_TOOLS_OFF_NOTICE) // slice 83a (B2.5): at most once per runner
    }
    checkQuota() // slice 81a (B2.3): once for a new SDK session
    return created
  }

  /** B3.3: a model or effort changed since the last send is applied first. Never fails the send. */
  async function applyModel(s: Session): Promise<void> {
    const { model, effort } = host.summary()
    if (!model || (model === applied.model && (effort ?? null) === applied.effort)) return
    try {
      await s.setModel(model, effort ? ({ reasoningEffort: effort } as never) : undefined)
      applied = { model, effort: effort ?? null }
    } catch (error) {
      log('warn', 'copilot', 'setModel failed', { sessionId: host.summary().id, error: messageOf(error) })
    }
  }

  // ---- events ----

  function onIdle(data: Request): void {
    if (data['aborted'] === true) {
      if (abortsPending > 0) {
        abortsPending -= 1 // B4.4: the idle of our own Stop appends nothing
        return
      }
      if (busy) {
        busy = false // nobody pressed Stop: Copilot cut the turn short, so it is over
        closeOpen()
        safeApply('interrupt')
      }
      return
    }
    if (!busy) return
    busy = false
    checkQuota() // slice 81a (B2.3): once at every idle that ends a turn
    endAllLive()
    openText.clear()
    openTools.clear()
    const durationMs = Math.max(0, now().getTime() - turnStartedAt)
    if (turnErrors.length === 0) {
      if (host.summary().usageLimit) host.update({ usageLimit: null }) // decision 90
      turnResult(true, [], durationMs)
    } else {
      turnResult(false, turnErrors, durationMs)
    }
  }

  /** B4.5, B4.6: a login error, a limit, or any other error. The turn ends at its `session.idle`. */
  function onError(data: Request): void {
    const message = str(data['message'])
    if (LOGIN_ERROR.test(message) || data['statusCode'] === 401) {
      if (authNoticed) return
      authNoticed = true
      const text = `The Copilot login of ${account.label} is no longer valid. Log in again on the account's screen.`
      host.notice('error', text)
      host.authFailed()
      turnErrors.push(text)
      return
    }
    if (LIMIT_WORDS.test(str(data['errorType'])) || LIMIT_WORDS.test(str(data['errorCode']))) {
      turnErrors.push(message)
      if (limitNoticed) return
      limitNoticed = true
      const at = now()
      const limit = usageLimitFrom({ rateLimitType: 'copilot' }, at)
      host.update({ usageLimit: limit })
      host.notice('warn', usageNoticeText(limit, at))
      return
    }
    turnErrors.push(message)
    host.notice('error', `Copilot: ${first300(message)}`)
  }

  /** Slice 83a (B2.7): a link call's result stays at 2,000 characters (the read itself is long); every other tool result is as translated. */
  function cutLinkResult(chat: ChatEvent): ChatEvent {
    if (chat.type === 'assistant_message') {
      for (const block of chat.blocks) if (block.type === 'tool_use' && block.name === LINK_TOOL_USE) linkCalls.add(block.id)
    } else if (chat.type === 'tool_result' && linkCalls.has(chat.toolUseId)) {
      linkCalls.delete(chat.toolUseId)
      return chat.content.length > LINK_RESULT_CUT ? { ...chat, content: chat.content.slice(0, LINK_RESULT_CUT) } : chat
    }
    return chat
  }

  /** Slice 83a (B2.4): the link calls in flight end; a call that comes later gets a fresh signal. */
  function abortCalls(): void {
    const ended = callAbort
    callAbort = new AbortController()
    ended.abort()
  }

  function onEvent(event: CopilotEvent): void {
    if (invoking && event.type === 'user.message') startedByRuntime = true // slice 82b (B4.5)
    readUsageEvent(event) // slice 81a (B3.6): before `translateCopilotEvent`, which drops these types
    // Slice 85a (B4.2): the picture sink sees every event first; its pictures and notices come before what the event itself gives (never any bytes).
    pictures ??= makePictures()
    for (const chat of pictures.observe(event, now().toISOString())) emit(chat)
    const data = isObject(event.data) ? event.data : {}
    switch (event.type) {
      case 'session.idle':
        onIdle(data)
        return
      case 'session.error':
        onError(data)
        return
      case 'session.title_changed':
        if (str(data['title']) !== '') host.setTitle(str(data['title']))
        return
      case 'tool.execution_partial_result':
        return // deprecated by the SDK: a merged snapshot of what `tool.shell_output` already sent piece by piece (P1)
      default:
        for (const chat of translateCopilotEvent(event, { model: host.summary().model ?? null, now, ...(deps.links?.extra ? { extraNames: deps.links.extra.names } : {}) })) emit(cutLinkResult(chat))
    }
  }

  // ---- turns ----

  /** B4.8: the runtime is gone. The turn will not finish; the next send starts a new client and resumes. */
  function runtimeEnded(): void {
    const wasBusy = busy || ['working', 'waiting'].includes(host.summary().status)
    busy = false
    epoch += 1
    cancelCards()
    abortCalls()
    closeOpen()
    abortsPending = 0
    const c = client
    client = null
    session = null
    current = null
    skillsKept = null
    builtinsKept = null
    unsubscribe?.()
    unsubscribe = null
    if (c) void stopCopilotClient(c)
    safeApply('process_exited')
    if (wasBusy) host.notice('error', PROCESS_ENDED_NOTICE)
  }

  async function startFailed(error: unknown): Promise<void> {
    const message = noDot(first300(messageOf(error)))
    host.notice('error', `Copilot could not start: ${message}.`)
    turnResult(false, [`Copilot could not start: ${message}`])
  }

  function turnStartFailed(error: unknown): void {
    const message = first300(messageOf(error))
    host.notice('error', `Copilot: ${message}`)
    turnResult(false, [message])
  }

  // ---- skills and slash messages (slice 82b, B4) ----

  /** B4.2: the rows of `skills.list`, kept per SDK session; a failure or the cap is `failed` and not kept. */
  async function listSkills(s: Session): Promise<CommandList> {
    if (skillsKept && session === s) return skillsKept
    try {
      const data: unknown = await withCap(Promise.resolve(s.rpc.skills.list()), SLASH_CALL_CAP_MS)
      if (data === 'cap') throw new Error('skills.list did not answer')
      const list: CommandList = { state: 'ready', commands: copilotSkillRows(data, current?.skillRoots ?? []) }
      if (session === s) skillsKept = list
      return list
    } catch (error) {
      log('debug', 'copilot', 'skills unavailable', { sessionId: host.summary().id, error: messageOf(error) })
      return { state: 'failed', commands: [] }
    }
  }

  /** B4.3: the names of Copilot's built-in commands, kept per SDK session; null when they cannot be read (asked again next time). */
  async function listBuiltins(s: Session): Promise<Set<string> | null> {
    if (builtinsKept && session === s) return builtinsKept
    try {
      const data: unknown = await withCap(Promise.resolve(s.rpc.commands.list({ includeBuiltins: true, includeSkills: false, includeClientCommands: false })), SLASH_CALL_CAP_MS)
      if (data === 'cap') throw new Error('commands.list did not answer')
      const names = builtinNames(data)
      if (session === s) builtinsKept = names
      return names
    } catch (error) {
      log('debug', 'copilot', 'built-in commands unavailable', { sessionId: host.summary().id, error: messageOf(error) })
      return null
    }
  }

  type Route = { kind: 'skill'; name: string } | { kind: 'builtin' } | { kind: 'plain' }

  /**
   * B4.5: what a slash message is. The fixed deny set is refused at once, whatever the lists say and even when a skill carries the name. Else the
   * built-in list must be known: a built-in name (or alias) is refused, an unreadable list refuses every slash name (safe side). Only a known list,
   * a skill row and a strictly written `/name` run `commands.invoke`; anything else is plain text.
   */
  async function classify(s: Session, name: string, strict: boolean): Promise<Route> {
    if (isDangerousCommand(name)) return { kind: 'builtin' }
    const lower = name.toLowerCase()
    const [list, builtins] = await Promise.all([listSkills(s), listBuiltins(s)])
    if (!builtins || builtins.has(lower)) return { kind: 'builtin' }
    const row = strict ? list.commands.find((r) => r.name.toLowerCase() === lower) : undefined
    return row ? { kind: 'skill', name: row.name } : { kind: 'plain' }
  }

  /** A turn that ends without a `session.idle` (nothing was sent): the slash paths of B4.5. */
  function endLocalTurn(success: boolean, errors: string[]): void {
    busy = false
    turnResult(success, errors, Math.max(0, now().getTime() - turnStartedAt))
  }

  function beginTurn(): void {
    busy = true
    turnStartedAt = now().getTime()
    turnErrors = []
    authNoticed = false
    limitNoticed = false
  }

  /**
   * B4.5: `commands.invoke` of a listed skill on an idle session, the turn already begun. true: the turn is handled (sent, ended, started by the
   * runtime, stopped or the runtime ended); false: send the typed text as plain text.
   */
  async function invokeSkill(s: Session, name: string, input: string, typed: string, extra: Record<string, unknown>, under: number): Promise<boolean> {
    startedByRuntime = false
    invoking = true
    let result: unknown
    try {
      result = await withCap(Promise.resolve(s.rpc.commands.invoke({ name, ...(input !== '' ? { input } : {}) })), SLASH_CALL_CAP_MS)
    } catch (error) {
      invoking = false
      if (stops !== under) return true
      if (CONNECTION_GONE.test(messageOf(error))) {
        busy = false
        runtimeEnded()
        return true
      }
      if (startedByRuntime) return true // the runtime already started the turn: the typed text is not sent again
      log('debug', 'copilot', 'invoke failed', { sessionId: host.summary().id, error: messageOf(error) })
      return false
    }
    invoking = false
    if (stops !== under) return true
    if (startedByRuntime) return true // the runtime started the turn by itself: nothing more is sent
    if (result === 'cap') {
      log('debug', 'copilot', 'invoke did not answer', { sessionId: host.summary().id })
      return false
    }
    const r = isObject(result) ? result : {}
    switch (str(r['kind'])) {
      case 'agent-prompt': {
        const prompt = str(r['prompt'])
        if (prompt === '') return false
        const notice = str(r['notice'])
        if (notice !== '') host.notice('info', `Copilot: ${first300(notice)}`)
        await sendTurn(s, { prompt, displayPrompt: str(r['displayPrompt']) || typed, ...extra, agentMode: agentModeFor(deps.run()) }, under) // the result's mode is ignored: Dozer' mode holds
        return true
      }
      case 'text': {
        const text = str(r['text'])
        emit({ type: 'assistant_message', messageId: `copilot-slash-${++slashMessages}`, blocks: [{ type: 'text', text: text.length > SLASH_TEXT_CUT ? `${text.slice(0, SLASH_TEXT_CUT)}\n... (cut)` : text }], model: host.summary().model ?? '', at: now().toISOString() })
        endLocalTurn(true, [])
        return true
      }
      case 'completed': {
        const message = str(r['message'])
        host.notice('info', message !== '' ? `Copilot: ${first300(message)}` : `Copilot ran /${name}.`)
        endLocalTurn(true, [])
        return true
      }
      default: {
        const text = needsWindowText(name)
        host.notice('info', text)
        endLocalTurn(false, [text])
        return true
      }
    }
  }

  /** The send of a turn that began: a failure ends it. */
  async function sendTurn(s: Session, message: Record<string, unknown>, under: number): Promise<void> {
    try {
      await s.send(message as never)
    } catch (error) {
      if (stops !== under) {
        log('info', 'copilot', 'send failed after Stop', { error: messageOf(error) })
        return
      }
      busy = false
      if (CONNECTION_GONE.test(messageOf(error))) return runtimeEnded()
      turnStartFailed(error)
    }
  }

  /** B3.3, B4.1, B4.2, B4.5. */
  async function deliver(s: Session, prompt: string, attachments: unknown[], under: number, displayPrompt?: string): Promise<void> {
    const extra = attachments.length > 0 ? { attachments } : {}
    const slash = slashOf(prompt)
    const named = slash?.name ?? looseSlashName(prompt) // `/logout.` is not a strict slash message, but it is looked at as `logout`
    const route: Route | null = named ? await classify(s, named, slash !== null) : null
    if (stops !== under) return
    if (named && route?.kind === 'builtin') {
      // P12: Copilot's own commands never run from Dozer (they can sign out, switch the user or allow everything).
      host.notice('info', builtinRefusedText(named))
      if (!busy) turnResult(true, []) // an idle session's turn ends without an error, the notice says why; a running turn goes on
      return
    }
    if (busy) {
      // A listed skill is steering text while a turn runs, never invoked (74 B4.1).
      try {
        await s.send({ prompt, ...extra, mode: 'immediate' } as never)
      } catch (error) {
        if (CONNECTION_GONE.test(messageOf(error))) return runtimeEnded()
        log('info', 'copilot', 'steer refused', { sessionId: host.summary().id, error: messageOf(error) })
        try {
          await s.send({ prompt, ...extra, mode: 'enqueue' } as never)
          host.notice('info', STEER_REFUSED_NOTICE)
        } catch (second) {
          if (CONNECTION_GONE.test(messageOf(second))) return runtimeEnded()
          host.notice('error', `Copilot: ${first300(messageOf(second))}`)
        }
      }
      return
    }
    await applyModel(s)
    if (stops !== under) return
    beginTurn()
    if (slash && route?.kind === 'skill' && (await invokeSkill(s, route.name, slash.input, prompt, extra, under))) return
    if (stops !== under) return
    // Slice 84a (B4.5): a continuation's first message sends the carried conversation as `prompt` and the user's text as `displayPrompt`.
    await sendTurn(s, { prompt, ...extra, ...(displayPrompt !== undefined ? { displayPrompt } : {}), agentMode: agentModeFor(deps.run()) }, under)
  }

  /** B4.4: Stop. `applyInterrupt` is for a Stop answered on a card: nobody else applies `interrupt` then. */
  async function stopTurn(applyInterrupt: boolean): Promise<void> {
    stops += 1
    epoch += 1
    cancelCards()
    abortCalls() // slice 83a (B2.4): a running wait ends with `Wait cancelled.`
    const s = session
    const wasBusy = busy
    busy = false
    closeOpen()
    if (wasBusy) {
      // What a Claude Stop shows: the turn line of an interrupted turn. It only appends; the manager applies `interrupt` itself.
      host.append({ type: 'turn_result', success: false, numTurns: 1, costUsd: 0, durationMs: 0, errors: ['Interrupted by the user'], at: now().toISOString() })
    }
    if (applyInterrupt) safeApply('interrupt')
    if (!s || !wasBusy) return
    abortsPending += 1
    try {
      const outcome = await withCap(s.abort(), ABORT_TIMEOUT_MS)
      if (outcome === 'cap') log('warn', 'copilot', 'abort did not answer', { sessionId: host.summary().id })
    } catch (error) {
      abortsPending = Math.max(0, abortsPending - 1)
      if (CONNECTION_GONE.test(messageOf(error))) runtimeEnded()
      else log('warn', 'copilot', 'abort failed', { sessionId: host.summary().id, error: messageOf(error) })
    }
  }

  return {
    send(prompt, attachments, displayPrompt) {
      const under = stops // Stop or Done pressed after this point ends this send before it starts a turn
      return serial(async () => {
        if (stops !== under) return
        let s: Session
        try {
          s = await ensureSession()
        } catch (error) {
          if (stops !== under) {
            log('info', 'copilot', 'start failed after Stop', { error: messageOf(error) })
            return
          }
          await startFailed(error)
          return
        }
        if (stops !== under) return
        await deliver(s, prompt, attachments, under, displayPrompt)
      })
    },

    stop() {
      return stopTurn(false)
    },

    openHistory() {
      const under = stops
      return serial(async (): Promise<ChatEvent[]> => {
        if (stops !== under || session || !host.summary().copilotSessionId) return [] // a session that never sent has nothing to read
        try {
          const s = await ensureSession()
          const events = await s.getEvents()
          if (stops !== under || session !== s) return []
          for (const stored of events as Array<{ type: string; data?: unknown; timestamp?: string }>) if (stored.type === 'session.usage_checkpoint') credits = creditsOf(stored.data) ?? credits // slice 81a (B3.7)
          return historyEvents(events as never, { model: host.summary().model ?? null, now, pictures: makePictures() })
        } catch (error) {
          if (stops !== under) return []
          await dropClient()
          return [{ type: 'notice', level: 'warning', text: `Copilot could not load this session: ${noDot(first300(messageOf(error)))}.`, at: now().toISOString() }]
        }
      })
    },

    async skills() {
      if (!session) return { state: 'ready', commands: [], note: SKILLS_AFTER_FIRST_MESSAGE_COPILOT }
      return listSkills(session)
    },

    context() {
      return copilotContextView(contextInfo, credits, session !== null)
    },

    async connectors() {
      const s = session
      if (!s) return []
      try {
        const list = await withCap(Promise.resolve(s.rpc.mcp.list()), PANEL_MCP_CAP_MS)
        if (list === 'cap') throw new Error('mcp.list did not answer')
        const rows = copilotConnectorViews(list)
        const names = new Map<string, string[]>()
        const tools = Promise.all(
          rows
            .filter((row) => row.state === 'connected')
            .map(async (row) => {
              try {
                const answer: unknown = await s.rpc.mcp.listTools({ serverName: row.name })
                const listed = isObject(answer) && Array.isArray(answer['tools']) ? answer['tools'] : []
                names.set(row.name, listed.flatMap((tool) => (isObject(tool) && typeof tool['name'] === 'string' ? [tool['name']] : [])))
              } catch (error) {
                log('debug', 'copilot', 'mcp tools unavailable', { sessionId: host.summary().id, server: row.name, error: messageOf(error) })
              }
            })
        )
        await withCap(tools, PANEL_MCP_CAP_MS) // a server that misses the cap keeps the tools that came in time
        return withTools(rows, new Map(names))
      } catch (error) {
        log('debug', 'copilot', 'mcp list unavailable', { sessionId: host.summary().id, error: messageOf(error) })
        throw new Error(MCP_UNREADABLE)
      }
    },

    async close() {
      stops += 1
      epoch += 1
      cancelCards()
      abortCalls() // slice 83a (B2.4)
      const s = session
      const wasBusy = busy
      busy = false
      if (wasBusy) closeOpen()
      if (s && wasBusy) {
        try {
          await withCap(s.abort(), CLOSE_ABORT_TIMEOUT_MS)
        } catch (error) {
          log('warn', 'copilot', 'abort on close failed', { error: messageOf(error) })
        }
      }
      if (s) {
        try {
          await s.disconnect()
        } catch (error) {
          log('warn', 'copilot', 'disconnect failed', { error: messageOf(error) })
        }
      }
      await dropClient()
    }
  }
}

import { join } from 'node:path'
import type { Account, ChatEvent, CommandList, ConnectorView, ContextUsageView, UsageWindow } from '../../../shared/contracts'
import { canTransition, type SessionEvent } from '../../../shared/sessionState'
import { usageLimitFrom, usageNoticeText } from '../../../shared/usageLimit'
import type { CodexConnection } from '../../codex/connection'
import { codexHandshake, createRpcPeer, RpcError, type RpcPeer } from '../../codex/rpc'
import { codexTokens } from '../../brain/tokens'
import { log } from '../../platform/log'
import { createServerRequestHandler } from './approvals'
import { HISTORY_TURNS, historyEvents } from './history'
import type { CodexHost } from './host'
import { linkInstruction, linkToolSpecs, type CodexLinks } from './linkTools'
import { connectorViews, contextView, tokenReport } from './panel'
import { createPictureIndex, pictureRecorder } from './pictures'
import { enabledSkills, skillInputs, skillRows, type SkillRef } from './skills'
import type { CodexSetup } from './setup'
import { paramsForMode, threadModeParams, type CodexRunMode } from './threadParams'
import { codexWindows, isUnlimited, mergeRateLimits } from './usage'
import { translateNotification, type FileUpdateChange, type Turn, type UserInput } from './translate'

/**
 * Slice 68a, B3 and B4 (decisions 675-695): one Codex session's app-server, its thread and its turns, beside the Claude path (P7). The runner
 * only talks to its `CodexHost`; it never touches the live session or the repository. One process per session (decision 631), started by the
 * first message and again, resuming the thread, by the first message after the process ended.
 */
export interface CodexRunnerDeps {
  host: CodexHost
  account: Account
  connect: (account: Account) => CodexConnection
  /** The app version, sent as `clientInfo.version`. */
  version: string
  now?: () => Date
  /** Slice 73a (B1, B2): what this session's process starts with (MCP servers, instructions, skill roots); read once when the process starts. Absent: nothing. */
  setup?: () => CodexSetup
  /** Slice 76a (B1.4): the usage windows of this account after every `account/rateLimits/updated`, merged into the last snapshot. */
  onUsage?: (windows: UsageWindow[]) => void
  /** Slice 97 (B1.3): the thread's cumulative input (cache excluded) plus output tokens after every `thread/tokenUsage/updated`; the manager takes the difference. */
  onTokens?: (cumulative: number) => void
  /** Slice 76a (B2.3): the MCP servers configured for this session, by where they come from; what `connectors()` lists before the thread exists. */
  configuredServers?: () => { profile: string[]; account: string[] }
  /** Slice 78a (B2, decision 821): the link tools of this session as dynamic tools of `thread/start`, and what answers their calls. Absent: none (a plain chat of a test, a manager without links). */
  links?: CodexLinks
  /** Slice 214a (B4.4): shown with `host.notice('info', ...)` once `thread/resume` has succeeded: the thread has none of Dozer's tools. Absent: none. */
  resumeNotice?: string
  /** The clock of the live-output windows (default: `setTimeout`); tests turn it by hand. */
  timers?: { set(fn: () => void, ms: number): unknown; clear(handle: unknown): void }
}

export interface CodexRunner {
  /** Starts or resumes the thread on demand, then `turn/start` (idle) or `turn/steer` (a turn runs). Never throws: a failure ends the turn. */
  send(input: UserInput[]): Promise<void>
  /** B4.4: `turn/interrupt` of the running turn; cards that wait are answered `cancel`. The manager applies `interrupt` itself. */
  stop(): Promise<void>
  /** 68b (B8): the earlier conversation of a reopened session. */
  openHistory(): Promise<ChatEvent[]>
  /** Slice 75a (B1.3): where Codex saved the picture of an item of this session (live or rebuilt from history), or undefined. */
  picturePath(itemId: string): string | undefined
  /** Slice 73a (B5): the skills Codex reports for the `/` menu. Never throws; before the process runs it answers a note. */
  skills(): Promise<CommandList>
  /** Slice 76a (B2.2): the context of the last turn, `null` before the first token report; kept (not live) after the process ended. */
  context(): ContextUsageView | null
  /** Slice 76a (B2.3): the MCP servers of this session; the configured ones as `not_started` while no thread runs. Rejects when Codex cannot answer. */
  connectors(): Promise<ConnectorView[]>
  /** B4.8: ends the process. Safe twice; the next `send` starts a new one. */
  close(): Promise<void>
}

/** What `thread/resume` answers, as far as it is read. */
interface ResumeAnswer {
  model?: string
  initialTurnsPage?: { data?: Turn[]; nextCursor?: string | null } | null
}

export const REQUEST_TIMEOUT_MS = 30_000
/** Slice 73a: `skills/extraRoots/set` and `skills/list` get this long. */
export const SKILLS_TIMEOUT_MS = 20_000
export const SKILLS_AFTER_FIRST_MESSAGE = 'Skills appear after the first message.'
interface SkillsListed {
  data: unknown
  refs: Array<SkillRef & { description: string }>
  failed: boolean
}
const EMPTY_SETUP: CodexSetup = { config: {}, developerInstructions: null, skillRoots: [], notices: [] }
/** Decision 703. */
export const COMMANDS_STILL_RUNNING_NOTICE = "Codex may still be running a command. Done stops the session's Codex process."
/** Decision 703: the whole clean-up of a Stop (interrupt, list pages, terminates) ends after this long; the session goes idle and the notice is shown. */
export const STOP_CLEANUP_MS = 10_000
/** Closing the session may not hang on a Codex that does not answer: the whole ending of its commands gets this long. */
export const CLOSE_TERMINATE_MS = 5_000
/** Decision 702: the output of a running command goes out at most once per command in this window ... */
export const LIVE_OUTPUT_WINDOW_MS = 100
/** ... and only the last 64 KB of it is ever kept: in the buffer, in the log and over IPC. */
export const LIVE_OUTPUT_KEEP = 64 * 1024
export const INTERRUPT_TIMEOUT_MS = 20_000
/** Slice 76a: `mcpServerStatus/list` gets this long (and at most `MCP_STATUS_PAGES` pages). */
export const MCP_STATUS_TIMEOUT_MS = 20_000
const MCP_STATUS_PAGES = 10
export const STEER_REFUSED_NOTICE = 'Codex could not take this message into the running turn; it is sent when the turn ends.'
/** Slice 78a (B2.4, decision 822). */
export const LINK_TOOLS_OFF_NOTICE = "Codex could not load Dozer' session tools; links from this session are off."
export const PROCESS_ENDED_NOTICE = 'The Codex process ended before the turn finished.'
/** Slice 233 (decision 2646): Dozer names the user as reviewer, so this only shows when Codex ignores that. */
export const AUTO_REVIEW_NOTICE = 'Codex decided an approval by itself instead of asking you. Tell the Dozer developers.'

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))
/** An `mcpToolCall` error that names a login. */
const AUTH_ERROR = /oauth|auth(?:entication|orization|orisation)?\b|log ?in\b|unauthori[sz]ed|\b401\b/i
const first300 = (text: string): string => text.slice(0, 300)

/** P21: `unauthorized`, or HTTP 401 inside one of the three connection infos. */
function isUnauthorized(info: unknown): boolean {
  if (info === 'unauthorized') return true
  if (!isObject(info)) return false
  for (const key of ['httpConnectionFailed', 'responseStreamConnectionFailed', 'responseStreamDisconnected']) {
    const detail = info[key]
    if (isObject(detail) && detail['httpStatusCode'] === 401) return true
  }
  return false
}

/** B4.2: the queued messages become one turn: their texts joined with a blank line, the other inputs (pictures) kept in order. */
function mergeInputs(batch: UserInput[][]): UserInput[] {
  const texts: string[] = []
  const rest: UserInput[] = []
  for (const input of batch) for (const item of input) item.type === 'text' ? texts.push(item.text) : rest.push(item)
  return [{ type: 'text', text: texts.join('\n\n'), text_elements: [] }, ...rest]
}

export function createCodexRunner(deps: CodexRunnerDeps): CodexRunner {
  const { host, account } = deps
  const now = deps.now ?? ((): Date => new Date())

  let connection: CodexConnection | null = null
  let peer: RpcPeer | null = null
  let threadReady = false
  let threadId: string | null = null
  let lastModel: string | null = null
  let activeTurnId: string | null = null
  /** Turns whose end was already reported (Stop, 401): their `turn/completed` appends nothing (B4.4). */
  const endedByUs = new Set<string>()
  /** Every turn that completed: a `turn/start` answer that arrives after its `turn/completed` must not make it active again. */
  const finished = new Set<string>()
  const authFailedTurns = new Set<string>()
  const usageNoticedTurns = new Set<string>()
  let queued: UserInput[][] = []
  /** What is open in the chat: text and reasoning that streamed without a completed item, tool uses without a result (closed when a turn is cut short). */
  const openText = new Map<string, { type: 'text' | 'thinking'; text: string }>()
  const openTools = new Set<string>()
  /** The process id of each running command Codex named at `item/started` (decision 703): what Stop terminates besides the background terminals. */
  const commandProcesses = new Map<string, string>()
  /**
   * The commands each running turn started: what a Stop of that turn terminates, and nothing else. A command stays here until its turn ends, also
   * after its item completed: Codex may complete the item while the process lives on as a background terminal. `done` commands are matched by
   * the list only; the others are also tried by process id.
   */
  const turnCommands = new Map<string, Map<string, { processId: string | null; done: boolean }>>()
  /** Live output of the commands that run: what waits for the next window, what already went out (its tail), the window's timer. */
  const live = new Map<string, { pending: string; cut: boolean; kept: string; timer: unknown }>()
  const timers = deps.timers ?? { set: (fn: () => void, ms: number): unknown => setTimeout(fn, ms), clear: (handle: unknown): void => clearTimeout(handle as ReturnType<typeof setTimeout>) }
  /** Every tool use shown so far: one announced again (a web search item completes with the query it started without) is not shown twice. */
  const shownTools = new Set<string>()
  /** Slice 73a: what the running process started with, the skills it listed (once per process) and the servers a login notice was shown for. */
  let setup: CodexSetup = EMPTY_SETUP
  let skillsListed: Promise<SkillsListed> | null = null
  const loginNoticed = new Set<string>()
  let epoch = 0
  /** Counts the Stops and closes the user asked for (not the drops of a failed start): a send that began before one does not go on. */
  let stops = 0
  /** The `stops` value a `turn/start` was sent under, while its answer is on its way; null otherwise. */
  let startingUnder: number | null = null
  let rateLimitResetsAt: number | undefined
  let autoReviewWarned = false // slice 233: one notice for the life of the runner
  /** Slice 76a: the merged rate-limit snapshot (sparse updates) and the last token report of this thread. */
  let rateLimits: unknown
  let tokens: { used: number; max: number; at: string } | null = null
  const fileChanges = new Map<string, FileUpdateChange[]>()
  /** Slice 75a (B1.3): the pictures of this session by item id, and what reads their files (the account's Codex home is the only place they may be). */
  const pictureIndex = createPictureIndex()
  const pictures = pictureRecorder(pictureIndex, account.configDir)
  let tail: Promise<void> = Promise.resolve()

  /** Slice 78a (B2): false once `thread/start` was refused with the tools; a call then is answered as unknown. */
  let linksOn = deps.links !== undefined
  /** Slice 78a (B2): a call that waits (`wait_for_session`, a start card) ends with Stop and with the process. */
  let callAbort = new AbortController()
  const endCalls = (): void => {
    callAbort.abort()
    callAbort = new AbortController()
  }

  const handleServerRequest = createServerRequestHandler({ host, fileChanges, epoch: () => epoch, links: () => (linksOn ? deps.links : undefined), callSignal: () => callAbort.signal })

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

  const modeOf = (): CodexRunMode => host.summary().codexMode ?? 'chat'

  /** Decision 702: sends what waited in the window. More than 64 KB in all is sent once, as its tail, with `replace`, so the log keeps one bounded event. */
  function flushLive(toolUseId: string): void {
    const state = live.get(toolUseId)
    if (!state) return
    if (state.timer !== undefined) timers.clear(state.timer)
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
      state.pending = state.pending.slice(-LIVE_OUTPUT_KEEP) // a burst bigger than the cap: only its tail is worth sending
      state.cut = true
    }
    if (state.timer === undefined) state.timer = timers.set(() => flushLive(toolUseId), LIVE_OUTPUT_WINDOW_MS)
  }

  /** Every event of a turn goes through here, so what is open is known. */
  function emit(event: ChatEvent): void {
    if (event.type === 'text_delta' || event.type === 'thinking_delta') {
      const type = event.type === 'text_delta' ? 'text' : 'thinking'
      const open = openText.get(event.messageId)
      openText.set(event.messageId, { type, text: (open?.type === type ? open.text : '') + event.text })
    } else if (event.type === 'assistant_message') {
      openText.delete(event.messageId)
      const uses = event.blocks.flatMap((block) => (block.type === 'tool_use' ? [block.id] : []))
      if (uses.length > 0 && uses.length === event.blocks.length && uses.every((id) => shownTools.has(id))) return
      for (const id of uses) {
        openTools.add(id)
        shownTools.add(id)
      }
    } else if (event.type === 'tool_result') {
      endLive(event.toolUseId) // what waited goes out first; nothing follows the result
      openTools.delete(event.toolUseId)
    } else if (event.type === 'tool_output_delta') {
      if (openTools.has(event.toolUseId)) bufferLive(event.toolUseId, event.text) // not shown, resulted or cut short: dropped (decision 702)
      return
    }
    host.append(event)
  }

  /**
   * A turn was cut short (Stop, the process ended, Codex failed or interrupted it): what is open would look as if it still runs. Text that
   * streamed gets its message with what arrived (the same message id replaces the deltas), a tool use without a result gets `Stopped.`.
   * What Codex still sends for this turn afterwards is dropped (see `onNotification`), so nothing is closed twice.
   */
  function closeOpen(): void {
    endAllLive() // the output so far is shown before the commands are closed
    const at = now().toISOString()
    const model = host.summary().model ?? lastModel ?? ''
    for (const [messageId, open] of openText) {
      if (open.text !== '') host.append({ type: 'assistant_message', messageId, blocks: [{ type: open.type, text: open.text }], model, at })
    }
    for (const toolUseId of openTools) host.append({ type: 'tool_result', toolUseId, content: 'Stopped.', isError: true, at })
    openText.clear()
    openTools.clear()
  }

  const turnResult = (success: boolean, errors: string[], durationMs = 0): void =>
    host.turnResult({ type: 'turn_result', success, numTurns: 1, costUsd: 0, durationMs, errors, at: now().toISOString() })

  // ---- the process ----

  async function dropProcess(): Promise<void> {
    closeOpen()
    epoch += 1
    endCalls()
    const c = connection
    connection = null
    peer = null
    threadReady = false
    skillsListed = null
    activeTurnId = null
    queued = []
    if (c) {
      try {
        await c.stop()
      } catch (error) {
        log('warn', 'codex', 'stopping the app-server failed', { error: messageOf(error) })
      }
    }
  }

  function onClosed(closedPeer: RpcPeer): void {
    if (peer !== closedPeer) return // closed on purpose
    connection = null
    peer = null
    threadReady = false
    skillsListed = null
    activeTurnId = null
    queued = []
    epoch += 1
    endCalls()
    closeOpen() // B4.7: the turn will not finish
    const before = host.summary().status
    safeApply('process_exited')
    if (before !== host.summary().status) host.notice('error', PROCESS_ENDED_NOTICE)
  }

  async function ensureConnected(): Promise<RpcPeer> {
    if (peer) return peer
    const opened = deps.connect(account)
    const p = createRpcPeer(opened.transport, { defaultTimeoutMs: REQUEST_TIMEOUT_MS })
    connection = opened
    peer = p
    threadReady = false
    p.onNotification((method, params) => {
      if (peer === p) onNotification(p, method, params)
    })
    p.onRequest((method, params) => handleServerRequest(method, params))
    void p.closed.then(() => onClosed(p))
    try {
      await codexHandshake(p, { version: deps.version, experimentalApi: true })
    } catch (error) {
      await dropProcess()
      throw error
    }
    await applySetup(p)
    return p
  }

  /**
   * Slice 73a, B2.1 and B2.3: the setup is read once per process; its notices come once, and the skill roots are handed over before the first thread.
   * A failure of the roots is a notice, never an end of the session.
   */
  async function applySetup(p: RpcPeer): Promise<void> {
    setup = deps.setup ? deps.setup() : EMPTY_SETUP
    for (const notice of setup.notices) host.notice(notice.level === 'warning' ? 'warn' : 'info', notice.text)
    if (setup.skillRoots.length === 0) return
    try {
      await p.request('skills/extraRoots/set', { extraRoots: setup.skillRoots }, { timeoutMs: SKILLS_TIMEOUT_MS })
    } catch (error) {
      log('warn', 'codex', 'setting the skill roots failed', { error: messageOf(error) })
      host.notice('warn', `Codex could not load your skills: ${first300(messageOf(error)).replace(/\.+$/, '')}.`)
    }
  }

  /** B2.2: `config` and `developerInstructions` go with `thread/start` and `thread/resume`; nothing is written to a file (decision 80). */
  function setupParams(extraInstruction?: string): Record<string, unknown> {
    const instructions = [setup.developerInstructions, extraInstruction ?? null].filter((text): text is string => text !== null && text !== '').join('\n\n')
    return {
      ...(Object.keys(setup.config).length > 0 ? { config: setup.config } : {}),
      ...(instructions !== '' ? { developerInstructions: instructions } : {})
    }
  }

  /** B3.2 and B8.1: `thread/start` for a new session, `thread/resume` for a stored thread. The row is stored before the first turn starts. */
  async function ensureThread(p: RpcPeer): Promise<void> {
    if (threadReady) return
    const summary = host.summary()
    if (summary.codexThreadId) {
      await resumeThread(p)
      return
    }
    const mode = modeOf()
    const common = { cwd: summary.projectPath, ...threadModeParams(mode) }
    const started = await startThread(p, common, summary.model)
    threadId = started.thread.id
    lastModel = typeof started.model === 'string' ? started.model : null
    host.update({ codexThreadId: threadId, model: summary.model ?? null })
    threadReady = true
  }

  /**
   * Slice 78a, B2.1 and B2.4 (decisions 821, 822): `thread/start` with the link tools as `dynamicTools` and their sentence in the instructions. When Codex
   * answers an error to it, the thread starts again without them and the user is told. [Not verified live: probe D-10 only saw the tools accepted.]
   */
  async function startThread(p: RpcPeer, common: Record<string, unknown>, model: string | null | undefined): Promise<{ thread: { id: string }; model?: string }> {
    const withModel = model ? { model } : {}
    const links = deps.links
    if (links) {
      linksOn = true
      try {
        return await p.request('thread/start', { ...common, ...setupParams(linkInstruction(links)), dynamicTools: linkToolSpecs(links), ...withModel })
      } catch (error) {
        if (!(error instanceof RpcError)) throw error
        log('warn', 'codex', 'thread/start with dynamic tools refused', { error: messageOf(error) })
      }
      linksOn = false
      const started = await p.request<{ thread: { id: string }; model?: string }>('thread/start', { ...common, ...setupParams(), ...withModel })
      host.notice('warn', LINK_TOOLS_OFF_NOTICE)
      return started
    }
    return p.request('thread/start', { ...common, ...setupParams(), ...withModel })
  }

  /** B8.1: `thread/resume` of the stored thread; with `page` it also answers the latest turns (the history of a reopened session). */
  async function resumeThread(p: RpcPeer, page?: { limit: number; sortDirection: 'desc'; itemsView: 'full' }): Promise<ResumeAnswer | undefined> {
    const summary = host.summary()
    const mode = modeOf()
    threadId = summary.codexThreadId ?? null
    const resumed = await p.request<ResumeAnswer>('thread/resume', {
      threadId,
      cwd: summary.projectPath,
      ...threadModeParams(mode),
      ...setupParams(),
      ...(page ? { initialTurnsPage: page } : {})
    })
    lastModel = typeof resumed?.model === 'string' ? resumed.model : lastModel
    threadReady = true
    if (deps.resumeNotice) host.notice('info', deps.resumeNotice)
    return resumed
  }

  /**
   * Decision 703: ends background terminals through `list` (all pages) and `terminate`. `scope.itemIds` limits it to the commands of one turn (Stop);
   * null ends every terminal of the thread (Done, quit, drop). `scope.seen` are process ids the runner saw run: terminated too, best effort, never a
   * failure. `clean` (thread-wide, its effect undocumented) only when the process ends anyway. Resolves false when the list failed or a terminate of a
   * LISTED terminal in scope failed or answered `terminated: false`: then the user is told. Never throws. [Not verified live on 0.169.0.]
   */
  async function terminateCommands(p: RpcPeer, thread: string, scope: { itemIds: Set<string> | null; seen: string[]; clean: boolean }, timeoutMs: number): Promise<boolean> {
    let ok = true
    const listed = new Set<string>()
    try {
      let cursor: string | null = null
      do {
        const page: { data?: Array<{ processId?: string; itemId?: string }>; nextCursor?: string | null } = await p.request('thread/backgroundTerminals/list', { threadId: thread, ...(cursor ? { cursor } : {}) }, { timeoutMs })
        for (const entry of page?.data ?? []) {
          if (typeof entry.processId === 'string' && (scope.itemIds === null || (typeof entry.itemId === 'string' && scope.itemIds.has(entry.itemId)))) listed.add(entry.processId)
        }
        cursor = typeof page?.nextCursor === 'string' && page.nextCursor !== '' ? page.nextCursor : null
      } while (cursor)
    } catch (error) {
      log('warn', 'codex', 'listing the background terminals failed', { error: messageOf(error) })
      ok = false
    }
    for (const processId of [...listed, ...scope.seen.filter((id) => !listed.has(id))]) {
      const mustWork = listed.has(processId)
      try {
        const answer = await p.request<{ terminated?: boolean }>('thread/backgroundTerminals/terminate', { threadId: thread, processId }, { timeoutMs })
        if (answer?.terminated !== true && mustWork) ok = false
      } catch (error) {
        log('warn', 'codex', 'terminating a background terminal failed', { error: messageOf(error) })
        if (mustWork) ok = false
      }
    }
    if (scope.clean && (listed.size > 0 || scope.seen.length > 0)) {
      try {
        await p.request('thread/backgroundTerminals/clean', { threadId: thread }, { timeoutMs })
      } catch (error) {
        log('debug', 'codex', 'cleaning the background terminals failed', { error: messageOf(error) })
      }
    }
    return ok
  }

  // ---- skills (slice 73a, B5) ----

  /** `skills/list` of the process, asked once and kept until the process ends; a failure is not kept. */
  function listSkills(p: RpcPeer): Promise<SkillsListed> {
    if (skillsListed) return skillsListed
    // A failure is kept for the process as an empty list (a hanging list costs one wait, not one per message); the menu says `failed` for it.
    skillsListed = p.request<unknown>('skills/list', { cwds: [host.summary().projectPath] }, { timeoutMs: SKILLS_TIMEOUT_MS }).then(
      (data): SkillsListed => ({ data, refs: enabledSkills(data), failed: false }),
      (error: unknown): SkillsListed => {
        log('debug', 'codex', 'skills list failed', { error: messageOf(error) })
        return { data: null, refs: [], failed: true }
      }
    )
    return skillsListed
  }

  /** B5.3: the `$name` of a message that names a listed skill adds one skill input after its text. A list that fails leaves the message as it is. */
  async function withSkillInputs(p: RpcPeer, input: UserInput[]): Promise<UserInput[]> {
    const written = input.flatMap((item) => (item.type === 'text' ? [item.text] : [])).join('\n\n')
    if (!written.includes('$')) return input
    const { refs } = await listSkills(p)
    const items = skillInputs(written, refs)
    return items.length > 0 ? [...input, ...items] : input
  }

  /** B7 of the notices: MCP server <name> needs a login (once per server; only servers Dozer configured, not Codex's own). */
  function loginNeeded(server: unknown): void {
    if (typeof server !== 'string' || loginNoticed.has(server) || !Object.hasOwn(setup.config.mcp_servers ?? {}, server)) return
    loginNoticed.add(server)
    host.notice('info', `MCP server ${server} needs a login, which Dozer cannot do for Codex yet; its tools will fail until then.`)
  }

  // ---- turns ----

  /** B3.3: the session's current mode, model and effort go with every turn (they stick, probe S-10). */
  async function startTurn(p: RpcPeer, input: UserInput[], under: number): Promise<void> {
    const summary = host.summary()
    const model = summary.model ?? lastModel ?? ''
    const { collaborationMode, ...mode } = paramsForMode(modeOf(), model, summary.effort ?? null)
    startingUnder = under
    let answer: { turn?: { id?: string } }
    try {
      answer = await p.request<{ turn?: { id?: string } }>('turn/start', {
        threadId,
        input,
        ...mode,
        // No model known (the session has none and Codex named none): the collaboration mode needs one, so it is left out.
        ...(model !== '' ? { collaborationMode } : {}),
        ...(summary.model ? { model: summary.model } : {}),
        ...(summary.effort ? { effort: summary.effort } : {})
      })
    } finally {
      startingUnder = null
    }
    const id = answer?.turn?.id
    if (typeof id !== 'string') return
    if (stops !== under) return orphan(id) // Stop was pressed while this turn was starting
    if (!finished.has(id) && !endedByUs.has(id)) activeTurnId = id
  }

  /** A turn that started after Stop: it is interrupted, never becomes the active one, and its end appends nothing. */
  function orphan(turnId: string): void {
    if (endedByUs.has(turnId)) return
    endedByUs.add(turnId)
    const p = peer
    if (!p || !threadId) return
    p.request('turn/interrupt', { threadId, turnId }, { timeoutMs: INTERRUPT_TIMEOUT_MS }).catch((e: unknown) => log('warn', 'codex', 'interrupt of a turn started after Stop failed', { error: messageOf(e) }))
  }

  async function startFailed(error: unknown): Promise<void> {
    const message = first300(messageOf(error)).replace(/\.+$/, '')
    host.notice('error', `Codex could not start: ${message}.`)
    await dropProcess()
    turnResult(false, [`Codex could not start: ${message}`])
  }

  function turnStartFailed(error: unknown): void {
    const message = first300(messageOf(error))
    host.notice('error', `Codex: ${message}`)
    turnResult(false, [message])
  }

  async function flushQueued(): Promise<void> {
    if (queued.length === 0 || !peer) return
    const batch = queued
    queued = []
    safeApply('send')
    try {
      await startTurn(peer, mergeInputs(batch), stops)
    } catch (error) {
      turnStartFailed(error)
    }
  }

  function onTurnCompleted(turn: Turn | undefined): void {
    if (!turn || typeof turn.id !== 'string') return
    finished.add(turn.id)
    turnCommands.delete(turn.id)
    const wasActive = activeTurnId === turn.id
    if (wasActive) activeTurnId = null
    if (endedByUs.has(turn.id)) return // Stop or a 401 already ended it (B4.4)
    switch (turn.status) {
      case 'completed':
        // Whatever Codex never finished in a completed turn is not open any more: a later Stop must not mark it Stopped.
        endAllLive()
        openText.clear()
        openTools.clear()
        if (host.summary().usageLimit) host.update({ usageLimit: null }) // decision 90
        turnResult(true, [], turn.durationMs ?? 0)
        break
      case 'failed':
        closeOpen()
        turnResult(false, [turn.error?.message ?? 'Codex ended the turn with an error.'], turn.durationMs ?? 0)
        break
      case 'interrupted':
        closeOpen()
        // Nobody pressed Stop here (a card answered Stop, or Codex interrupted): the turn is over, and the session was still working.
        if (wasActive) safeApply('interrupt')
        break
      default:
        return
    }
    void serial(flushQueued)
  }

  function onError(params: Record<string, unknown>): void {
    const error = isObject(params['error']) ? params['error'] : {}
    const info = error['codexErrorInfo']
    const message = typeof error['message'] === 'string' ? error['message'] : ''
    const turnId = typeof params['turnId'] === 'string' ? params['turnId'] : ''
    if (isUnauthorized(info)) {
      if (authFailedTurns.has(turnId)) return
      authFailedTurns.add(turnId)
      onUnauthorized(turnId)
      return
    }
    if (info === 'usageLimitExceeded' || info === 'rateLimitExceeded') {
      if (usageNoticedTurns.has(turnId)) return
      usageNoticedTurns.add(turnId)
      const at = now()
      const limit = usageLimitFrom({ resetsAt: rateLimitResetsAt, rateLimitType: 'codex' }, at)
      host.update({ usageLimit: limit })
      host.notice('warn', usageNoticeText(limit, at))
      return
    }
    if (params['willRetry'] === true) {
      log('info', 'codex', 'error will be retried', { sessionId: host.summary().id })
      return
    }
    host.notice('error', `Codex: ${first300(message)}`)
  }

  /** B4.5, P21: the first 401 ends the turn at once; Dozer does not wait for Codex's retries. */
  function onUnauthorized(turnId: string): void {
    if (turnId !== '') {
      endedByUs.add(turnId)
      if (activeTurnId === turnId) activeTurnId = null
    }
    queued = []
    const p = peer
    if (p && threadId && turnId !== '') {
      p.request('turn/interrupt', { threadId, turnId }, { timeoutMs: INTERRUPT_TIMEOUT_MS }).catch((e: unknown) => log('warn', 'codex', 'interrupt after 401 failed', { error: messageOf(e) }))
    }
    closeOpen()
    const text = `The Codex login of ${account.label} is no longer valid. Log in again on the account's screen.`
    host.notice('error', text)
    host.authFailed()
    turnResult(false, [text])
  }

  function recordChanges(itemId: unknown, changes: unknown): void {
    if (typeof itemId === 'string' && Array.isArray(changes)) fileChanges.set(itemId, changes as FileUpdateChange[])
  }

  function onNotification(_p: RpcPeer, method: string, params: unknown): void {
    if (!isObject(params)) return
    if (method === 'account/rateLimits/updated') {
      rateLimits = mergeRateLimits(rateLimits, params['rateLimits'])
      const primary = isObject(rateLimits) && isObject(rateLimits['primary']) ? rateLimits['primary'] : undefined
      rateLimitResetsAt = typeof primary?.['resetsAt'] === 'number' ? primary['resetsAt'] : undefined
      // Decision 801: an unlimited login shows no window; nothing is handed over for it.
      const windows = isUnlimited(rateLimits) ? [] : codexWindows(rateLimits)
      if (windows.length > 0) deps.onUsage?.(windows)
      return
    }
    const of = params['threadId']
    if (typeof of === 'string' && of !== threadId) {
      log('debug', 'codex', 'notification of another thread dropped', { method })
      return
    }
    // What Codex still sends for a turn we ended is dropped: what was open is closed once, by us (`closeOpen`).
    if (method.startsWith('item/') && typeof params['turnId'] === 'string' && endedByUs.has(params['turnId'])) return
    switch (method) {
      case 'thread/tokenUsage/updated': {
        const report = tokenReport(params)
        if (report) tokens = { ...report, at: now().toISOString() }
        const cumulative = codexTokens(params) // slice 97 (B1.3)
        if (cumulative !== null) deps.onTokens?.(cumulative)
        return
      }
      case 'turn/started': {
        const turn = params['turn'] as Turn | undefined
        if (!turn || typeof turn.id !== 'string' || finished.has(turn.id) || endedByUs.has(turn.id)) return
        if (startingUnder !== null && startingUnder !== stops) return orphan(turn.id) // announced before the answer, after Stop
        activeTurnId = turn.id
        return
      }
      case 'turn/completed':
        onTurnCompleted(params['turn'] as Turn | undefined)
        return
      case 'error':
        onError(params)
        return
      case 'mcpServer/startupStatus/updated': {
        // CODEX-FACTS (generated types 0.169.0): `{ threadId, name, status, error, failureReason }`; `reauthenticationRequired` is the login case.
        if (params['failureReason'] === 'reauthenticationRequired') loginNeeded(params['name'])
        return
      }
      case 'thread/name/updated':
        if (typeof params['threadName'] === 'string' && params['threadName'] !== '') host.setTitle(params['threadName'])
        return
      case 'item/autoApprovalReview/started':
      case 'item/autoApprovalReview/completed':
        if (!autoReviewWarned) {
          autoReviewWarned = true
          log('warn', 'codex', 'auto approval review seen', { method })
          host.notice('warn', AUTO_REVIEW_NOTICE)
        }
        return
      case 'item/fileChange/patchUpdated':
        recordChanges(params['itemId'], params['changes'])
        return
      case 'item/started':
      case 'item/completed': {
        const item = params['item']
        if (isObject(item) && item['type'] === 'fileChange') recordChanges(item['id'], item['changes'])
        if (method === 'item/completed' && isObject(item) && item['type'] === 'mcpToolCall' && isObject(item['error']) && AUTH_ERROR.test(String(item['error']['message'] ?? ''))) loginNeeded(item['server'])
        if (isObject(item) && item['type'] === 'commandExecution' && typeof item['id'] === 'string') {
          const turnOf = typeof params['turnId'] === 'string' ? params['turnId'] : ''
          if (method === 'item/started') {
            const processId = typeof item['processId'] === 'string' ? item['processId'] : null
            if (processId !== null) commandProcesses.set(item['id'], processId)
            const own = turnCommands.get(turnOf) ?? new Map<string, { processId: string | null; done: boolean }>()
            own.set(item['id'], { processId, done: false })
            turnCommands.set(turnOf, own)
          } else {
            commandProcesses.delete(item['id'])
            const known = turnCommands.get(turnOf)?.get(item['id'])
            if (known) known.done = true
          }
        }
        break
      }
      default:
        break
    }
    if (method === 'item/completed' && isObject(params['item']) && typeof params['item']['id'] === 'string') openText.delete(params['item']['id'] as string)
    for (const event of translateNotification(method, params, { model: host.summary().model ?? lastModel, now, pictures })) emit(event)
  }

  // ---- the interface ----

  return {
    send(input) {
      const under = stops // Stop or Done pressed after this point ends this send before it starts a turn
      return serial(async () => {
        if (stops !== under) return
        let p: RpcPeer
        try {
          p = await ensureConnected()
          if (stops !== under) return
          await ensureThread(p)
        } catch (error) {
          if (stops !== under) {
            log('info', 'codex', 'start failed after Stop', { error: messageOf(error) })
            return
          }
          await startFailed(error)
          return
        }
        if (stops !== under) return
        input = await withSkillInputs(p, input)
        if (stops !== under) return
        if (activeTurnId !== null) {
          try {
            await p.request('turn/steer', { threadId, input, expectedTurnId: activeTurnId })
          } catch (error) {
            log('info', 'codex', 'steer refused', { sessionId: host.summary().id, error: messageOf(error) })
            queued.push(input)
            host.notice('info', STEER_REFUSED_NOTICE)
            if (activeTurnId === null) await flushQueued() // the turn ended while the steer was in flight
          }
          return
        }
        try {
          await startTurn(p, input, under)
        } catch (error) {
          if (stops !== under) log('info', 'codex', 'turn/start failed after Stop', { error: messageOf(error) })
          else turnStartFailed(error)
        }
      })
    },

    async stop() {
      epoch += 1 // a card that is answered from now on answers `cancel`
      endCalls()
      stops += 1
      queued = []
      const p = peer
      const turnId = activeTurnId
      // Decision 703: what Stop ends is the commands of THIS turn (taken now: a turn started after Stop is another turn).
      const scope = turnId ? turnCommands.get(turnId) : undefined
      if (turnId) {
        endedByUs.add(turnId)
        activeTurnId = null
        turnCommands.delete(turnId)
        for (const id of scope?.keys() ?? []) commandProcesses.delete(id)
      }
      // Close what is open and show the end line now, not after the interrupt answer: until it comes the session still shows working, a message
      // sent meanwhile starts a new turn, and a later close would close that turn's open text and tools. `endedByUs` drops the old turn's
      // remaining item notifications.
      closeOpen()
      if (turnId) {
        // What a Claude Stop shows: the turn line of an interrupted turn. It only appends; the manager applies `interrupt` itself.
        host.append({ type: 'turn_result', success: false, numTurns: 1, costUsd: 0, durationMs: 0, errors: ['Interrupted by the user'], at: now().toISOString() })
      }
      if (!p || !threadId || !turnId) return
      const thread = threadId
      const cleanUp = async (): Promise<boolean> => {
        try {
          await p.request('turn/interrupt', { threadId: thread, turnId }, { timeoutMs: INTERRUPT_TIMEOUT_MS })
        } catch (error) {
          log('warn', 'codex', 'interrupt failed', { sessionId: host.summary().id, error: messageOf(error) })
        }
        // The interrupt ends the turn, not the shell command it started. This also when the interrupt itself failed.
        return scope !== undefined && scope.size > 0 ? terminateCommands(p, thread, { itemIds: new Set(scope.keys()), seen: [...scope.values()].flatMap((c) => (c.processId === null || c.done ? [] : [c.processId])), clean: false }, INTERRUPT_TIMEOUT_MS) : true
      }
      // The whole clean-up is bounded: past the cap the session goes idle as usual and the user is told.
      let capHandle: unknown
      const capped = new Promise<'cap'>((resolve) => {
        capHandle = timers.set(() => resolve('cap'), STOP_CLEANUP_MS)
      })
      const outcome = await Promise.race([cleanUp(), capped])
      if (outcome !== 'cap') timers.clear(capHandle)
      if (outcome === 'cap' || outcome === false) host.notice('warn', COMMANDS_STILL_RUNNING_NOTICE)
    },

    /**
     * 68b, B8: the process and the thread of a reopened session stay for its next message. A failure leaves nothing open and answers the
     * notice (the next send resumes again, B8.3). A session that never sent has no thread: nothing to read.
     */
    openHistory() {
      const under = stops
      return serial(async (): Promise<ChatEvent[]> => {
        if (stops !== under || threadReady || !host.summary().codexThreadId) return []
        try {
          const p = await ensureConnected()
          const resumed = await resumeThread(p, { limit: HISTORY_TURNS, sortDirection: 'desc', itemsView: 'full' }) // without itemsView Codex answers its summary view: the user message and the last agent message of each turn
          if (stops !== under || peer !== p) return []
          const page = resumed?.initialTurnsPage
          const turns = Array.isArray(page?.data) ? [...page.data].reverse() : []
          return historyEvents(turns, page?.nextCursor != null, { model: host.summary().model ?? lastModel, now, pictures })
        } catch (error) {
          if (stops !== under) return []
          await dropProcess()
          return [{ type: 'notice', level: 'warning', text: `Codex could not load this session: ${first300(messageOf(error)).replace(/\.+$/, '')}.`, at: now().toISOString() }]
        }
      })
    },

    picturePath: (itemId) => pictureIndex.get(itemId),

    async skills(): Promise<CommandList> {
      const p = peer
      if (!p || !threadReady) return { state: 'ready', commands: [], note: SKILLS_AFTER_FIRST_MESSAGE }
      const { data, failed } = await listSkills(p)
      if (failed) return { state: 'failed', commands: [] }
      return { state: 'ready', commands: skillRows(data, { user: setup.skillRoots, system: join(account.configDir, 'skills', '.system') }) }
    },

    context: () => contextView(tokens, peer !== null),

    async connectors() {
      const configured = deps.configuredServers?.() ?? { profile: [], account: [] }
      const p = peer
      if (!p || !threadReady || threadId === null) return connectorViews(null, configured)
      const thread = threadId
      const data: unknown[] = []
      let cursor: string | null = null
      for (let page = 0; page < MCP_STATUS_PAGES; page++) {
        const answer: { data?: unknown; nextCursor?: unknown } | null = await p.request('mcpServerStatus/list', { threadId: thread, ...(cursor ? { cursor } : {}) }, { timeoutMs: MCP_STATUS_TIMEOUT_MS })
        if (Array.isArray(answer?.data)) data.push(...answer.data)
        cursor = typeof answer?.nextCursor === 'string' && answer.nextCursor !== '' ? answer.nextCursor : null
        if (!cursor) break
      }
      return connectorViews({ data }, configured)
    },

    async close() {
      stops += 1
      // Done, quit and drop must not leave a command behind either (decision 703): ended before the process is stopped, within a bound.
      const p = peer
      if (p && threadId) {
        const running = [...commandProcesses.values()]
        commandProcesses.clear()
        await Promise.race([terminateCommands(p, threadId, { itemIds: null, seen: running, clean: true }, 3_000), new Promise((resolve) => setTimeout(resolve, CLOSE_TERMINATE_MS))])
      }
      await dropProcess()
    }
  }
}

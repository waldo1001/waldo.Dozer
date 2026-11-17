import type { Account, ChatEvent, PermissionAnswer, PermissionRequest } from '../../../shared/contracts'
import { canTransition, type SessionEvent } from '../../../shared/sessionState'
import { usageLimitFrom, usageNoticeText } from '../../../shared/usageLimit'
import { stopCopilotClient } from '../../copilot/client'
import type { CopilotAccountClient } from '../../copilot/connection'
import { log } from '../../platform/log'
import { copilotAnswer, copilotPolicy, isInside, outsidePaths, unhandledText } from './approvals'
import { historyEvents } from './history'
import type { CopilotHost } from './host'
import { agentModeFor, type CopilotRunMode } from './modes'
import { translateCopilotEvent, type CopilotEvent } from './translate'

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
}

export interface CopilotRunner {
  /** Starts or resumes the session on demand, then `send` (idle) or a steering `send` (a turn runs). Never throws: a failure ends the turn. */
  send(prompt: string, attachments: unknown[]): Promise<void>
  /** B4.4: `abort()` of the running turn; cards that wait are answered `reject`. The manager applies `interrupt` itself. */
  stop(): Promise<void>
  /**
   * Slice 74b (B8): the earlier conversation of a reopened session: a client, `resumeSession` with the stored id, `getEvents()`. The client and
   * the session stay for the next message. A failure leaves nothing open and answers the notice (the next send resumes again, B8.2).
   */
  openHistory(): Promise<ChatEvent[]>
  /** B4.9: ends the turn, the SDK session and the client. Safe twice; the next `send` starts a new client. */
  close(): Promise<void>
}

type Session = Awaited<ReturnType<CopilotAccountClient['createSession']>>
type SessionConfig = Parameters<CopilotAccountClient['createSession']>[0]
type Request = Record<string, unknown>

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

function withCap<T>(promise: Promise<T>, ms: number): Promise<T | 'cap'> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const capped = new Promise<'cap'>((resolve) => {
    timer = setTimeout(() => resolve('cap'), ms)
  })
  return Promise.race([promise, capped]).finally(() => clearTimeout(timer))
}

const cutText = (text: string, limit: number): string => (text.length > limit ? `${text.slice(0, limit)}\n… (cut)` : text)

export function createCopilotRunner(deps: CopilotRunnerDeps): CopilotRunner {
  const { host, account } = deps
  const now = deps.now ?? ((): Date => new Date())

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
  let tail: Promise<void> = Promise.resolve()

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
    const policy = copilotPolicy(deps.run(), request, deps.folder)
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

  // ---- the client and its session ----

  function sessionConfig(): SessionConfig {
    const summary = host.summary()
    return {
      workingDirectory: deps.folder,
      streaming: true,
      ...(summary.model ? { model: summary.model } : {}),
      ...(summary.effort ? { reasoningEffort: summary.effort } : {}),
      onPermissionRequest: (request: unknown) => onPermission(isObject(request) ? request : {}),
      onUserInputRequest: (request: unknown) => onUserInput(isObject(request) ? request : {}),
      onExitPlanModeRequest: (request: unknown) => onExitPlan(isObject(request) ? request : {})
    } as unknown as SessionConfig
  }

  async function dropClient(): Promise<void> {
    const c = client
    client = null
    session = null
    unsubscribe?.()
    unsubscribe = null
    if (c) await stopCopilotClient(c)
  }

  /** B1.3, B3.2, B8.1: the client starts with the first message; the SDK session is created, or resumed when its id is stored. */
  async function ensureSession(): Promise<Session> {
    if (session) return session
    const opened = deps.open(account)
    client = opened
    let created: Session
    try {
      await opened.start()
      const config = sessionConfig()
      const stored = host.summary().copilotSessionId
      created = stored ? await opened.resumeSession(stored, config as never) : await opened.createSession(config)
    } catch (error) {
      await dropClient()
      throw error
    }
    session = created
    abortsPending = 0
    const summary = host.summary()
    applied = { model: summary.model ?? null, effort: summary.effort ?? null }
    unsubscribe = created.on(((event: CopilotEvent) => {
      if (session === created) onEvent(event)
    }) as never)
    if (summary.copilotSessionId !== created.sessionId) host.update({ copilotSessionId: created.sessionId }) // stored before the first send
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

  function onEvent(event: CopilotEvent): void {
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
        for (const chat of translateCopilotEvent(event, { model: host.summary().model ?? null, now })) emit(chat)
    }
  }

  // ---- turns ----

  /** B4.8: the runtime is gone. The turn will not finish; the next send starts a new client and resumes. */
  function runtimeEnded(): void {
    const wasBusy = busy || ['working', 'waiting'].includes(host.summary().status)
    busy = false
    epoch += 1
    cancelCards()
    closeOpen()
    abortsPending = 0
    const c = client
    client = null
    session = null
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

  /** B3.3, B4.1, B4.2. */
  async function deliver(s: Session, prompt: string, attachments: unknown[], under: number): Promise<void> {
    const extra = attachments.length > 0 ? { attachments } : {}
    if (busy) {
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
    busy = true
    turnStartedAt = now().getTime()
    turnErrors = []
    authNoticed = false
    limitNoticed = false
    try {
      await s.send({ prompt, ...extra, agentMode: agentModeFor(deps.run()) } as never)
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

  /** B4.4: Stop. `applyInterrupt` is for a Stop answered on a card: nobody else applies `interrupt` then. */
  async function stopTurn(applyInterrupt: boolean): Promise<void> {
    stops += 1
    epoch += 1
    cancelCards()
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
    send(prompt, attachments) {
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
        await deliver(s, prompt, attachments, under)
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
          return historyEvents(events as never, { model: host.summary().model ?? null, now })
        } catch (error) {
          if (stops !== under) return []
          await dropClient()
          return [{ type: 'notice', level: 'warning', text: `Copilot could not load this session: ${noDot(first300(messageOf(error)))}.`, at: now().toISOString() }]
        }
      })
    },

    async close() {
      stops += 1
      epoch += 1
      cancelCards()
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

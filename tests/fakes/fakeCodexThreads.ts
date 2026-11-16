/**
 * Slice 68a, B10.1: the thread and turn half of a scripted `codex app-server`, on top of `createFakeCodex`. It answers `thread/start`
 * (thread id `thr-1`, model `fake-codex-model`), `thread/resume`, `turn/start`, `turn/steer`, `turn/interrupt` and `model/list`, and sends
 * what a real turn sends: `turn/started`, one `agentMessage` with deltas, `turn/completed`. Notifications go out after the answer, as the
 * real server's do.
 */
import { RpcError } from '../../src/main/codex/rpc'
import type { FakeCodex } from './fakeCodex'

export interface ThreadScript {
  threadId: string
  model: string
  /** The text of the agent message for a turn that started with `input`. */
  reply: (input: string) => string
  /** true: a turn stays running until `finishTurn()` (steer and Stop tests); false: it completes at once. */
  hold: boolean
  /** true: `turn/steer` answers an error (the turn is not steerable). */
  refuseSteer: boolean
  /** Milliseconds `thread/start` and `thread/resume` take to answer (a slow start, FIX round 1 of 68a). */
  threadDelayMs: number
  /** Milliseconds `turn/start` takes to answer; the request is recorded and the turn exists at once, its notifications follow the answer. */
  turnStartDelayMs: number
  /** Milliseconds `turn/interrupt` takes to answer; the turn it names ends interrupted after the answer, unless a newer turn runs by then. */
  interruptDelayMs: number
  /**
   * The turns Codex has stored for the thread, oldest first, with every item. `thread/resume` with an `initialTurnsPage` answers them newest
   * first, like Codex: with `itemsView: 'full'` every item, otherwise (absent, `summary`) the summary view of a real Codex, which is the user
   * message and the last agent message of each turn only (release 0.8.0).
   */
  history: Array<{ id: string; items: Array<Record<string, unknown>> }>
  /** Decision 703: the background terminals the thread has (`thread/backgroundTerminals/list`); `terminate` takes one away. */
  terminals: Array<{ itemId: string; processId: string; command: string }>
  /** How many terminals a `list` page holds (0 = all in one page). */
  terminalPageSize: number
  /** What `terminate` answers: `ok` (`terminated: true` and the terminal is gone), `false` (`terminated: false`), `error` (an RPC error). */
  terminateResult: 'ok' | 'false' | 'error'
  /** `list` answers an RPC error. */
  listError: boolean
  /** `list` never answers (a Codex that hangs). */
  listHang: boolean
  /** `turn/interrupt` answers an RPC error (the turn still ends). */
  interruptError: boolean
  /** Slice 73a: what `skills/list` answers (`{ data: [{ cwd, skills, errors }] }`); default no skills. */
  skills: unknown
  /** Slice 73a: when set, `skills/extraRoots/set` answers an RPC error with this message. */
  extraRootsError: string | null
  /** Slice 75a: an `imageGeneration` item (as Codex sends it, `result` included) the turn makes before its message, for the input text; null = no picture. */
  picture: ((input: string) => Record<string, unknown> | null) | null
  /** Slice 76a: what `account/rateLimits/read` answers as `rateLimits` (default: the Go shape of L-3); null = the logged-out error -32600. */
  rateLimits: Record<string, unknown> | null
  /** Slice 76a: when set, every turn sends `thread/tokenUsage/updated` (`last.totalTokens`, `modelContextWindow`) and `account/rateLimits/updated`. */
  reportUsage: { total: number; window: number; rateLimits?: Record<string, unknown> } | null
  /** Slice 76a: the servers `mcpServerStatus/list` answers (all `connected`, one tool `<name>_echo`). */
  mcpServers: string[]
  /** Slice 77b: when set, `thread/read` answers an RPC error with this message (a thread Codex cannot read). */
  readError: string | null
}

/** The Go snapshot of CODEX-FACTS L-3. */
export const GO_RATE_LIMITS = { limitId: 'codex', primary: { usedPercent: 2, windowDurationMins: 43200, resetsAt: 1795000000 }, secondary: null, credits: { hasCredits: false, unlimited: false, balance: null }, planType: 'go', rateLimitReachedType: null }

export interface ThreadsHandle {
  /** The params of every `turn/start`, in order. */
  turnStarts: Array<Record<string, unknown>>
  /** Slice 73a: the params of every `skills/extraRoots/set` and `skills/list`; `failSkillsList()` makes the next `skills/list` an RPC error. */
  extraRoots: Array<Record<string, unknown>>
  skillLists: Array<Record<string, unknown>>
  failSkillsList(): void
  /** The params of every `thread/start`, `thread/resume`, `turn/steer`, `turn/interrupt`. */
  threadStarts: Array<Record<string, unknown>>
  threadResumes: Array<Record<string, unknown>>
  steers: Array<Record<string, unknown>>
  interrupts: Array<Record<string, unknown>>
  /** Decision 703: what the client asked of the background terminals, in order (`list`, `terminate:<processId>`, `clean`). */
  terminalCalls: string[]
  /** The terminals the thread still has. */
  terminals: Array<{ itemId: string; processId: string; command: string }>
  /** The id of the turn that runs now (`turn-1`, `turn-2`, ...), or null. */
  activeTurnId(): string | null
  /** Completes the running turn with `completed` (or the given status). */
  finishTurn(status?: 'completed' | 'failed' | 'interrupted', error?: { message: string }): void
  /** Sends a command approval request (`echo fake`) and resolves with what the client answered. */
  approve(kind?: 'command' | 'fileChange', extra?: Record<string, unknown>): Promise<unknown>
  /** Sends a `item/tool/requestUserInput` request. */
  ask(questions: Array<Record<string, unknown>>): Promise<unknown>
  /** Slice 78a: sends a `item/tool/call` (a dynamic tool of Claunes) for the running turn and resolves with what the client answered. */
  toolCall(tool: string, args: unknown): Promise<unknown>
  /** Slice 76a: the params of every `mcpServerStatus/list`. */
  mcpStatusAsks: Array<Record<string, unknown>>
  /** Slice 77b: the params of every `thread/read`. */
  threadReads: Array<Record<string, unknown>>
  /** Slice 76a: sends `thread/tokenUsage/updated` for the thread, as Codex does after a turn. */
  tokenUsage(total: number, window: number): void
  /** Slice 76a: sends `account/rateLimits/updated` with a (sparse) snapshot. */
  rateLimitsUpdated(rateLimits: Record<string, unknown>): void
  /** Sends an `error` notification. */
  fail(info: unknown, options?: { willRetry?: boolean; message?: string }): void
}

export function scriptThreads(fake: FakeCodex, script: Partial<ThreadScript> = {}): ThreadsHandle {
  const config: ThreadScript = {
    threadId: 'thr-1',
    model: 'fake-codex-model',
    reply: (input) => `Fake Codex reply to: ${input.slice(0, 60)}`,
    hold: false,
    refuseSteer: false,
    threadDelayMs: 0,
    turnStartDelayMs: 0,
    interruptDelayMs: 0,
    history: [],
    terminals: [],
    terminalPageSize: 0,
    terminateResult: 'ok',
    listError: false,
    listHang: false,
    interruptError: false,
    skills: { data: [] },
    extraRootsError: null,
    picture: null,
    rateLimits: GO_RATE_LIMITS,
    reportUsage: null,
    mcpServers: ['fx', 'codex_apps'],
    readError: null,
    ...script
  }
  const handle: ThreadsHandle = {
    turnStarts: [],
    extraRoots: [],
    skillLists: [],
    mcpStatusAsks: [],
    threadReads: [],
    failSkillsList: () => void (skillsListFails = true),
    threadStarts: [],
    threadResumes: [],
    steers: [],
    interrupts: [],
    terminalCalls: [],
    terminals: [...config.terminals],
    activeTurnId: () => active,
    finishTurn: (status = 'completed', error) => complete(status, error),
    approve: (kind = 'command', extra = {}) =>
      kind === 'command'
        ? fake.ask('item/commandExecution/requestApproval', {
            kind: 'command',
            threadId: config.threadId,
            turnId: active ?? 'turn-1',
            itemId: 'cmd-1',
            startedAtMs: 1,
            environmentId: null,
            command: 'echo fake',
            cwd: '/tmp/project',
            reason: 'May I run echo fake?',
            ...extra
          })
        : fake.ask('item/fileChange/requestApproval', { threadId: config.threadId, turnId: active ?? 'turn-1', itemId: 'fc-1', startedAtMs: 1, reason: 'Write a.txt', ...extra }),
    ask: (questions) => fake.ask('item/tool/requestUserInput', { threadId: config.threadId, turnId: active ?? 'turn-1', itemId: 'q-1', questions, isBlocking: true, autoResolutionMs: null }),
    toolCall: (tool, args) => fake.ask('item/tool/call', { threadId: config.threadId, turnId: active ?? 'turn-1', callId: `call-${tool}`, namespace: null, tool, arguments: args }),
    tokenUsage: (total, window) => sendTokenUsage(total, window),
    rateLimitsUpdated: (rateLimits) => fake.notify('account/rateLimits/updated', { rateLimits, rateLimitsByLimitId: null }),
    fail: (info, options = {}) =>
      fake.notify('error', {
        error: { message: options.message ?? 'boom', codexErrorInfo: info, additionalDetails: null, misalignment: null },
        willRetry: options.willRetry ?? false,
        threadId: config.threadId,
        turnId: active ?? 'turn-1'
      })
  }

  const sendTokenUsage = (total: number, window: number): void => {
    const breakdown = { totalTokens: total, inputTokens: total - 5, cachedInputTokens: 0, outputTokens: 5, reasoningOutputTokens: 0 }
    fake.notify('thread/tokenUsage/updated', { threadId: config.threadId, turnId: active ?? 'turn-1', tokenUsage: { total: breakdown, last: breakdown, modelContextWindow: window } })
  }
  let skillsListFails = false
  let turnCount = 0
  let active: string | null = null
  const textOf = (input: unknown): string => {
    const items = Array.isArray(input) ? (input as Array<{ type?: string; text?: string }>) : []
    return items.filter((i) => i.type === 'text').map((i) => i.text ?? '').join('\n\n')
  }
  const turn = (id: string, status: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    id,
    rootTurnId: null,
    items: [],
    itemsView: 'full',
    status,
    error: null,
    startedAt: 1,
    completedAt: null,
    durationMs: null,
    ...extra
  })
  const later = (fn: () => void): void => void setTimeout(fn, 0)

  function complete(status: 'completed' | 'failed' | 'interrupted', error?: { message: string }): void {
    if (active === null) return
    const id = active
    active = null
    fake.notify('turn/completed', { threadId: config.threadId, turn: turn(id, status, { durationMs: 12, error: error ? { message: error.message, codexErrorInfo: null, additionalDetails: null, misalignment: null } : null }) })
  }

  const delay = (ms: number): Promise<void> => (ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve())
  fake.on('thread/start', async (params) => {
    handle.threadStarts.push(params as Record<string, unknown>)
    await delay(config.threadDelayMs)
    return { thread: { id: config.threadId }, ...(config.model === '' ? {} : { model: config.model }), modelProvider: 'openai', reasoningEffort: null }
  })
  fake.on('thread/resume', async (params) => {
    handle.threadResumes.push(params as Record<string, unknown>)
    await delay(config.threadDelayMs)
    const threadId = (params as { threadId: string }).threadId
    const page = (params as { initialTurnsPage?: { limit?: number; itemsView?: string } | null }).initialTurnsPage
    const limit = typeof page?.limit === 'number' ? page.limit : 30
    const newestFirst = [...config.history].reverse()
    const summarise = (items: Array<Record<string, unknown>>): Array<Record<string, unknown>> => {
      const lastAgent = [...items].reverse().find((i) => i['type'] === 'agentMessage')
      return items.filter((i) => i['type'] === 'userMessage' || i === lastAgent)
    }
    const initialTurnsPage = page
      ? {
          data: newestFirst.slice(0, limit).map((t) => turn(t.id, 'completed', { items: page.itemsView === 'full' ? t.items : summarise(t.items), itemsView: page.itemsView === 'full' ? 'full' : 'summary', durationMs: 5 })),
          nextCursor: newestFirst.length > limit ? 'older' : null
        }
      : null
    return { thread: { id: threadId }, ...(config.model === '' ? {} : { model: config.model }), reasoningEffort: null, collaborationMode: null, initialTurnsPage }
  })
  // Slice 77b (CODEX-FACTS L-8): `thread/read { threadId, includeTurns: true }` answers `{ thread: { id, turns } }`, the turns oldest first with every item.
  fake.on('thread/read', (params) => {
    handle.threadReads.push(params as Record<string, unknown>)
    if (config.readError !== null) throw new RpcError(-32603, config.readError)
    const { threadId, includeTurns } = params as { threadId: string; includeTurns?: boolean }
    return { thread: { id: threadId, turns: includeTurns ? config.history.map((t) => turn(t.id, 'completed', { items: t.items, durationMs: 5 })) : [] } }
  })
  fake.on('turn/start', async (params) => {
    handle.turnStarts.push(params as Record<string, unknown>)
    turnCount += 1
    const id = `turn-${turnCount}`
    active = id
    const inputText = textOf((params as { input?: unknown }).input)
    const text = config.reply(inputText)
    const picture = config.picture?.(inputText) ?? null
    await delay(config.turnStartDelayMs)
    later(() => {
      fake.notify('turn/started', { threadId: config.threadId, turn: turn(id, 'inProgress') })
      if (picture) {
        fake.notify('item/started', { threadId: config.threadId, turnId: id, startedAtMs: 1, item: { ...picture, status: 'inProgress', result: '', savedPath: null } })
        fake.notify('item/completed', { threadId: config.threadId, turnId: id, completedAtMs: 2, item: picture })
      }
      fake.notify('item/started', { threadId: config.threadId, turnId: id, startedAtMs: 1, item: { type: 'agentMessage', id: `msg-${turnCount}`, text: '', phase: null } })
      fake.notify('item/agentMessage/delta', { threadId: config.threadId, turnId: id, itemId: `msg-${turnCount}`, delta: text })
      fake.notify('item/completed', { threadId: config.threadId, turnId: id, completedAtMs: 2, item: { type: 'agentMessage', id: `msg-${turnCount}`, text, phase: null } })
      if (config.reportUsage) {
        sendTokenUsage(config.reportUsage.total, config.reportUsage.window)
        fake.notify('account/rateLimits/updated', { rateLimits: config.reportUsage.rateLimits ?? GO_RATE_LIMITS, rateLimitsByLimitId: null })
      }
      if (!config.hold) complete('completed')
    })
    return { turn: turn(id, 'inProgress') }
  })
  fake.on('turn/steer', (params) => {
    handle.steers.push(params as Record<string, unknown>)
    if (config.refuseSteer) throw new RpcError(-32600, 'activeTurnNotSteerable')
    return { turnId: active }
  })
  fake.on('turn/interrupt', async (params) => {
    handle.interrupts.push(params as Record<string, unknown>)
    handle.terminalCalls.push('interrupt')
    const target = active
    await delay(config.interruptDelayMs)
    later(() => {
      if (active === target) complete('interrupted')
    })
    if (config.interruptError) throw new RpcError(-32603, 'interrupt failed')
    return {}
  })
  // Decision 703: the background terminals of the thread.
  fake.on('thread/backgroundTerminals/list', (params) => {
    handle.terminalCalls.push('list')
    if (config.listError) throw new RpcError(-32603, 'list failed')
    if (config.listHang) return new Promise(() => undefined)
    const { cursor } = params as { cursor?: string | null }
    const start = cursor ? Number(cursor) : 0
    const size = config.terminalPageSize > 0 ? config.terminalPageSize : handle.terminals.length
    const page = handle.terminals.slice(start, start + size)
    const next = start + size < handle.terminals.length ? String(start + size) : null
    return { data: page.map((t) => ({ ...t, cwd: '/tmp/project', osPid: 4242, cpuPercent: 0, rssKb: 1 })), nextCursor: next }
  })
  fake.on('thread/backgroundTerminals/terminate', (params) => {
    const { processId } = params as { processId: string }
    handle.terminalCalls.push(`terminate:${processId}`)
    if (config.terminateResult === 'error') throw new RpcError(-32603, 'terminate failed')
    if (config.terminateResult === 'false') return { terminated: false }
    const known = handle.terminals.some((t) => t.processId === processId)
    handle.terminals = handle.terminals.filter((t) => t.processId !== processId)
    return { terminated: known }
  })
  fake.on('thread/backgroundTerminals/clean', () => {
    handle.terminalCalls.push('clean')
    return {}
  })
  // Slice 73a: skills (CODEX-FACTS X-4).
  fake.on('skills/extraRoots/set', (params) => {
    handle.extraRoots.push(params as Record<string, unknown>)
    if (config.extraRootsError !== null) throw new RpcError(-32603, config.extraRootsError)
    return {}
  })
  fake.on('skills/list', (params) => {
    handle.skillLists.push(params as Record<string, unknown>)
    if (skillsListFails) {
      skillsListFails = false
      throw new RpcError(-32603, 'skills list failed')
    }
    return config.skills
  })
  // Slice 76a: usage (CODEX-FACTS L-3); logged out it fails like the real server (-32600).
  fake.on('account/rateLimits/read', () => {
    if (config.rateLimits === null) throw new RpcError(-32600, 'codex account authentication required to read rate limits')
    return { rateLimits: config.rateLimits, rateLimitsByLimitId: { codex: config.rateLimits } }
  })
  // Slice 76a: X-9, the servers of the thread plus the built-in `codex_apps`.
  fake.on('mcpServerStatus/list', (params) => {
    handle.mcpStatusAsks.push(params as Record<string, unknown>)
    return { data: config.mcpServers.map((name) => ({ name, runtimeStatus: 'connected', authStatus: 'unsupported', tools: name === 'codex_apps' ? {} : { [`${name}_echo`]: {} }, toolsError: null, httpOrigin: null })), nextCursor: null }
  })
  fake.on('model/list', () => ({
    data: [
      { id: 'fake-codex-model', model: 'fake-codex-model', displayName: 'Fake Codex', description: 'The fake default', hidden: false, isDefault: true, defaultReasoningEffort: 'medium', inputModalities: ['text'], supportedReasoningEfforts: [{ reasoningEffort: 'low', description: 'Fast' }, { reasoningEffort: 'medium', description: 'Balanced' }, { reasoningEffort: 'high', description: 'Deep' }] },
      { id: 'fake-codex-small', model: 'fake-codex-small', displayName: 'Fake Codex Small', description: 'A smaller fake', hidden: false, isDefault: false, defaultReasoningEffort: 'low', inputModalities: ['text'], supportedReasoningEfforts: [{ reasoningEffort: 'low', description: 'Fast' }, { reasoningEffort: 'medium', description: 'Balanced' }, { reasoningEffort: 'high', description: 'Deep' }] }
    ],
    nextCursor: null
  }))
  return handle
}

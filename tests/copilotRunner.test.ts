import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Account, ChatEvent, PermissionAnswer, PermissionRequest, SessionSummary } from '../src/shared/contracts'
import type { SessionEvent } from '../src/shared/sessionState'
import type { CopilotAccountClient } from '../src/main/copilot/connection'
import type { CopilotHost } from '../src/main/sessions/copilot/host'
import type { CopilotRunMode } from '../src/main/sessions/copilot/modes'
import { createCopilotRunner } from '../src/main/sessions/copilot/runner'
import { LINK_TOOLS_OFF_NOTICE, type CopilotLinks } from '../src/main/sessions/copilot/linkTools'
import { linkInstruction } from '../src/main/sessions/codex/linkTools'
import type { CopilotSetup } from '../src/main/sessions/copilot/setup'
import { createDevFakeCopilot } from '../src/main/copilot/devFakeCopilot'
import { createFakeCopilotSessions, type FakeCopilotSessions } from './fakes/fakeCopilotSessions'

// Slice 74a, B3 to B5: the Copilot runner on a fake client and a fake host. Temp folders only.
const account = { id: 'k1', label: 'Test-Copilot', configDir: '/tmp/dozer-test/accounts/k1/copilot', provider: 'copilot' } as Account

async function until(condition: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (condition()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`Timed out waiting for ${what}`)
}

interface Rig {
  fake: FakeCopilotSessions
  summary: SessionSummary
  events: ChatEvent[]
  notices: Array<{ level: string; text: string }>
  results: Array<Extract<ChatEvent, { type: 'turn_result' }>>
  applied: SessionEvent[]
  cards: Array<Omit<PermissionRequest, 'id' | 'sessionId' | 'createdAt'>>
  authFailed: number
  updates: Array<Record<string, unknown>>
  titles: string[]
  answerNext: PermissionAnswer
  hold: boolean
  mode: CopilotRunMode
  folder: string
  runner: ReturnType<typeof createCopilotRunner>
  /** Resolves the card that waits, as the user would. */
  respond(answer: PermissionAnswer): void
}

let root: string
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-copilot-runner-')))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

function rig(init: { mode?: CopilotRunMode; model?: string | null; effort?: string | null; hold?: boolean; hostCards?: 'auto' | 'wait'; open?: (account: Account) => CopilotAccountClient; links?: CopilotLinks; setup?: () => CopilotSetup } = {}): Rig {
  const fake = createFakeCopilotSessions({ hold: init.hold })
  const waiting: Array<(answer: PermissionAnswer) => void> = []
  const r = {
    fake,
    summary: { id: 's1', profileId: 'p1', accountId: 'k1', projectPath: join(root, 'project'), title: 't', titleSource: 'first_message', origin: 'dozer', status: 'working', waitingKind: null, unread: false, needsMeSince: null, model: init.model ?? null, permissionMode: 'default', startedAt: '', endedAt: null, turns: 0, effort: init.effort ?? null, copilotMode: init.mode === 'chat' ? null : (init.mode ?? 'ask') } as SessionSummary,
    events: [] as ChatEvent[],
    notices: [] as Rig['notices'],
    results: [] as Rig['results'],
    applied: [] as SessionEvent[],
    cards: [] as Rig['cards'],
    authFailed: 0,
    updates: [] as Array<Record<string, unknown>>,
    titles: [] as string[],
    answerNext: { kind: 'allow_once' } as PermissionAnswer,
    hold: init.hostCards === 'wait',
    mode: init.mode ?? 'ask',
    folder: join(root, 'project')
  } as unknown as Rig
  r.respond = (answer) => waiting.shift()?.(answer)
  const host: CopilotHost = {
    summary: () => r.summary,
    append: (event) => r.events.push(event),
    turnResult: (event) => {
      r.results.push(event)
      r.events.push(event)
    },
    apply: (event) => {
      r.applied.push(event)
    },
    notice: (level, text) => r.notices.push({ level, text }),
    update: (changes) => {
      r.updates.push(changes as Record<string, unknown>)
      Object.assign(r.summary, changes)
    },
    requestPermission: (request) => {
      r.cards.push(request)
      if (r.hold) return new Promise<PermissionAnswer>((resolve) => waiting.push(resolve))
      return Promise.resolve(r.answerNext)
    },
    authFailed: () => {
      r.authFailed += 1
    },
    setTitle: (title) => r.titles.push(title)
  }
  r.runner = createCopilotRunner({ host, account, open: init.open ?? fake.open, folder: r.folder, run: () => r.mode, now: () => new Date('2026-11-16T10:00:00.000Z'), ...(init.links ? { links: init.links } : {}), ...(init.setup ? { setup: init.setup } : {}) })
  return r
}

describe('B3: the first message and every message', () => {
  it('creates a session in the folder with streaming and the summary model and effort, stores the id before the first send, and replies', async () => {
    const r = rig({ model: 'gpt-x', effort: 'high' })
    await r.runner.send('hello', [])
    await until(() => r.results.length === 1, 'the end of the turn')
    const session = r.fake.sessions[0]!
    expect(r.fake.clientCalls.slice(0, 2)).toEqual(['start', 'createSession'])
    expect(session.config).toMatchObject({ workingDirectory: r.folder, streaming: true, model: 'gpt-x', reasoningEffort: 'high' })
    expect(r.updates[0]).toEqual({ copilotSessionId: session.sessionId })
    expect(r.summary.copilotSessionId).toBe(session.sessionId)
    expect(session.sent[0]).toMatchObject({ prompt: 'hello', agentMode: 'interactive' })
    expect(r.events.find((e) => e.type === 'assistant_message')).toMatchObject({ blocks: [{ type: 'text', text: 'Fake Copilot reply to: hello' }] })
    expect(r.results[0]).toMatchObject({ success: true, numTurns: 1, costUsd: 0, errors: [] })
  })

  it('a session without a model or effort leaves them out of the config', async () => {
    const r = rig()
    await r.runner.send('hi', [])
    expect(r.fake.sessions[0]!.config).not.toHaveProperty('model')
    expect(r.fake.sessions[0]!.config).not.toHaveProperty('reasoningEffort')
  })

  it('sends the agent mode of each of the four modes and of a chat', async () => {
    const expected: Array<[CopilotRunMode, string]> = [['ask', 'interactive'], ['acceptEdits', 'interactive'], ['plan', 'plan'], ['autopilot', 'autopilot'], ['chat', 'interactive']]
    for (const [mode, agentMode] of expected) {
      const r = rig({ mode })
      await r.runner.send('go', [])
      await until(() => r.results.length === 1, `the end of the ${mode} turn`)
      expect(r.fake.sessions[0]!.sent[0]).toMatchObject({ agentMode })
    }
  })

  it('the mode of the summary at send time applies to the next message, and a changed model is set first', async () => {
    const r = rig({ model: 'm1' })
    await r.runner.send('one', [])
    await until(() => r.results.length === 1, 'turn one')
    r.mode = 'plan'
    r.summary.model = 'm2'
    r.summary.effort = 'low'
    await r.runner.send('two', [])
    await until(() => r.results.length === 2, 'turn two')
    const session = r.fake.sessions[0]!
    expect(session.sent[1]).toMatchObject({ agentMode: 'plan' })
    expect(session.calls.filter((c) => c.method === 'setModel').map((c) => c.args)).toEqual([['m2', { reasoningEffort: 'low' }]])
    expect(session.calls.map((c) => c.method)).toEqual(['send', 'setModel', 'send'])
  })

  it('a stored copilot session id resumes after the client ended, and the same session is used for more messages', async () => {
    const r = rig()
    await r.runner.send('one', [])
    await until(() => r.results.length === 1, 'turn one')
    await r.runner.close()
    expect(r.fake.sessions[0]!.disconnected).toBe(true)
    expect(r.fake.stopped).toBe(1)
    await r.runner.send('two', [])
    await until(() => r.results.length === 2, 'turn two')
    expect(r.fake.clientCalls.filter((c) => c === 'resumeSession')).toHaveLength(1)
    expect(r.fake.sessions[1]!.sessionId).toBe(r.fake.sessions[0]!.sessionId)
  })

  it('a client that does not start fails the turn with the notice and stops the client', async () => {
    const r = rig()
    r.fake.failStart(new Error('no runtime here'))
    await r.runner.send('hi', [])
    expect(r.notices).toEqual([{ level: 'error', text: 'Copilot could not start: no runtime here.' }])
    expect(r.results[0]).toMatchObject({ success: false })
    expect(r.fake.stopped).toBe(1)
  })
})

describe('B4: while busy, Stop, failure', () => {
  it('a message while a turn runs steers it with mode immediate', async () => {
    const r = rig({ hold: true })
    await r.runner.send('first', [])
    await r.runner.send('and also this', [])
    expect(r.fake.sessions[0]!.sent.map((m) => m['mode'])).toEqual([undefined, 'immediate'])
    expect(r.fake.sessions[0]!.sent[1]).toMatchObject({ prompt: 'and also this' })
    expect(r.notices).toEqual([])
  })

  it('when the steer is rejected it is sent again with mode enqueue and the notice', async () => {
    const r = rig({ hold: true })
    await r.runner.send('first', [])
    r.fake.sessions[0]!.rejectNextSend(new Error('cannot steer'))
    await r.runner.send('later', [])
    expect(r.fake.sessions[0]!.sent.map((m) => m['mode'])).toEqual([undefined, 'enqueue'])
    expect(r.notices).toEqual([{ level: 'info', text: 'Copilot could not take this message into the running turn; it runs when the turn ends.' }])
  })

  it('Stop aborts, answers a waiting request reject, and the aborted idle appends no turn result', async () => {
    const r = rig({ hold: true, hostCards: 'wait' })
    await r.runner.send('write something', [])
    const session = r.fake.sessions[0]!
    const answer = session.request('write', { fileName: join(r.folder, 'a.txt'), diff: '+a', canOfferSessionApproval: true, intention: 'x' })
    await until(() => r.cards.length === 1, 'the card')
    await r.runner.stop()
    expect(session.calls.some((c) => c.method === 'abort')).toBe(true)
    await expect(answer).resolves.toEqual({ kind: 'reject' })
    const resultsAfterStop = r.results.length
    await until(() => session.calls.length > 0, 'calls')
    await new Promise((resolve) => setTimeout(resolve, 20)) // the fake's aborted idle
    expect(r.results.length).toBe(resultsAfterStop)
    expect(r.results.every((e) => e.success === false)).toBe(true)
  })

  it('a login error ends the turn as failed, tells the user and calls authFailed once', async () => {
    const r = rig({ hold: true })
    await r.runner.send('hi', [])
    const session = r.fake.sessions[0]!
    session.error({ message: 'Execution failed: InvalidArg, No GitHub OAuth token or Copilot HMAC key provided' })
    session.error({ message: 'Execution failed: InvalidArg, No GitHub OAuth token or Copilot HMAC key provided' })
    session.idle()
    const text = "The Copilot login of Test-Copilot is no longer valid. Log in again on the account's screen."
    expect(r.notices.filter((n) => n.text === text)).toEqual([{ level: 'error', text }])
    expect(r.authFailed).toBe(1)
    expect(r.results).toHaveLength(1)
    expect(r.results[0]).toMatchObject({ success: false })
  })

  it('a 401 is a login error too', async () => {
    const r = rig({ hold: true })
    await r.runner.send('hi', [])
    r.fake.sessions[0]!.error({ message: 'Unauthorized', statusCode: 401 })
    r.fake.sessions[0]!.idle()
    expect(r.authFailed).toBe(1)
  })

  it('a quota error sets the usage limit and gives the usage notice; the turn fails', async () => {
    const r = rig({ hold: true })
    await r.runner.send('hi', [])
    r.fake.sessions[0]!.error({ message: 'You have run out of premium requests', errorType: 'quota' })
    r.fake.sessions[0]!.idle()
    expect(r.updates.some((u) => (u['usageLimit'] as { rateLimitType?: string } | null)?.rateLimitType === 'copilot')).toBe(true)
    expect(r.notices[0]!.level).toBe('warn')
    expect(r.results[0]).toMatchObject({ success: false })
  })

  it('a rate limit in the error code counts as a limit, case-insensitively', async () => {
    const r = rig({ hold: true })
    await r.runner.send('hi', [])
    r.fake.sessions[0]!.error({ message: 'slow down', errorType: 'query', errorCode: 'Rate_Limit_Exceeded' })
    r.fake.sessions[0]!.idle()
    expect(r.updates.some((u) => u['usageLimit'] != null)).toBe(true)
  })

  it('any other error gives Copilot: <message> and the idle ends the turn with that error', async () => {
    const r = rig({ hold: true })
    await r.runner.send('hi', [])
    r.fake.sessions[0]!.error({ message: 'the model is overloaded' })
    r.fake.sessions[0]!.idle()
    expect(r.notices).toEqual([{ level: 'error', text: 'Copilot: the model is overloaded' }])
    expect(r.results[0]).toMatchObject({ success: false, errors: ['the model is overloaded'] })
    expect(r.authFailed).toBe(0)
  })

  it('a successful turn clears the usage limit', async () => {
    const r = rig()
    r.summary.usageLimit = { at: 'x', resetsAt: null, rateLimitType: 'copilot', overageDisabledReason: null }
    await r.runner.send('hi', [])
    await until(() => r.results.length === 1, 'the end of the turn')
    expect(r.updates.some((u) => u['usageLimit'] === null)).toBe(true)
  })

  it('the runtime ends during a turn: the status is exited, the notice is shown, and the next send starts a new client and resumes', async () => {
    const r = rig({ hold: true })
    await r.runner.send('hi', [])
    r.fake.crashAll()
    await r.runner.send('are you there', [])
    expect(r.applied).toContain('process_exited')
    expect(r.notices).toContainEqual({ level: 'error', text: 'The Copilot process ended before the turn finished.' })
    const opened = r.fake.opened
    await r.runner.send('again', [])
    expect(r.fake.opened).toBe(opened + 1)
    expect(r.fake.clientCalls).toContain('resumeSession')
  })

  it('close aborts a running turn, disconnects and stops the client; twice is safe', async () => {
    const r = rig({ hold: true })
    await r.runner.send('hi', [])
    await r.runner.close()
    await r.runner.close()
    const session = r.fake.sessions[0]!
    expect(session.calls.map((c) => c.method)).toEqual(['send', 'abort', 'disconnect'])
    expect(r.fake.stopped).toBe(1)
  })

  it('the title Copilot gives goes to the host', async () => {
    const r = rig({ hold: true })
    await r.runner.send('hi', [])
    r.fake.sessions[0]!.emit('session.title_changed', { title: 'Fixing the build' })
    expect(r.titles).toEqual(['Fixing the build'])
  })
})

describe('B4.3 and live output', () => {
  it('shell output is shown for a command that is on screen, throttled into one delta', async () => {
    const r = rig({ hold: true })
    await r.runner.send('count', [])
    r.fake.sessions[0]!.shell('one\n')
    r.fake.sessions[0]!.emit('tool.shell_output', { toolCallId: 'tc-shell', text: 'two\n', stream: 'stdout', sequence: 2 })
    await until(() => r.events.some((e) => e.type === 'tool_output_delta'), 'the live output')
    const deltas = r.events.filter((e): e is Extract<ChatEvent, { type: 'tool_output_delta' }> => e.type === 'tool_output_delta')
    expect(deltas.map((d) => d.text).join('')).toBe('one\ntwo\n')
    expect(r.events.some((e) => e.type === 'assistant_message')).toBe(true)
  })

  it('the deprecated partial result does not show the output twice', async () => {
    const r = rig({ hold: true })
    await r.runner.send('count', [])
    r.fake.sessions[0]!.shell('one\n')
    r.fake.sessions[0]!.emit('tool.execution_partial_result', { toolCallId: 'tc-shell', partialOutput: 'one\n' })
    await until(() => r.events.some((e) => e.type === 'tool_output_delta'), 'the live output')
    await new Promise((resolve) => setTimeout(resolve, 150))
    const deltas = r.events.filter((e): e is Extract<ChatEvent, { type: 'tool_output_delta' }> => e.type === 'tool_output_delta')
    expect(deltas.map((d) => d.text).join('')).toBe('one\n')
  })
})

describe('B5: requests', () => {
  const insideWrite = (folder: string): Record<string, unknown> => ({ fileName: join(folder, 'new.txt'), diff: '+x', canOfferSessionApproval: true, intention: 'make a file' })

  it('autopilot with a write inside the folder answers approve-once without a card', async () => {
    const r = rig({ mode: 'autopilot', hold: true })
    await r.runner.send('go', [])
    const answer = await r.fake.sessions[0]!.request('write', insideWrite(r.folder))
    expect(answer).toEqual({ kind: 'approve-once' })
    expect(r.cards).toHaveLength(0)
  })

  it('ask mode with the same write shows one card with the shown fields, and the answer goes back', async () => {
    const r = rig({ mode: 'ask', hold: true })
    await r.runner.send('go', [])
    r.answerNext = { kind: 'allow_session' }
    const answer = await r.fake.sessions[0]!.request('write', insideWrite(r.folder))
    expect(r.cards).toHaveLength(1)
    expect(r.cards[0]).toMatchObject({ toolName: 'CopilotRequest', hasSuggestions: false, blockedPath: null, decisionReason: 'make a file', input: { kind: 'write', fileName: join(r.folder, 'new.txt'), diff: '+x' } })
    expect(answer).toEqual({ kind: 'approve-for-session', approval: { kind: 'write' } })
  })

  it('the diff of a card is cut to 20,000 characters', async () => {
    const r = rig({ mode: 'ask', hold: true })
    await r.runner.send('go', [])
    await r.fake.sessions[0]!.request('write', { ...insideWrite(r.folder), diff: 'd'.repeat(25_000) })
    const diff = String(r.cards[0]!.input['diff'])
    expect(diff.length).toBe(20_000 + '\n… (cut)'.length)
    expect(diff.endsWith('\n… (cut)')).toBe(true)
  })

  it('a read outside shows a card with the outside path as blocked path; a shell and a url show their fields', async () => {
    const r = rig({ mode: 'ask', hold: true })
    await r.runner.send('go', [])
    const session = r.fake.sessions[0]!
    await session.request('read', { path: '/tmp/x/a.txt', intention: 'look' })
    await session.request('shell', { fullCommandText: 'echo fake', commands: [{ identifier: 'echo' }], possiblePaths: [], possibleUrls: [], canOfferSessionApproval: true, intention: 'say' })
    await session.request('url', { url: 'https://example.com', intention: 'fetch' })
    expect(r.cards.map((c) => c.input)).toEqual([{ kind: 'read', path: '/tmp/x/a.txt' }, { kind: 'shell', command: 'echo fake', canOfferSession: true }, { kind: 'url', url: 'https://example.com' }])
    expect(r.cards[0]!.blockedPath).toBe('/tmp/x/a.txt')
  })

  it('an unknown kind is denied with a notice of the same text, and a chat denies a write with its text', async () => {
    const r = rig({ mode: 'ask', hold: true })
    await r.runner.send('go', [])
    const answer = await r.fake.sessions[0]!.request('custom-tool')
    expect(answer).toEqual({ kind: 'reject', feedback: 'Dozer does not handle custom-tool requests yet.' })
    expect(r.notices).toEqual([{ level: 'info', text: 'Dozer does not handle custom-tool requests yet.' }])
    const chat = rig({ mode: 'chat', hold: true })
    await chat.runner.send('go', [])
    expect(await chat.fake.sessions[0]!.request('write', insideWrite(chat.folder))).toEqual({ kind: 'reject', feedback: 'This is a read-only chat: it does not change files.' })
    expect(chat.cards).toHaveLength(0)
  })

  it('an allowed read inside the folder needs no card', async () => {
    const r = rig({ mode: 'ask', hold: true })
    await r.runner.send('go', [])
    expect(await r.fake.sessions[0]!.request('read', { path: join(r.folder, 'a.txt') })).toEqual({ kind: 'approve-once' })
    expect(r.cards).toHaveLength(0)
  })

  it('a deny with a note sends it as feedback; a Stop answer rejects and stops the turn', async () => {
    const r = rig({ mode: 'ask', hold: true })
    await r.runner.send('go', [])
    r.answerNext = { kind: 'deny', note: 'not that file' }
    expect(await r.fake.sessions[0]!.request('write', insideWrite(r.folder))).toEqual({ kind: 'reject', feedback: 'not that file' })
    r.answerNext = { kind: 'stop' }
    expect(await r.fake.sessions[0]!.request('write', insideWrite(r.folder))).toEqual({ kind: 'reject' })
    await until(() => r.fake.sessions[0]!.calls.some((c) => c.method === 'abort'), 'the abort after a Stop answer')
    await until(() => r.applied.includes('interrupt'), 'the interrupt')
  })

  it('an approved plan answers approved with the interactive action and the mode becomes ask', async () => {
    const r = rig({ mode: 'plan', hold: true })
    await r.runner.send('plan it', [])
    const answer = await r.fake.sessions[0]!.planExit()
    expect(r.cards[0]).toMatchObject({ toolName: 'ExitPlanMode', input: { plan: 'Step 1' } })
    expect(answer).toEqual({ approved: true, selectedAction: 'interactive' })
    expect(r.summary.copilotMode).toBe('ask')
  })

  it('a denied plan sends the note, or Keep planning.', async () => {
    const r = rig({ mode: 'plan', hold: true })
    await r.runner.send('plan it', [])
    r.answerNext = { kind: 'deny', note: 'add tests' }
    expect(await r.fake.sessions[0]!.planExit()).toEqual({ approved: false, feedback: 'add tests' })
    r.answerNext = { kind: 'deny' }
    expect(await r.fake.sessions[0]!.planExit({ planContent: undefined, summary: 'S' })).toEqual({ approved: false, feedback: 'Keep planning.' })
    expect(r.cards[1]).toMatchObject({ input: { plan: 'S' } })
    expect(r.summary.copilotMode).toBe('plan')
  })

  it('a question answered Blue gives the answer and wasFreeform false; a written answer is freeform; a skipped one says so', async () => {
    const r = rig({ hold: true })
    await r.runner.send('ask me', [])
    r.answerNext = { kind: 'answer', updatedInput: { answers: { 'Which color?': 'Blue' } } }
    expect(await r.fake.sessions[0]!.ask('Which color?', ['Red', 'Blue'])).toEqual({ answer: 'Blue', wasFreeform: false })
    expect(r.cards[0]).toMatchObject({ toolName: 'AskUserQuestion', input: { questions: [{ question: 'Which color?', header: 'Copilot asks', multiSelect: false, options: [{ label: 'Red', description: '' }, { label: 'Blue', description: '' }] }] } })
    r.answerNext = { kind: 'answer', updatedInput: { answers: { 'Which color?': 'Green' } } }
    expect(await r.fake.sessions[0]!.ask('Which color?', ['Red', 'Blue'])).toEqual({ answer: 'Green', wasFreeform: true })
    r.answerNext = { kind: 'deny', skipped: true, note: 'x' }
    expect(await r.fake.sessions[0]!.ask('Which color?')).toEqual({ answer: 'The user skipped this question.', wasFreeform: true })
  })
})

describe('B13.2: the dev fake (DOZER_FAKE_COPILOT=1) drives the runner', () => {
  const devRig = (mode: CopilotRunMode): Rig => rig({ mode, hostCards: 'wait', open: createDevFakeCopilot({ env: { DOZER_HOME: root } }).open })

  it('replies with the first 60 characters of the prompt', async () => {
    const r = devRig('ask')
    await r.runner.send('hello', [])
    await until(() => r.results.length === 1, 'the end of the turn')
    expect(r.events.find((e) => e.type === 'assistant_message')).toMatchObject({ blocks: [{ type: 'text', text: 'Fake Copilot reply to: hello' }] })
    await r.runner.close()
  })

  it('write-file asks a write request for <folder>/fake.txt; allowing it ends the reply, rejecting it says so', async () => {
    const r = devRig('ask')
    await r.runner.send('write-file please', [])
    await until(() => r.cards.length === 1, 'the card')
    expect(r.cards[0]!.input).toMatchObject({ kind: 'write', fileName: join(r.folder, 'fake.txt') })
    r.respond({ kind: 'allow_once' })
    await until(() => r.results.length === 1, 'the end of the turn')
    expect(r.results[0]).toMatchObject({ success: true })
    await r.runner.send('write-file again', [])
    await until(() => r.cards.length === 2, 'the second card')
    r.respond({ kind: 'deny', note: 'no files today' })
    await until(() => r.results.length === 2, 'the second end')
    expect(JSON.stringify(r.events)).toContain('refused: no files today')
    await r.runner.close()
  })

  it('autopilot writes without a card, and count-live can be stopped', async () => {
    const r = devRig('autopilot')
    await r.runner.send('write-file please', [])
    await until(() => r.results.length === 1, 'the end of the autopilot turn')
    expect(r.cards).toHaveLength(0)
    await r.runner.send('count-live', [])
    await until(() => r.events.some((e) => e.type === 'tool_output_delta'), 'the live output')
    await r.runner.stop()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(r.results).toHaveLength(1) // the aborted idle ends nothing
    expect(r.events.filter((e) => e.type === 'turn_result')[1]).toMatchObject({ success: false, errors: ['Interrupted by the user'] }) // the line of the Stop
    await r.runner.close()
  })
})

describe('slice 83a, B2: the link tools of the session', () => {
  const links = (nest = true): CopilotLinks => ({ nest, message: false, call: async () => ({ text: 'T', isError: false }) })
  const toolNames = (config: Record<string, unknown>): string[] => ((config['tools'] as Array<{ name: string }> | undefined) ?? []).map((t) => t.name)

  it('createSession gets the three tools and the instruction as appended system message; without links neither key; a resume carries the same tools', async () => {
    const r = rig({ links: links(true) })
    await r.runner.send('hi', [])
    await until(() => r.results.length === 1, 'the turn')
    const config = r.fake.sessions[0]!.config
    expect(toolNames(config)).toEqual(['read_session', 'wait_for_session', 'start_session', 'list_spaces', 'list_profiles', 'mark_session_done'])
    expect(config['systemMessage']).toEqual({ mode: 'append', content: linkInstruction({ nest: true }) })
    expect(config['enableConfigDiscovery']).toBe(false)
    expect(config).not.toHaveProperty('trustWorkingDirectory')

    const plain = rig()
    await plain.runner.send('hi', [])
    await until(() => plain.results.length === 1, 'the plain turn')
    expect(plain.fake.sessions[0]!.config).not.toHaveProperty('tools')
    expect(plain.fake.sessions[0]!.config).not.toHaveProperty('systemMessage')

    await r.runner.close()
    await r.runner.send('again', []) // the stored id resumes
    await until(() => r.results.length === 2, 'the resumed turn')
    expect(r.fake.clientCalls).toContain('resumeSession')
    const resumed = r.fake.sessions[1]!.config
    expect(toolNames(resumed)).toEqual(['read_session', 'wait_for_session', 'start_session', 'list_spaces', 'list_profiles', 'mark_session_done'])
    expect(resumed['enableConfigDiscovery']).toBe(false)
  })

  it('nest false gives two tools and the instruction without the start sentence', async () => {
    const r = rig({ links: links(false) })
    await r.runner.send('hi', [])
    expect(toolNames(r.fake.sessions[0]!.config)).toEqual(['read_session', 'wait_for_session'])
    expect((r.fake.sessions[0]!.config['systemMessage'] as { content: string }).content).toBe(linkInstruction({ nest: false }))
  })

  it('the instruction is appended after the setup system message, never replacing it', async () => {
    const setup = (): CopilotSetup => ({ session: { mcpOAuthTokenStorage: 'in-memory', enableConfigDiscovery: false, systemMessage: { mode: 'append', content: 'SHARED CLAUDE.md' } }, skillRoots: [], notices: [] })
    const r = rig({ links: links(true), setup })
    await r.runner.send('hi', [])
    const content = (r.fake.sessions[0]!.config['systemMessage'] as { content: string }).content
    expect(content.startsWith('SHARED CLAUDE.md')).toBe(true)
    expect(content.endsWith(linkInstruction({ nest: true }))).toBe(true)
  })

  it('a tool call through the SDK handler reaches links.call and answers a success result', async () => {
    const r = rig({ links: links(true), hold: true })
    await r.runner.send('hi', [])
    const out = await r.fake.sessions[0]!.callTool('read_session', { link: 'dozer://session/x' })
    expect(out).toEqual({ textResultForLlm: 'T', resultType: 'success' })
  })

  it('Stop aborts a call in flight and the next call starts with a fresh signal', async () => {
    const signals: AbortSignal[] = []
    const r = rig({ hold: true, links: { nest: true, message: false, call: async (_tool, _args, signal) => {
        signals.push(signal!)
        return { text: 'T', isError: false }
      }
    } })
    await r.runner.send('hi', [])
    await r.fake.sessions[0]!.callTool('wait_for_session', { link: 'l' })
    await r.runner.stop()
    expect(signals[0]!.aborted).toBe(true)
    await r.fake.sessions[0]!.callTool('wait_for_session', { link: 'l' })
    expect(signals[1]!.aborted).toBe(false)
  })

  it('a JSON-RPC error answer repeats the create without the tools, once, with one warning; another error is not repeated', async () => {
    const r = rig({ links: links(true) })
    r.fake.rejectTools(Object.assign(new Error('bad tools'), { code: -32602 }))
    await r.runner.send('hello', [])
    await until(() => r.results.length === 1, 'the turn')
    expect(r.fake.clientCalls.filter((c) => c === 'createSession')).toHaveLength(2)
    expect(r.fake.sessions).toHaveLength(1)
    expect(r.fake.sessions[0]!.config).not.toHaveProperty('tools')
    expect(r.fake.sessions[0]!.config).not.toHaveProperty('systemMessage')
    expect(r.fake.sessions[0]!.config['enableConfigDiscovery']).toBe(false)
    expect(r.results[0]).toMatchObject({ success: true })
    expect(r.notices.filter((n) => n.text === LINK_TOOLS_OFF_NOTICE)).toEqual([{ level: 'warn', text: LINK_TOOLS_OFF_NOTICE }])
    await r.runner.send('again', [])
    await until(() => r.results.length === 2, 'the second turn')
    expect(r.notices.filter((n) => n.text === LINK_TOOLS_OFF_NOTICE)).toHaveLength(1)

    const other = rig({ links: links(true) })
    other.fake.rejectTools(new Error('connection refused'))
    await other.runner.send('hello', [])
    await until(() => other.results.length === 1, 'the failed turn')
    expect(other.fake.clientCalls.filter((c) => c === 'createSession')).toHaveLength(1)
    expect(other.results[0]).toMatchObject({ success: false })
    expect(other.notices.some((n) => n.text === LINK_TOOLS_OFF_NOTICE)).toBe(false)
  })

  it('the retry without tools keeps the setup system message (the shared CLAUDE.md) and drops only the tools and the link instruction', async () => {
    const setup = (): CopilotSetup => ({ session: { mcpOAuthTokenStorage: 'in-memory', enableConfigDiscovery: false, systemMessage: { mode: 'append', content: 'SHARED' } }, skillRoots: [], notices: [] })
    const r = rig({ links: links(true), setup })
    r.fake.rejectTools(Object.assign(new Error('bad tools'), { code: -32602 }))
    await r.runner.send('hello', [])
    await until(() => r.results.length === 1, 'the turn')
    const config = r.fake.sessions[0]!.config
    expect(config['systemMessage']).toEqual({ mode: 'append', content: 'SHARED' })
    expect(config).not.toHaveProperty('tools')
    expect(config['enableConfigDiscovery']).toBe(false)
    expect(config).not.toHaveProperty('trustWorkingDirectory')
  })

  it('the retry without tools of a resume keeps enableConfigDiscovery false and the stored id', async () => {
    const r = rig({ links: links(true) })
    await r.runner.send('one', [])
    await until(() => r.results.length === 1, 'turn one')
    await r.runner.close()
    r.fake.rejectTools(Object.assign(new Error('bad'), { code: -32601 }))
    await r.runner.send('two', [])
    await until(() => r.results.length === 2, 'turn two')
    expect(r.fake.clientCalls.filter((c) => c === 'resumeSession')).toHaveLength(2)
    const last = r.fake.sessions.at(-1)!
    expect(last.config).not.toHaveProperty('tools')
    expect(last.config['enableConfigDiscovery']).toBe(false)
    expect(last.config).not.toHaveProperty('trustWorkingDirectory')
  })

  it('a DozerLink result longer than 2,000 characters is cut to 2,000; a shell result is not', async () => {
    const r = rig({ hold: true })
    await r.runner.send('hi', [])
    const session = r.fake.sessions[0]!
    session.emit('tool.execution_start', { toolCallId: 'l1', toolName: 'read_session', arguments: { link: 'dozer://session/a' } })
    session.emit('tool.execution_complete', { toolCallId: 'l1', success: true, result: { content: 'x'.repeat(5000) } })
    session.emit('tool.execution_start', { toolCallId: 's1', toolName: 'bash', arguments: { command: 'echo' }, shellToolInfo: { displayCommand: 'echo', hasWriteFileRedirection: false, possiblePaths: [] } })
    session.emit('tool.execution_complete', { toolCallId: 's1', success: true, result: { content: 'y'.repeat(5000) } })
    const results = r.events.filter((e): e is Extract<ChatEvent, { type: 'tool_result' }> => e.type === 'tool_result')
    expect(results.find((e) => e.toolUseId === 'l1')!.content).toHaveLength(2000)
    expect(results.find((e) => e.toolUseId === 's1')!.content).toHaveLength(5000)
  })
})

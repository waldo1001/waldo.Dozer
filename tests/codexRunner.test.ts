import { describe, expect, it } from 'vitest'
import type { Account, ChatEvent, PermissionAnswer, PermissionRequest, SessionSummary } from '../src/shared/contracts'
import { transition, type SessionEvent } from '../src/shared/sessionState'
import { createDevFakeCodex } from '../src/main/codex/devFakeCodex'
import { createCodexRunner, type CodexRunner } from '../src/main/sessions/codex/runner'
import type { CodexHost } from '../src/main/sessions/codex/host'
import type { UserInput } from '../src/main/sessions/codex/translate'
import { createFakeCodex, type FakeCodex } from './fakes/fakeCodex'
import { scriptThreads, type ThreadScript, type ThreadsHandle } from './fakes/fakeCodexThreads'

// Slice 68a, B3 to B5: the runner against a fake app-server and a fake host. No process, no network.

const account: Account = {
  id: 'x1',
  label: 'Test-Codex',
  configDir: '/tmp/claunes-test/accounts/x1/codex',
  provider: 'codex',
  lastAccountEmail: null,
  lastAuthState: 'logged_in',
  lastAuthCheckedAt: null,
  createdAt: '2026-11-14T10:00:00.000Z',
  deletedAt: null
}

/** A clock the test turns by hand: what the runner schedules runs when `fire()` is called. */
interface ManualTimers {
  set(fn: () => void, ms: number): number
  clear(handle: unknown): void
  fire(): void
  scheduled(): number
}
function manualTimers(): ManualTimers {
  const waiting = new Map<number, () => void>()
  let next = 0
  return {
    set: (fn) => {
      next += 1
      waiting.set(next, fn)
      return next
    },
    clear: (handle) => void waiting.delete(handle as number),
    fire: () => {
      const fns = [...waiting.values()]
      waiting.clear()
      for (const fn of fns) fn()
    },
    scheduled: () => waiting.size
  }
}

const text = (value: string): UserInput[] => [{ type: 'text', text: value, text_elements: [] }]

async function waitFor(condition: () => boolean, what = 'condition'): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (condition()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`Timed out waiting for ${what}`)
}

function makeHost(initial: Partial<SessionSummary> = {}) {
  const summary: SessionSummary = {
    id: 's1',
    profileId: 'p1',
    accountId: 'x1',
    projectPath: '/tmp/project',
    title: 'T',
    titleSource: 'first_message',
    origin: 'claunes',
    status: 'working',
    waitingKind: null,
    unread: false,
    needsMeSince: null,
    model: null,
    permissionMode: 'default',
    codexMode: 'workspace',
    startedAt: '2026-11-14T10:00:00.000Z',
    endedAt: null,
    turns: 0,
    ...initial
  }
  const log = {
    appended: [] as ChatEvent[],
    results: [] as Array<Extract<ChatEvent, { type: 'turn_result' }>>,
    applied: [] as SessionEvent[],
    notices: [] as Array<{ level: string; text: string }>,
    updates: [] as Array<Record<string, unknown>>,
    permissions: [] as Array<{ request: Omit<PermissionRequest, 'id' | 'sessionId' | 'createdAt'>; answer: (a: PermissionAnswer) => void }>,
    authFailed: 0,
    titles: [] as string[]
  }
  const host: CodexHost = {
    summary: () => summary,
    append: (event) => void log.appended.push(event),
    turnResult: (event) => {
      log.results.push(event)
      summary.status = transition(summary.status, event.success ? 'turn_finished' : 'turn_failed')
    },
    apply: (event) => {
      log.applied.push(event)
      summary.status = transition(summary.status, event)
    },
    notice: (level, noticeText) => void log.notices.push({ level, text: noticeText }),
    update: (changes) => {
      log.updates.push(changes)
      Object.assign(summary, changes)
    },
    requestPermission: (request) =>
      new Promise<PermissionAnswer>((resolve) => {
        log.permissions.push({ request, answer: resolve })
      }),
    authFailed: () => void (log.authFailed += 1),
    setTitle: (title) => void log.titles.push(title)
  }
  return { host, summary, log }
}

function rig(options: { summary?: Partial<SessionSummary>; script?: Partial<ThreadScript>; connect?: () => never; timers?: ManualTimers } = {}) {
  const h = makeHost(options.summary)
  const fakes: Array<{ fake: FakeCodex; threads: ThreadsHandle; stopped: boolean }> = []
  const runner: CodexRunner = createCodexRunner({
    host: h.host,
    account,
    version: '9.9.9',
    now: () => new Date('2026-11-14T10:00:00.000Z'),
    ...(options.timers ? { timers: options.timers } : {}),
    connect: () => {
      if (options.connect) return options.connect()
      const fake = createFakeCodex()
      const entry = { fake, threads: scriptThreads(fake, options.script), stopped: false }
      fakes.push(entry)
      return {
        transport: fake.transport,
        stop: async () => {
          entry.stopped = true
          fake.end('exit 0')
        }
      }
    }
  })
  return { ...h, runner, fakes, first: () => fakes[0]! }
}

describe('B3: threads and turns', () => {
  it('the first send starts a thread in the project folder, then a turn; the thread id is stored before the turn', async () => {
    const r = rig()
    await r.runner.send(text('hello'))
    const { fake, threads } = r.first()
    expect(fake.received.filter((m) => m.kind !== 'response').map((m) => m.method)).toEqual(['initialize', 'initialized', 'thread/start', 'turn/start'])
    expect(fake.received.find((m) => m.method === 'initialize')?.params).toMatchObject({ clientInfo: { name: 'claunes_agents', version: '9.9.9' }, capabilities: { experimentalApi: true } })
    expect(threads.threadStarts[0]).toEqual({ cwd: '/tmp/project', sandbox: 'workspace-write', approvalPolicy: 'on-request' })
    expect(r.log.updates[0]).toEqual({ codexThreadId: 'thr-1', model: null })
    expect(threads.turnStarts[0]).toMatchObject({
      threadId: 'thr-1',
      input: [{ type: 'text', text: 'hello' }],
      approvalPolicy: 'on-request',
      sandboxPolicy: { type: 'workspaceWrite', networkAccess: false },
      collaborationMode: { mode: 'default', settings: { model: 'fake-codex-model', reasoning_effort: null, developer_instructions: null } }
    })
    await r.runner.close()
  })

  it('a turn streams the reply and ends as a successful turn result without cost', async () => {
    const r = rig()
    await r.runner.send(text('hello'))
    await waitFor(() => r.log.results.length === 1, 'the turn result')
    expect(r.log.appended.find((e) => e.type === 'assistant_message')).toMatchObject({ blocks: [{ type: 'text', text: 'Fake Codex reply to: hello' }], model: 'fake-codex-model' })
    expect(r.log.results[0]).toMatchObject({ success: true, numTurns: 1, costUsd: 0, durationMs: 12, errors: [] })
    await r.runner.close()
  })

  it('model, effort and mode of the session go with every turn', async () => {
    const r = rig({ summary: { model: 'fake-codex-small', effort: 'high', codexMode: 'plan' } })
    await r.runner.send(text('plan it'))
    expect(r.first().threads.threadStarts[0]).toMatchObject({ model: 'fake-codex-small', sandbox: 'read-only', approvalPolicy: 'on-request' })
    expect(r.first().threads.turnStarts[0]).toMatchObject({
      model: 'fake-codex-small',
      effort: 'high',
      sandboxPolicy: { type: 'readOnly', networkAccess: false },
      collaborationMode: { mode: 'plan', settings: { model: 'fake-codex-small', reasoning_effort: 'high' } }
    })
    await r.runner.close()
  })

  it('a session without a Codex mode is a chat: read-only and never asking', async () => {
    const r = rig({ summary: { codexMode: null } })
    await r.runner.send(text('hi'))
    expect(r.first().threads.threadStarts[0]).toMatchObject({ sandbox: 'read-only', approvalPolicy: 'never' })
    expect(r.first().threads.turnStarts[0]).toMatchObject({ approvalPolicy: 'never', sandboxPolicy: { type: 'readOnly' } })
    await r.runner.close()
  })

  it('a stored thread is resumed, not started again', async () => {
    const r = rig({ summary: { codexThreadId: 'thr-9' } })
    await r.runner.send(text('again'))
    const { threads } = r.first()
    expect(threads.threadStarts).toHaveLength(0)
    expect(threads.threadResumes[0]).toMatchObject({ threadId: 'thr-9', cwd: '/tmp/project', sandbox: 'workspace-write', approvalPolicy: 'on-request' })
    expect(threads.turnStarts[0]).toMatchObject({ threadId: 'thr-9' })
    await r.runner.close()
  })

  it('a notification of another thread is dropped', async () => {
    const r = rig()
    await r.runner.send(text('hello'))
    await waitFor(() => r.log.results.length === 1)
    const before = r.log.appended.length
    r.first().fake.notify('item/completed', { threadId: 'other', turnId: 'x', completedAtMs: 1, item: { type: 'agentMessage', id: 'zz', text: 'stray' } })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(r.log.appended).toHaveLength(before)
    await r.runner.close()
  })

  it('a thread name from Codex becomes the title', async () => {
    const r = rig()
    await r.runner.send(text('hello'))
    r.first().fake.notify('thread/name/updated', { threadId: 'thr-1', threadName: 'Named by Codex' })
    await waitFor(() => r.log.titles.length === 1)
    expect(r.log.titles).toEqual(['Named by Codex'])
    await r.runner.close()
  })

  it('a failed turn is a failed turn result with the message of Codex', async () => {
    const r = rig({ script: { hold: true } })
    await r.runner.send(text('hello'))
    await waitFor(() => r.first().threads.activeTurnId() !== null)
    r.first().threads.finishTurn('failed', { message: 'It broke' })
    await waitFor(() => r.log.results.length === 1)
    expect(r.log.results[0]).toMatchObject({ success: false, errors: ['It broke'] })
    await r.runner.close()
  })
})

describe('B1.5: a start that fails', () => {
  it('ends the turn as failed with the notice and starts nothing', async () => {
    const r = rig({
      connect: () => {
        throw new Error('spawn ENOENT')
      }
    })
    await r.runner.send(text('hello'))
    expect(r.log.notices).toEqual([{ level: 'error', text: 'Codex could not start: spawn ENOENT.' }])
    expect(r.log.results).toHaveLength(1)
    expect(r.log.results[0]).toMatchObject({ success: false })
  })

  it('stops the process when the handshake fails', async () => {
    const fake = createFakeCodex()
    fake.on('initialize', () => {
      throw new Error('handshake refused')
    })
    let stopped = false
    const h = makeHost()
    const runner = createCodexRunner({ host: h.host, account, version: '1', connect: () => ({ transport: fake.transport, stop: async () => void (stopped = true) }) })
    await runner.send(text('hello'))
    expect(h.log.notices[0]?.text).toBe('Codex could not start: handshake refused.')
    expect(stopped).toBe(true)
  })
})

describe('B4: mid-turn, Stop, failure', () => {
  it('a message while a turn runs is steered into it with the id of the running turn', async () => {
    const r = rig({ script: { hold: true } })
    await r.runner.send(text('first'))
    await waitFor(() => r.first().threads.activeTurnId() === 'turn-1')
    await new Promise((resolve) => setTimeout(resolve, 10)) // turn/started has arrived
    await r.runner.send(text('second'))
    expect(r.first().threads.steers).toEqual([{ threadId: 'thr-1', input: [{ type: 'text', text: 'second', text_elements: [] }], expectedTurnId: 'turn-1' }])
    expect(r.first().threads.turnStarts).toHaveLength(1)
    await r.runner.close()
  })

  it('a refused steer is queued, with a notice, and sent as one turn when the turn ends', async () => {
    const r = rig({ script: { hold: true, refuseSteer: true } })
    await r.runner.send(text('first'))
    await new Promise((resolve) => setTimeout(resolve, 10))
    await r.runner.send(text('second'))
    await r.runner.send(text('third'))
    expect(r.log.notices.filter((n) => n.text === 'Codex could not take this message into the running turn; it is sent when the turn ends.')).toHaveLength(2)
    expect(r.first().threads.turnStarts).toHaveLength(1)
    r.first().threads.finishTurn()
    await waitFor(() => r.first().threads.turnStarts.length === 2, 'the queued turn')
    expect(r.first().threads.turnStarts[1]).toMatchObject({ input: [{ type: 'text', text: 'second\n\nthird' }] })
    expect(r.log.applied).toContain('send')
    expect(r.summary.status).toBe('working')
    await r.runner.close()
  })

  it('stop interrupts the running turn and then ends nothing by itself', async () => {
    const r = rig({ script: { hold: true } })
    await r.runner.send(text('first'))
    await new Promise((resolve) => setTimeout(resolve, 10))
    await r.runner.stop()
    expect(r.first().threads.interrupts).toEqual([{ threadId: 'thr-1', turnId: 'turn-1' }])
    await new Promise((resolve) => setTimeout(resolve, 30)) // the turn ends interrupted
    expect(r.log.results).toHaveLength(0)
    expect(r.log.applied).not.toContain('interrupt')
    await r.runner.close()
  })

  it('an interrupted turn that nobody stopped (a card answered Stop) applies interrupt', async () => {
    const r = rig({ script: { hold: true } })
    await r.runner.send(text('first'))
    await new Promise((resolve) => setTimeout(resolve, 10))
    r.first().threads.finishTurn('interrupted')
    await waitFor(() => r.log.applied.includes('interrupt'))
    expect(r.summary.status).toBe('idle')
    expect(r.log.results).toHaveLength(0)
    await r.runner.close()
  })

  it('the first 401 interrupts the turn, tells the host once, shows the login notice and fails the turn', async () => {
    const r = rig({ script: { hold: true } })
    await r.runner.send(text('first'))
    await new Promise((resolve) => setTimeout(resolve, 10))
    const { threads } = r.first()
    threads.fail({ responseStreamDisconnected: { httpStatusCode: 401 } }, { willRetry: true })
    await waitFor(() => r.log.authFailed === 1)
    threads.fail({ httpConnectionFailed: { httpStatusCode: 401 } }, { willRetry: false })
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(threads.interrupts).toHaveLength(1)
    expect(r.log.authFailed).toBe(1)
    expect(r.log.notices.filter((n) => n.level === 'error' && n.text === "The Codex login of Test-Codex is no longer valid. Log in again on the account's screen.")).toHaveLength(1)
    expect(r.log.results).toHaveLength(1)
    expect(r.log.results[0]).toMatchObject({ success: false })
    await r.runner.close()
  })

  it('usageLimitExceeded stores the limit with the reset of the last rate limit update and names it in a notice', async () => {
    const r = rig({ script: { hold: true } })
    await r.runner.send(text('first'))
    await new Promise((resolve) => setTimeout(resolve, 10))
    r.first().fake.notify('account/rateLimits/updated', { rateLimits: { primary: { usedPercent: 100, windowDurationMins: 43200, resetsAt: 1_795_000_000 }, secondary: null } })
    r.first().threads.fail('usageLimitExceeded')
    await waitFor(() => r.log.updates.some((u) => 'usageLimit' in u))
    const limit = r.summary.usageLimit
    expect(limit).toMatchObject({ rateLimitType: 'codex', resetsAt: new Date(1_795_000_000 * 1000).toISOString() })
    expect(r.log.notices.some((n) => n.level === 'warn' && n.text.startsWith('Out of usage:'))).toBe(true)
    await r.runner.close()
  })

  it('a successful turn clears the usage limit', async () => {
    const r = rig({ summary: { usageLimit: { at: 'x', resetsAt: null, rateLimitType: 'codex', overageDisabledReason: null } } })
    await r.runner.send(text('hello'))
    await waitFor(() => r.log.results.length === 1)
    expect(r.summary.usageLimit).toBeNull()
    await r.runner.close()
  })

  it('an error that will be retried shows nothing; one that will not shows the message', async () => {
    const r = rig({ script: { hold: true } })
    await r.runner.send(text('first'))
    await new Promise((resolve) => setTimeout(resolve, 10))
    r.first().threads.fail({ httpConnectionFailed: { httpStatusCode: 500 } }, { willRetry: true, message: 'Reconnecting 1/5' })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(r.log.notices).toEqual([])
    r.first().threads.fail('other', { willRetry: false, message: 'It went wrong' })
    await waitFor(() => r.log.notices.length === 1)
    expect(r.log.notices[0]).toEqual({ level: 'error', text: 'Codex: It went wrong' })
    await r.runner.close()
  })

  it('the process ending during a turn fails the turn, and the next send starts a new process that resumes the thread', async () => {
    const r = rig({ script: { hold: true } })
    await r.runner.send(text('first'))
    await new Promise((resolve) => setTimeout(resolve, 10))
    r.first().fake.end('exit 1')
    await waitFor(() => r.log.applied.includes('process_exited'))
    expect(r.log.notices).toContainEqual({ level: 'error', text: 'The Codex process ended before the turn finished.' })
    r.summary.status = 'working' // the manager's send of the next message
    await r.runner.send(text('again'))
    expect(r.fakes).toHaveLength(2)
    expect(r.fakes[1]!.threads.threadResumes[0]).toMatchObject({ threadId: 'thr-1' })
    expect(r.fakes[1]!.threads.turnStarts[0]).toMatchObject({ threadId: 'thr-1' })
    await r.runner.close()
  })

  it('close stops the process and is safe twice', async () => {
    const r = rig()
    await r.runner.send(text('hello'))
    await r.runner.close()
    await r.runner.close()
    expect(r.first().stopped).toBe(true)
    expect(r.log.applied).not.toContain('process_exited')
  })
})

describe('Stop while a turn is still starting (FIX round 1)', () => {
  it('Stop during thread/start: no turn is started afterwards', async () => {
    const r = rig({ script: { threadDelayMs: 60 } })
    const sending = r.runner.send(text('first'))
    await waitFor(() => r.fakes.length === 1 && r.first().threads.threadStarts.length === 1, 'thread/start')
    await r.runner.stop()
    await sending
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(r.first().threads.turnStarts).toHaveLength(0)
    expect(r.first().threads.interrupts).toHaveLength(0)
    expect(r.log.results).toHaveLength(0)
    await r.runner.close()
  })

  it('Stop during thread/resume of a stored thread: no turn is started afterwards', async () => {
    const r = rig({ summary: { codexThreadId: 'thr-9' }, script: { threadDelayMs: 60 } })
    const sending = r.runner.send(text('first'))
    await waitFor(() => r.fakes.length === 1 && r.first().threads.threadResumes.length === 1, 'thread/resume')
    await r.runner.stop()
    await sending
    expect(r.first().threads.turnStarts).toHaveLength(0)
    await r.runner.close()
  })

  it('Stop while the turn/start answer is on its way: the turn is interrupted when it appears and never becomes the active one', async () => {
    const r = rig({ script: { hold: true, turnStartDelayMs: 60 } })
    const sending = r.runner.send(text('first'))
    await waitFor(() => r.fakes.length === 1 && r.first().threads.turnStarts.length === 1, 'turn/start')
    await r.runner.stop()
    await sending
    await waitFor(() => r.first().threads.interrupts.length === 1, 'the interrupt of the orphan turn')
    expect(r.first().threads.interrupts[0]).toEqual({ threadId: 'thr-1', turnId: 'turn-1' })
    await new Promise((resolve) => setTimeout(resolve, 40)) // turn/started and turn/completed of the orphan arrive
    expect(r.log.results).toHaveLength(0)
    // The next message starts a turn of its own: it is not steered into the orphan.
    await r.runner.send(text('second'))
    expect(r.first().threads.steers).toHaveLength(0)
    expect(r.first().threads.turnStarts).toHaveLength(2)
    await r.runner.close()
  })

  it('Stop when turn/started arrives before the turn/start answer: still interrupted once', async () => {
    const r = rig({ script: { hold: true } })
    await r.runner.send(text('first'))
    await new Promise((resolve) => setTimeout(resolve, 10))
    await r.runner.stop()
    expect(r.first().threads.interrupts).toHaveLength(1)
    await r.runner.close()
  })
})

describe('what is open when a turn is cut short (release 0.8.0)', () => {
  /** A held turn with a half-streamed agent message, a half-streamed reasoning and a running command, as Codex has them when Stop comes. */
  async function openTurn() {
    const r = rig({ script: { hold: true } })
    await r.runner.send(text('count slowly'))
    await new Promise((resolve) => setTimeout(resolve, 10))
    const { fake } = r.first()
    const base = { threadId: 'thr-1', turnId: 'turn-1' }
    fake.notify('item/started', { ...base, startedAtMs: 1, item: { type: 'agentMessage', id: 'm9', text: '', phase: null } })
    fake.notify('item/agentMessage/delta', { ...base, itemId: 'm9', delta: "I'll print each number " })
    fake.notify('item/agentMessage/delta', { ...base, itemId: 'm9', delta: 'in sequence' })
    fake.notify('item/reasoning/summaryTextDelta', { ...base, itemId: 'r9', delta: 'Thinking it over', summaryIndex: 0 })
    fake.notify('item/started', { ...base, startedAtMs: 1, item: { type: 'commandExecution', id: 'c1', command: 'for i in 1 2 3; do echo $i; sleep 1; done', status: 'inProgress' } })
    fake.notify('item/started', { ...base, startedAtMs: 1, item: { type: 'commandExecution', id: 'c2', command: 'echo done-early', status: 'inProgress' } })
    fake.notify('item/completed', { ...base, completedAtMs: 2, item: { type: 'commandExecution', id: 'c2', command: 'echo done-early', status: 'completed', exitCode: 0, aggregatedOutput: 'done-early\n' } })
    await waitFor(() => r.log.appended.some((e) => e.type === 'tool_result' && e.toolUseId === 'c2'), 'the early command result')
    return r
  }
  const results = (r: { log: { appended: ChatEvent[] } }, id: string) => r.log.appended.filter((e) => e.type === 'tool_result' && e.toolUseId === id)
  const finals = (r: { log: { appended: ChatEvent[] } }, id: string) => r.log.appended.filter((e) => e.type === 'assistant_message' && e.messageId === id)

  it('Stop closes the half-streamed text and reasoning with what streamed so far, gives the running command a Stopped result, and shows a turn line', async () => {
    const r = await openTurn()
    await r.runner.stop()
    expect(finals(r, 'm9')).toMatchObject([{ blocks: [{ type: 'text', text: "I'll print each number in sequence" }] }])
    expect(finals(r, 'r9')).toMatchObject([{ blocks: [{ type: 'thinking', text: 'Thinking it over' }] }])
    expect(results(r, 'c1')).toMatchObject([{ content: 'Stopped.', isError: true }])
    // The command that finished before Stop keeps its real result and gets no second one.
    expect(results(r, 'c2')).toHaveLength(1)
    expect(results(r, 'c2')[0]).toMatchObject({ content: 'done-early\n', isError: false })
    expect(r.log.appended.filter((e) => e.type === 'turn_result')).toMatchObject([{ success: false, errors: ['Interrupted by the user'] }])
    // The host's state machine is the manager's: the runner ends nothing by itself.
    expect(r.log.results).toHaveLength(0)
    await r.runner.close()
  })

  it('a message sent while Stop waits for the interrupt answer: the old Stop closes nothing of the new turn', async () => {
    const r = rig({ script: { hold: true, interruptDelayMs: 80 } })
    await r.runner.send(text('first'))
    await new Promise((resolve) => setTimeout(resolve, 10))
    const stopping = r.runner.stop()
    await new Promise((resolve) => setTimeout(resolve, 10)) // the session still shows working: the user sends
    await r.runner.send(text('next'))
    await waitFor(() => r.first().threads.turnStarts.length === 2, 'the new turn')
    await new Promise((resolve) => setTimeout(resolve, 10))
    const base = { threadId: 'thr-1', turnId: 'turn-2' }
    r.first().fake.notify('item/started', { ...base, startedAtMs: 1, item: { type: 'agentMessage', id: 'n1', text: '', phase: null } })
    r.first().fake.notify('item/agentMessage/delta', { ...base, itemId: 'n1', delta: 'half' })
    r.first().fake.notify('item/started', { ...base, startedAtMs: 1, item: { type: 'commandExecution', id: 'cn', command: 'ls', status: 'inProgress' } })
    await new Promise((resolve) => setTimeout(resolve, 10))
    await stopping // the interrupt answer arrives now
    r.first().fake.notify('item/completed', { ...base, completedAtMs: 2, item: { type: 'agentMessage', id: 'n1', text: 'half and whole', phase: null } })
    r.first().fake.notify('item/completed', { ...base, completedAtMs: 2, item: { type: 'commandExecution', id: 'cn', command: 'ls', status: 'completed', exitCode: 0, aggregatedOutput: 'a\n' } })
    await waitFor(() => r.log.appended.some((e) => e.type === 'tool_result' && e.toolUseId === 'cn'), 'the real result')
    expect(finals(r, 'n1')).toMatchObject([{ blocks: [{ type: 'text', text: 'half and whole' }] }])
    expect(results(r, 'cn')).toMatchObject([{ content: 'a\n', isError: false }])
    await r.runner.close()
  })

  it('a tool use that Codex never finished in a completed turn is not marked Stopped by a later Stop', async () => {
    const r = rig({ script: { hold: true } })
    await r.runner.send(text('first'))
    await new Promise((resolve) => setTimeout(resolve, 10))
    const base = { threadId: 'thr-1', turnId: 'turn-1' }
    r.first().fake.notify('item/started', { ...base, startedAtMs: 1, item: { type: 'commandExecution', id: 'old', command: 'ls', status: 'inProgress' } })
    r.first().fake.notify('item/agentMessage/delta', { ...base, itemId: 'oldtext', delta: 'never completed' })
    await new Promise((resolve) => setTimeout(resolve, 10))
    r.first().threads.finishTurn('completed')
    await waitFor(() => r.log.results.length === 1, 'the end of the first turn')
    await r.runner.send(text('second'))
    await new Promise((resolve) => setTimeout(resolve, 10))
    await r.runner.stop()
    expect(results(r, 'old')).toHaveLength(0)
    expect(finals(r, 'oldtext')).toHaveLength(0)
    await r.runner.close()
  })

  it('a late item/completed after Stop adds no second result and no second message', async () => {
    const r = await openTurn()
    await r.runner.stop()
    const base = { threadId: 'thr-1', turnId: 'turn-1' }
    r.first().fake.notify('item/completed', { ...base, completedAtMs: 3, item: { type: 'commandExecution', id: 'c1', command: 'x', status: 'failed', exitCode: 130, aggregatedOutput: '1\n' } })
    r.first().fake.notify('item/completed', { ...base, completedAtMs: 3, item: { type: 'agentMessage', id: 'm9', text: "I'll print each number in sequence, waiting one second between lines.", phase: null } })
    r.first().fake.notify('item/agentMessage/delta', { ...base, itemId: 'm9', delta: ' more' })
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect(results(r, 'c1')).toHaveLength(1)
    expect(finals(r, 'm9')).toHaveLength(1)
    expect(r.log.appended.filter((e) => e.type === 'text_delta' && e.text === ' more')).toHaveLength(0)
    await r.runner.close()
  })

  it('the process ending mid-turn closes the same things, without a turn line', async () => {
    const r = await openTurn()
    r.first().fake.end('exit 1')
    await waitFor(() => r.log.applied.includes('process_exited'), 'the process end')
    expect(finals(r, 'm9')).toMatchObject([{ blocks: [{ type: 'text', text: "I'll print each number in sequence" }] }])
    expect(results(r, 'c1')).toMatchObject([{ content: 'Stopped.', isError: true }])
    expect(r.log.appended.some((e) => e.type === 'turn_result')).toBe(false)
  })

  it('a web search that starts without its query shows one card, with the query, when it completes', async () => {
    const r = rig({ script: { hold: true } })
    await r.runner.send(text('search'))
    await new Promise((resolve) => setTimeout(resolve, 10))
    const base = { threadId: 'thr-1', turnId: 'turn-1' }
    r.first().fake.notify('item/started', { ...base, startedAtMs: 1, item: { type: 'webSearch', id: 'w1', query: '', action: null } })
    r.first().fake.notify('item/completed', { ...base, completedAtMs: 2, item: { type: 'webSearch', id: 'w1', query: 'latest node lts', action: null } })
    await waitFor(() => r.log.appended.some((e) => e.type === 'tool_result' && e.toolUseId === 'w1'), 'the search result')
    const uses = r.log.appended.filter((e) => e.type === 'assistant_message' && e.blocks.some((b) => b.type === 'tool_use' && b.id === 'w1'))
    expect(uses).toHaveLength(1)
    expect(uses[0]).toMatchObject({ blocks: [{ type: 'tool_use', name: 'WebSearch', input: { query: 'latest node lts' } }] })
    // A search that already started with its query is not announced again at completion.
    r.first().fake.notify('item/started', { ...base, startedAtMs: 1, item: { type: 'webSearch', id: 'w2', query: 'again', action: null } })
    r.first().fake.notify('item/completed', { ...base, completedAtMs: 2, item: { type: 'webSearch', id: 'w2', query: 'again', action: null } })
    await waitFor(() => r.log.appended.some((e) => e.type === 'tool_result' && e.toolUseId === 'w2'), 'the second result')
    expect(r.log.appended.filter((e) => e.type === 'assistant_message' && e.blocks.some((b) => b.type === 'tool_use' && b.id === 'w2'))).toHaveLength(1)
    await r.runner.close()
  })

  it('a turn that completes normally leaves nothing to close', async () => {
    const r = rig()
    await r.runner.send(text('hello'))
    await waitFor(() => r.log.results.length === 1)
    const before = r.log.appended.length
    await r.runner.stop()
    await r.runner.close()
    expect(r.log.appended).toHaveLength(before)
  })

  it('a turn that Codex ends interrupted or failed closes what it left open', async () => {
    const r = await openTurn()
    r.first().threads.finishTurn('failed', { message: 'It broke' })
    await waitFor(() => r.log.results.length === 1)
    expect(results(r, 'c1')).toMatchObject([{ content: 'Stopped.', isError: true }])
    expect(finals(r, 'm9')).toHaveLength(1)
    await r.runner.close()
  })
})

describe('live output of a running command (decision 702)', () => {
  const deltas = (r: { log: { appended: ChatEvent[] } }, id: string) => r.log.appended.filter((e) => e.type === 'tool_output_delta' && e.toolUseId === id)
  const base = { threadId: 'thr-1', turnId: 'turn-1' }
  async function running() {
    const timers = manualTimers()
    const r = rig({ script: { hold: true }, timers })
    await r.runner.send(text('count'))
    await new Promise((resolve) => setTimeout(resolve, 10))
    r.first().fake.notify('item/started', { ...base, startedAtMs: 1, item: { type: 'commandExecution', id: 'c1', command: 'count', status: 'inProgress' } })
    await new Promise((resolve) => setTimeout(resolve, 10))
    return { ...r, timers }
  }
  type Running = Awaited<ReturnType<typeof running>>
  const out = (r: Running, itemId: string, delta: string) => r.first().fake.notify('item/commandExecution/outputDelta', { ...base, itemId, delta })
  const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 15))

  it('a command that was shown streams its output; the deltas of one 100 ms window arrive as one event', async () => {
    const r = await running()
    out(r, 'c1', '1\n')
    out(r, 'c1', '2\n')
    out(r, 'c1', '3\n')
    await settle()
    expect(deltas(r, 'c1')).toHaveLength(0) // not yet: the window is open
    expect(r.timers.scheduled()).toBe(1)
    r.timers.fire()
    expect(deltas(r, 'c1')).toMatchObject([{ text: '1\n2\n3\n' }])
    await r.runner.close()
  })

  it('deltas across windows arrive as separate events, in order', async () => {
    const r = await running()
    out(r, 'c1', 'a\n')
    await settle()
    r.timers.fire()
    out(r, 'c1', 'b\n')
    out(r, 'c1', 'c\n')
    await settle()
    r.timers.fire()
    expect(deltas(r, 'c1')).toMatchObject([{ text: 'a\n' }, { text: 'b\nc\n' }])
    await r.runner.close()
  })

  it('the result flushes the pending output first, and nothing follows it', async () => {
    const r = await running()
    out(r, 'c1', 'pending\n')
    await settle()
    r.first().fake.notify('item/completed', { ...base, completedAtMs: 2, item: { type: 'commandExecution', id: 'c1', command: 'count', status: 'completed', exitCode: 0, aggregatedOutput: 'pending\n' } })
    await waitFor(() => r.log.appended.some((e) => e.type === 'tool_result' && e.toolUseId === 'c1'), 'the result')
    const kinds = r.log.appended.filter((e) => (e.type === 'tool_output_delta' || e.type === 'tool_result') && 'toolUseId' in e && e.toolUseId === 'c1').map((e) => e.type)
    expect(kinds).toEqual(['tool_output_delta', 'tool_result'])
    out(r, 'c1', 'late\n')
    await settle()
    r.timers.fire()
    expect(deltas(r, 'c1')).toHaveLength(1)
    expect(r.timers.scheduled()).toBe(0)
    await r.runner.close()
  })

  it('output of an unknown item is dropped', async () => {
    const r = await running()
    out(r, 'nobody', 'x\n')
    out(r, 'c1', 'known\n')
    await settle()
    r.timers.fire()
    expect(deltas(r, 'c1')).toHaveLength(1)
    expect(deltas(r, 'nobody')).toHaveLength(0)
    await r.runner.close()
  })

  it('Stop shows the output so far before it closes the command, and nothing is emitted after', async () => {
    const r = await running()
    out(r, 'c1', 'before\n')
    await settle()
    await r.runner.stop()
    out(r, 'c1', 'after\n')
    await settle()
    r.timers.fire()
    const mine = r.log.appended.filter((e) => 'toolUseId' in e && e.toolUseId === 'c1').map((e) => (e.type === 'tool_output_delta' ? `delta:${e.text}` : e.type === 'tool_result' ? `result:${e.content}` : e.type))
    expect(mine).toEqual(['assistant_message', 'delta:before\n', 'result:Stopped.'].filter((x) => x !== 'assistant_message'))
    expect(r.timers.scheduled()).toBe(0)
    await r.runner.close()
  })

  it('a completed turn flushes what is pending and leaves nothing scheduled', async () => {
    const r = await running()
    out(r, 'c1', 'tail\n')
    await settle()
    r.first().threads.finishTurn('completed')
    await waitFor(() => r.log.results.length === 1, 'the turn end')
    expect(deltas(r, 'c1')).toMatchObject([{ text: 'tail\n' }])
    expect(r.timers.scheduled()).toBe(0)
    await r.runner.close()
  })

  it('a 20 MB stream is a bounded number of events, and what the log keeps stays bounded', async () => {
    const r = await running()
    const chunk = 'x'.repeat(4095) + '\n'
    let windows = 0
    let maxKept = 0
    const keptNow = (): number => {
      // What the log holds for this tool, as the main process keeps it: a `replace` event drops the earlier ones.
      let kept = 0
      for (const e of deltas(r, 'c1')) kept = (e as { replace?: boolean }).replace ? (e as { text: string }).text.length : kept + (e as { text: string }).text.length
      return kept
    }
    for (let i = 0; i < 5120; i++) {
      out(r, 'c1', chunk)
      if ((i + 1) % 100 === 0) {
        await settle()
        r.timers.fire()
        windows += 1
        maxKept = Math.max(maxKept, keptNow())
      }
    }
    await settle()
    r.timers.fire()
    maxKept = Math.max(maxKept, keptNow())
    expect(deltas(r, 'c1').length).toBeLessThanOrEqual(windows + 1)
    expect(maxKept).toBeLessThanOrEqual(64 * 1024)
    expect(maxKept).toBeGreaterThan(60 * 1024)
    await r.runner.close()
  }, 60_000)
})

describe('Stop ends the commands of the stopped turn (decision 703)', () => {
  const NOTICE = "Codex may still be running a command. Done stops the session's Codex process."
  const term = (n: number) => ({ itemId: `c${n}`, processId: `p${n}`, command: `cmd ${n}` })
  const turnOf = (n: number) => ({ threadId: 'thr-1', turnId: `turn-${n}` })
  const started = (r: { first(): { fake: { notify(m: string, p?: unknown): void } } }, n: number, turn = 1) =>
    r.first().fake.notify('item/started', { ...turnOf(turn), startedAtMs: 1, item: { type: 'commandExecution', id: `c${n}`, command: `cmd ${n}`, status: 'inProgress', processId: `p${n}` } })
  const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 15))
  async function working(script: Partial<ThreadScript> = {}, commands: number[] = []) {
    const timers = manualTimers()
    const r = rig({ script: { hold: true, ...script }, timers })
    await r.runner.send(text('run it'))
    await settle()
    for (const n of commands) started(r, n)
    await settle()
    return { ...r, timers }
  }
  const warnings = (r: { log: { notices: Array<{ level: string; text: string }> } }) => r.log.notices.filter((n) => n.text === NOTICE)

  it('after the interrupt it lists the background terminals and terminates those of the stopped turn, and cleans nothing', async () => {
    const r = await working({ terminals: [term(1), term(2)] }, [1, 2])
    await r.runner.stop()
    expect(r.first().threads.terminalCalls).toEqual(['interrupt', 'list', 'terminate:p1', 'terminate:p2'])
    expect(r.first().threads.terminals).toEqual([])
    expect(warnings(r)).toHaveLength(0)
    await r.runner.close()
  })

  it('a terminal of an earlier turn keeps running on Stop, and close ends it', async () => {
    const r = await working({ terminals: [term(1), term(2)] }, [1])
    r.first().fake.notify('item/completed', { ...turnOf(1), completedAtMs: 2, item: { type: 'commandExecution', id: 'c1', command: 'cmd 1', status: 'completed', exitCode: 0, aggregatedOutput: '', processId: 'p1' } }) // a dev server: the command returned, its terminal lives on
    await settle()
    r.first().threads.finishTurn('completed')
    await waitFor(() => r.log.results.length === 1, 'the first turn')
    await r.runner.send(text('second'))
    await settle()
    started(r, 2, 2)
    await settle()
    await r.runner.stop()
    expect(r.first().threads.terminalCalls).toEqual(['interrupt', 'list', 'terminate:p2'])
    expect(r.first().threads.terminals.map((t) => t.processId)).toEqual(['p1'])
    await r.runner.close()
    expect(r.first().threads.terminalCalls).toEqual(['interrupt', 'list', 'terminate:p2', 'list', 'terminate:p1', 'clean'])
    expect(r.first().threads.terminals).toEqual([])
  })

  it('a command of a turn started right after Stop is never touched', async () => {
    const r = await working({ terminals: [term(1), term(9)], interruptDelayMs: 80 }, [1])
    const stopping = r.runner.stop()
    await settle()
    await r.runner.send(text('next')) // the session still shows working until the interrupt answer: the user sends
    await waitFor(() => r.first().threads.turnStarts.length === 2, 'the new turn')
    await settle()
    started(r, 9, 2)
    await settle()
    await stopping
    expect(r.first().threads.terminalCalls).toEqual(['interrupt', 'list', 'terminate:p1'])
    expect(r.first().threads.terminals.map((t) => t.processId)).toEqual(['p9'])
    await r.runner.close()
  })

  it('a command whose item completed while its terminal lives on is still ended by a Stop of the same turn', async () => {
    const r = await working({ terminals: [term(1)] }, [1])
    r.first().fake.notify('item/completed', { ...turnOf(1), completedAtMs: 2, item: { type: 'commandExecution', id: 'c1', command: 'cmd 1', status: 'completed', exitCode: 0, aggregatedOutput: '', processId: 'p1' } })
    await settle()
    await r.runner.stop()
    expect(r.first().threads.terminalCalls).toEqual(['interrupt', 'list', 'terminate:p1'])
    expect(r.first().threads.terminals).toEqual([])
    await r.runner.close()
  })

  it('a completed command that the list no longer holds is not terminated by its process id', async () => {
    const r = await working({}, [1])
    r.first().fake.notify('item/completed', { ...turnOf(1), completedAtMs: 2, item: { type: 'commandExecution', id: 'c1', command: 'cmd 1', status: 'completed', exitCode: 0, aggregatedOutput: '', processId: 'p1' } })
    await settle()
    await r.runner.stop()
    expect(r.first().threads.terminalCalls).toEqual(['interrupt', 'list'])
    await r.runner.close()
  })

  it('pages through the list', async () => {
    const r = await working({ terminals: [term(1), term(2), term(3)], terminalPageSize: 1 }, [1, 2, 3])
    await r.runner.stop()
    expect(r.first().threads.terminalCalls).toEqual(['interrupt', 'list', 'list', 'list', 'terminate:p1', 'terminate:p2', 'terminate:p3'])
    await r.runner.close()
  })

  it('does it also when the interrupt request itself fails', async () => {
    const r = await working({ terminals: [term(1)], interruptError: true }, [1])
    await r.runner.stop()
    expect(r.first().threads.terminalCalls).toEqual(['interrupt', 'list', 'terminate:p1'])
    expect(r.first().threads.terminals).toEqual([])
    await r.runner.close()
  })

  it('a list that fails gives the warning once', async () => {
    const r = await working({ terminals: [term(1)], listError: true }, [1])
    await r.runner.stop()
    expect(warnings(r)).toEqual([{ level: 'warn', text: NOTICE }])
    expect(r.first().threads.terminalCalls).toEqual(['interrupt', 'list', 'terminate:p1']) // the process id the runner saw is still tried
    await r.runner.close()
  })

  it('a terminate that answers false or fails gives the warning once, however many fail', async () => {
    for (const terminateResult of ['false', 'error'] as const) {
      const r = await working({ terminals: [term(1), term(2)], terminateResult }, [1, 2])
      await r.runner.stop()
      expect(warnings(r)).toHaveLength(1)
      expect(r.first().threads.terminalCalls.filter((c) => c.startsWith('terminate:'))).toEqual(['terminate:p1', 'terminate:p2'])
      await r.runner.close()
    }
  })

  it('a command of the turn that the list does not hold is terminated by its process id, without a warning', async () => {
    const r = await working({ terminateResult: 'false' }, [7])
    await r.runner.stop()
    expect(r.first().threads.terminalCalls).toEqual(['interrupt', 'list', 'terminate:p7'])
    expect(warnings(r)).toHaveLength(0)
    await r.runner.close()
  })

  it('a stop with no command in the turn lists nothing', async () => {
    const r = await working({ terminals: [term(1)] }, [])
    await r.runner.stop()
    expect(r.first().threads.terminalCalls).toEqual(['interrupt'])
    await r.runner.close()
  })

  it('a stop with no running turn calls nothing', async () => {
    const r = rig({ script: { terminals: [term(1)] } })
    await r.runner.send(text('hello'))
    await waitFor(() => r.log.results.length === 1, 'the turn')
    await r.runner.stop()
    expect(r.first().threads.terminalCalls).toEqual([])
    await r.runner.close()
  })

  it('the whole clean-up is bounded: a list that never answers gives the warning once and Stop returns', async () => {
    const r = await working({ terminals: [term(1)], listHang: true }, [1])
    const t0 = Date.now()
    const stopping = r.runner.stop()
    await waitFor(() => r.first().threads.terminalCalls.includes('list'), 'the list request')
    let done = false
    void stopping.then(() => (done = true))
    await settle()
    expect(done).toBe(false) // inside the cap
    r.timers.fire() // the 10 s are over
    await stopping
    expect(Date.now() - t0).toBeLessThan(5_000) // the cap, not the 20 s timeout of the request
    expect(warnings(r)).toEqual([{ level: 'warn', text: NOTICE }])
    await r.runner.close()
  })

  it('close ends every terminal of the thread before the process is stopped, silently', async () => {
    const r = await working({ terminals: [term(1), term(2)] }, [])
    await r.runner.close()
    expect(r.first().threads.terminalCalls).toEqual(['list', 'terminate:p1', 'terminate:p2', 'clean'])
    expect(r.first().stopped).toBe(true)
    expect(r.log.notices.filter((n) => n.level === 'warn')).toHaveLength(0)
  })

  it('close of a session with no terminal only lists', async () => {
    const r = rig()
    await r.runner.send(text('hello'))
    await waitFor(() => r.log.results.length === 1, 'the turn')
    await r.runner.close()
    expect(r.first().threads.terminalCalls).toEqual(['list'])
  })
})

describe('the model of the collaboration mode (FIX round 1)', () => {
  it('collaborationMode is left out when no model is known', async () => {
    const r = rig({ script: { model: '' } })
    await r.runner.send(text('hello'))
    expect(r.first().threads.turnStarts[0]).not.toHaveProperty('collaborationMode')
    expect(r.first().threads.turnStarts[0]).toMatchObject({ sandboxPolicy: { type: 'workspaceWrite' }, approvalPolicy: 'on-request' })
    await r.runner.close()
  })

  it('a known model keeps it', async () => {
    const r = rig()
    await r.runner.send(text('hello'))
    expect(r.first().threads.turnStarts[0]).toHaveProperty('collaborationMode')
    await r.runner.close()
  })
})

describe('B5: server requests', () => {
  it('a command approval becomes one card; Stop answers cancel', async () => {
    const r = rig({ script: { hold: true } })
    await r.runner.send(text('approve-command'))
    await new Promise((resolve) => setTimeout(resolve, 10))
    const answered = r.first().threads.approve('command')
    await waitFor(() => r.log.permissions.length === 1)
    expect(r.log.permissions[0]!.request).toEqual({
      toolName: 'CodexCommand',
      input: { command: 'echo fake', cwd: '/tmp/project', reason: 'May I run echo fake?' },
      hasSuggestions: false,
      blockedPath: null,
      decisionReason: 'May I run echo fake?'
    })
    r.log.permissions[0]!.answer({ kind: 'stop' })
    await expect(answered).resolves.toEqual({ decision: 'cancel' })
    await r.runner.close()
  })

  it('allow for the session answers acceptForSession; deny answers decline', async () => {
    const r = rig({ script: { hold: true } })
    await r.runner.send(text('x'))
    await new Promise((resolve) => setTimeout(resolve, 10))
    const first = r.first().threads.approve('command')
    await waitFor(() => r.log.permissions.length === 1)
    r.log.permissions[0]!.answer({ kind: 'allow_session' })
    await expect(first).resolves.toEqual({ decision: 'acceptForSession' })
    const second = r.first().threads.approve('command')
    await waitFor(() => r.log.permissions.length === 2)
    r.log.permissions[1]!.answer({ kind: 'deny' })
    await expect(second).resolves.toEqual({ decision: 'decline' })
    await r.runner.close()
  })

  it('a file change approval carries the changes Codex announced, each diff cut to 20,000 characters', async () => {
    const r = rig({ script: { hold: true } })
    await r.runner.send(text('x'))
    await new Promise((resolve) => setTimeout(resolve, 10))
    r.first().fake.notify('item/started', {
      threadId: 'thr-1',
      turnId: 'turn-1',
      startedAtMs: 1,
      item: { type: 'fileChange', id: 'fc-1', status: 'inProgress', changes: [{ path: '/p/a.txt', kind: { type: 'add' }, diff: 'z'.repeat(25_000) }] }
    })
    await new Promise((resolve) => setTimeout(resolve, 10))
    const answered = r.first().threads.approve('fileChange')
    await waitFor(() => r.log.permissions.length === 1)
    const request = r.log.permissions[0]!.request
    expect(request.toolName).toBe('CodexFileChange')
    const input = request.input as { reason: string; changes: Array<{ path: string; kind: string; diff: string }> }
    expect(input.reason).toBe('Write a.txt')
    expect(input.changes).toHaveLength(1)
    expect(input.changes[0]).toMatchObject({ path: '/p/a.txt', kind: 'add' })
    expect(input.changes[0]!.diff).toBe('z'.repeat(20_000) + '\n… (cut)')
    r.log.permissions[0]!.answer({ kind: 'allow_once' })
    await expect(answered).resolves.toEqual({ decision: 'accept' })
    await r.runner.close()
  })

  it('a question becomes a question card and its answer goes back by id', async () => {
    const r = rig({ script: { hold: true } })
    await r.runner.send(text('ask-question'))
    await new Promise((resolve) => setTimeout(resolve, 10))
    const answered = r.first().threads.ask([{ id: 'q1', header: 'Pick', question: 'Which?', isOther: false, isSecret: false, options: [{ label: 'A', description: 'first' }, { label: 'B', description: 'second' }] }])
    await waitFor(() => r.log.permissions.length === 1)
    const request = r.log.permissions[0]!.request
    expect(request.toolName).toBe('AskUserQuestion')
    expect(request.input).toMatchObject({ codexQuestionIds: ['q1'], questions: [{ question: 'Which?', header: 'Pick', multiSelect: false }] })
    r.log.permissions[0]!.answer({ kind: 'answer', updatedInput: { ...request.input, answers: { 'Which?': 'B' } } })
    await expect(answered).resolves.toEqual({ answers: { q1: { answers: ['B'] } } })
    await r.runner.close()
  })

  it('a skipped question answers nothing', async () => {
    const r = rig({ script: { hold: true } })
    await r.runner.send(text('ask-question'))
    await new Promise((resolve) => setTimeout(resolve, 10))
    const answered = r.first().threads.ask([{ id: 'q1', header: 'H', question: 'Which?', isOther: false, isSecret: false, options: null }])
    await waitFor(() => r.log.permissions.length === 1)
    r.log.permissions[0]!.answer({ kind: 'deny', note: 'skip', skipped: true })
    await expect(answered).resolves.toEqual({ answers: {} })
    await r.runner.close()
  })

  it('a question for a secret is not shown: answered empty with a warning', async () => {
    const r = rig({ script: { hold: true } })
    await r.runner.send(text('x'))
    await new Promise((resolve) => setTimeout(resolve, 10))
    const answered = r.first().threads.ask([{ id: 'q1', header: 'Key', question: 'Token?', isOther: true, isSecret: true, options: null }])
    await expect(answered).resolves.toEqual({ answers: {} })
    expect(r.log.permissions).toHaveLength(0)
    expect(r.log.notices).toContainEqual({ level: 'warn', text: 'Codex asked for a secret; Claunes does not pass secrets on.' })
    await r.runner.close()
  })

  it('a request for more access is declined without a card, with a notice', async () => {
    const r = rig({ script: { hold: true } })
    await r.runner.send(text('x'))
    await new Promise((resolve) => setTimeout(resolve, 10))
    const answered = r.first().fake.ask('item/permissions/requestApproval', {
      threadId: 'thr-1', turnId: 'turn-1', itemId: 'pm-1', environmentId: null, startedAtMs: 1, cwd: '/tmp/project', reason: 'curl', permissions: { network: { enabled: true }, fileSystem: null }
    })
    await expect(answered).resolves.toEqual({ permissions: {}, scope: 'turn' })
    expect(r.log.permissions).toHaveLength(0)
    expect(r.log.notices).toContainEqual({ level: 'info', text: 'Codex asked for more access (network); Claunes declines this in Codex sessions.' })
    await r.runner.close()
  })

  it('a connector elicitation is declined with a notice', async () => {
    const r = rig({ script: { hold: true } })
    await r.runner.send(text('x'))
    await new Promise((resolve) => setTimeout(resolve, 10))
    const answered = r.first().fake.ask('mcpServer/elicitation/request', { threadId: 'thr-1', turnId: 'turn-1', serverName: 'fx', mode: 'form', message: 'ok?', requestedSchema: {}, _meta: null })
    await expect(answered).resolves.toEqual({ action: 'decline', content: null, _meta: null })
    expect(r.log.notices).toContainEqual({ level: 'info', text: 'Codex asked for input for a connector; connectors come with a later update.' })
    await r.runner.close()
  })

  it('any other server request is a method-not-found error', async () => {
    const r = rig({ script: { hold: true } })
    await r.runner.send(text('x'))
    await new Promise((resolve) => setTimeout(resolve, 10))
    await expect(r.first().fake.ask('item/tool/call', {})).rejects.toMatchObject({ code: -32601, message: 'Claunes does not handle item/tool/call.' })
    await r.runner.close()
  })

  it('a card answered after Stop answers cancel, whatever the answer says', async () => {
    const r = rig({ script: { hold: true } })
    await r.runner.send(text('x'))
    await new Promise((resolve) => setTimeout(resolve, 10))
    const answered = r.first().threads.approve('command')
    await waitFor(() => r.log.permissions.length === 1)
    const stopping = r.runner.stop()
    r.log.permissions[0]!.answer({ kind: 'deny', note: 'Interrupted by the user' })
    await stopping
    await expect(answered).resolves.toEqual({ decision: 'cancel' })
    await r.runner.close()
  })
})

describe('B10.2: the dev fake Codex of the smoke runs', () => {
  function devRig(slowMs = 5) {
    const h = makeHost()
    const dev = createDevFakeCodex({ slowMs })
    const runner = createCodexRunner({ host: h.host, account, version: '1', connect: dev.connect })
    return { ...h, runner }
  }

  it('a turn replies with the first 60 characters of the message', async () => {
    const r = devRig()
    await r.runner.send(text('hello'))
    await waitFor(() => r.log.results.length === 1, 'the turn result')
    expect(r.log.appended.find((e) => e.type === 'assistant_message')).toMatchObject({ blocks: [{ type: 'text', text: 'Fake Codex reply to: hello' }] })
    expect(r.summary.codexThreadId).toMatch(/^fake-thread-/)
    await r.runner.close()
  })

  it('approve-command asks a card for echo fake and runs it when allowed for the session', async () => {
    const r = devRig()
    await r.runner.send(text('approve-command'))
    await waitFor(() => r.log.permissions.length === 1, 'the card')
    expect(r.log.permissions[0]!.request).toMatchObject({ toolName: 'CodexCommand', input: { command: 'echo fake' } })
    r.log.permissions[0]!.answer({ kind: 'allow_session' })
    await waitFor(() => r.log.results.length === 1, 'the turn result')
    expect(r.log.appended.some((e) => e.type === 'tool_result' && e.content === 'fake\n' && !e.isError)).toBe(true)
    await r.runner.close()
  })

  it('ask-question asks one question with two options and answers with the pick', async () => {
    const r = devRig()
    await r.runner.send(text('ask-question'))
    await waitFor(() => r.log.permissions.length === 1, 'the card')
    const request = r.log.permissions[0]!.request
    expect(request.toolName).toBe('AskUserQuestion')
    expect((request.input as { questions: Array<{ options: unknown[] }> }).questions[0]!.options).toHaveLength(2)
    r.log.permissions[0]!.answer({ kind: 'answer', updatedInput: { ...request.input, answers: { 'Which one?': 'Second' } } })
    await waitFor(() => r.log.results.length === 1, 'the turn result')
    expect(r.log.appended.find((e) => e.type === 'assistant_message')).toMatchObject({ blocks: [{ type: 'text', text: 'You picked: Second' }] })
    await r.runner.close()
  })

  it('plan-please streams a plan, and a slow turn can be steered and stopped', async () => {
    const r = devRig(5000)
    await r.runner.send(text('plan-please slow'))
    await waitFor(() => r.log.appended.some((e) => e.type === 'assistant_message'), 'the plan')
    expect(r.log.appended.find((e) => e.type === 'assistant_message')).toMatchObject({ blocks: [{ type: 'text', text: expect.stringContaining('1. Look at the folder') }] })
    await r.runner.send(text('and one more thing'))
    await waitFor(() => r.log.appended.some((e) => e.type === 'assistant_message' && e.blocks.some((b) => b.type === 'text' && b.text.startsWith('Fake Codex took: and one more'))), 'the steered message')
    await r.runner.stop()
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(r.log.results).toHaveLength(0)
    await r.runner.close()
  })
})

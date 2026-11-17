import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Account } from '../../shared/contracts'
import { claunesHome } from '../platform/paths'
import type { CopilotAccountClient } from './connection'

/**
 * Slice 70, B6.2: the built-in fake of `CLAUNES_FAKE_COPILOT=1` for smoke runs. It answers the client methods of a check, a login and a
 * logout with no runtime, no browser and no port. The logged-in set lives in memory for the life of the app and writes no file.
 */
export function createDevFakeCopilot(options: { loginMs?: number; env?: NodeJS.ProcessEnv } = {}): { open(account: Account): CopilotAccountClient } {
  const loginMs = options.loginMs ?? Number(process.env['CLAUNES_FAKE_COPILOT_LOGIN_MS'] ?? 1500)
  const loggedIn = new Set<string>()

  function open(account: Account): CopilotAccountClient {
    let timer: ReturnType<typeof setTimeout> | undefined
    let rejectWait: ((error: Error) => void) | undefined
    let method: 'web' | 'device-code' = 'web'
    let advances = 0

    const stopWaiting = (): void => {
      if (timer) clearTimeout(timer)
      timer = undefined
      rejectWait?.(new Error('fake: the login was cancelled'))
      rejectWait = undefined
    }

    const login = {
      begin: async (params: { method?: 'web' | 'device-code' }) => {
        method = params.method ?? 'web'
        advances = 0
        return method === 'device-code'
          ? { flowId: 'fake-flow', step: { kind: 'device-code', userCode: 'FAKE-0000', verificationUri: 'https://github.com/login/device', expiresIn: 900, interval: 5 } }
          : { flowId: 'fake-flow', step: { kind: 'open-url', url: 'https://github.com/login/oauth/authorize?fake=1' } }
      },
      advance: async (params: { flowId: string; input?: string }) => {
        advances += 1
        if (params.input === 'allow') {
          loggedIn.add(account.id)
          return { kind: 'completed', result: { status: 'completed', host: 'https://github.com', login: 'test-copilot' } }
        }
        if (advances === 1) {
          await new Promise<void>((resolve, reject) => {
            rejectWait = reject
            timer = setTimeout(resolve, loginMs)
          })
        }
        return { kind: 'completed', result: { status: 'needs-plaintext-consent' } }
      },
      cancel: async () => stopWaiting()
    }
    const session = { rpc: { accounts: { login } } }
    const sessionsOf = (config: Record<string, unknown>, id?: string): unknown => createFakeSession(account, config, options.env, id)
    const client = {
      start: async () => undefined,
      stop: async () => {
        stopWaiting()
        return [] as Error[]
      },
      forceStop: async () => undefined,
      getAuthStatus: async () => (loggedIn.has(account.id) ? { isAuthenticated: true, authType: 'user', host: 'https://github.com', login: 'test-copilot' } : { isAuthenticated: false }),
      // The login RPCs and, for a session, the scripted turns of slice 74a (B13.2): one object answers both.
      createSession: async (config: Record<string, unknown> = {}) => Object.assign(sessionsOf(config) as object, session),
      resumeSession: async (id: string, config: Record<string, unknown> = {}) => Object.assign(sessionsOf(config, id) as object, session),
      listModels: async () => FAKE_MODELS,
      rpc: {
        account: {
          getAllUsers: async () => (loggedIn.has(account.id) ? [{ selectionId: 'fake-user' }] : []),
          logout: async () => {
            loggedIn.delete(account.id)
            return {}
          }
        }
      }
    }
    return client as unknown as CopilotAccountClient
  }

  return { open }
}

/** Slice 74a (B13.2), slice 74b (B10): two models with a small and a large output price, and efforts. */
const FAKE_MODELS = [
  { id: 'fake-copilot-small', name: 'Fake Copilot Small', billing: { tokenPrices: { outputPrice: 50 } }, supportedReasoningEfforts: ['low', 'medium', 'high'], defaultReasoningEffort: 'medium', capabilities: { supports: { vision: true, reasoningEffort: true } } },
  { id: 'fake-copilot-large', name: 'Fake Copilot Large', billing: { tokenPrices: { outputPrice: 4000 } }, supportedReasoningEfforts: ['low', 'medium', 'high'], defaultReasoningEffort: 'medium', capabilities: { supports: { vision: false, reasoningEffort: true } } }
]

type FakeEvent = { type: string; data?: unknown; timestamp?: string }
type Handler = (event: FakeEvent) => void
const STEP_MS = 700

/**
 * The scripted session of the dev fake (slice 74a, B13.2): replies `Fake Copilot reply to: <first 60 characters>`, and a message with a
 * keyword asks the handlers of the session config: `approve-command` a shell request for `echo fake`, `write-file` a write for
 * `<folder>/fake.txt`, `ask-question` a question with two choices, `plan-please` an exit-plan request, `count-live` streams three lines of
 * shell output. Nothing runs and no file is written. Its events are kept in `<CLAUNES_HOME>/fake-copilot/<account id>.json` for resume.
 */
function createFakeSession(account: Account, config: Record<string, unknown>, env: NodeJS.ProcessEnv | undefined, resumeId?: string): unknown {
  const memoryFile = join(claunesHome(env), 'fake-copilot', `${account.id}.json`)
  const readMemory = (): Record<string, FakeEvent[]> => {
    try {
      return existsSync(memoryFile) ? (JSON.parse(readFileSync(memoryFile, 'utf8')) as Record<string, FakeEvent[]>) : {}
    } catch {
      return {}
    }
  }
  const sessionId = resumeId ?? `fake-copilot-${Math.random().toString(36).slice(2, 10)}`
  const events: FakeEvent[] = resumeId ? (readMemory()[resumeId] ?? []) : []
  const handlers = new Set<Handler>()
  let counter = events.length
  let aborted = false
  let running = false
  let wake: (() => void) | undefined

  const remember = (): void => {
    try {
      mkdirSync(dirname(memoryFile), { recursive: true })
      writeFileSync(memoryFile, JSON.stringify({ ...readMemory(), [sessionId]: events }))
    } catch {
      // the fake's memory is best effort
    }
  }
  const emit = (type: string, data?: unknown): void => {
    const event: FakeEvent = { type, data, timestamp: new Date().toISOString() }
    events.push(event)
    for (const handler of [...handlers]) handler(event)
  }
  const pause = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      const timer = setTimeout(resolve, ms)
      wake = () => {
        clearTimeout(timer)
        resolve()
      }
    })
  const call = <T>(name: string, request: unknown): Promise<T> => Promise.resolve((config[name] as (r: unknown, i: unknown) => T)(request, { sessionId }))

  async function turn(prompt: string, steered: boolean): Promise<void> {
    const text = `Fake Copilot reply to: ${prompt.slice(0, 60)}`
    const id = `fake-m${++counter}`
    let refused: string | null = null
    const folder = String(config['workingDirectory'] ?? '')
    if (steered) {
      emit('assistant.message', { messageId: id, content: text })
      return
    }
    emit('user.message', { content: prompt })
    if (prompt.includes('approve-command')) {
      const answer = await call<{ kind: string; feedback?: string }>('onPermissionRequest', { kind: 'shell', fullCommandText: 'echo fake', commands: [{ identifier: 'echo', readOnly: true }], possiblePaths: [], possibleUrls: [], hasWriteFileRedirection: false, canOfferSessionApproval: true, intention: 'Say fake' })
      if (answer.kind === 'reject') refused = answer.feedback ?? 'no reason given'
    }
    if (prompt.includes('write-file') && !aborted) {
      const answer = await call<{ kind: string; feedback?: string }>('onPermissionRequest', { kind: 'write', fileName: join(folder, 'fake.txt'), diff: '+fake', newFileContents: 'fake', canOfferSessionApproval: true, intention: 'Write fake.txt' })
      if (answer.kind === 'reject') refused = answer.feedback ?? 'no reason given'
    }
    if (prompt.includes('ask-question') && !aborted) await call('onUserInputRequest', { question: 'Which color?', choices: ['Red', 'Blue'], allowFreeform: true })
    if (prompt.includes('plan-please') && !aborted) await call('onExitPlanModeRequest', { summary: 'The fake plan', planContent: '1. Do the fake thing', actions: ['interactive', 'autopilot', 'exit_only'], recommendedAction: 'interactive' })
    if (prompt.includes('count-live') && !aborted) {
      emit('tool.execution_start', { toolCallId: 'fake-count', toolName: 'bash', arguments: { command: 'count' }, shellToolInfo: { displayCommand: 'count', hasWriteFileRedirection: false, possiblePaths: [] } })
      for (const line of ['one', 'two', 'three']) {
        if (aborted) break
        emit('tool.shell_output', { toolCallId: 'fake-count', text: `${line}\n`, stream: 'stdout', sequence: 1 })
        await pause(STEP_MS)
      }
      if (!aborted) emit('tool.execution_complete', { toolCallId: 'fake-count', success: true, result: { content: 'one\ntwo\nthree\n' } })
    }
    if (aborted) return
    const reply = refused === null ? text : `${text} (refused: ${refused})`
    emit('assistant.message_delta', { messageId: id, deltaContent: reply })
    emit('assistant.message', { messageId: id, content: reply })
  }

  const session = {
    sessionId,
    on(handler: Handler): () => void {
      handlers.add(handler)
      return () => handlers.delete(handler)
    },
    async send(message: string | { prompt: string; mode?: string }): Promise<string> {
      const options = typeof message === 'string' ? { prompt: message } : message
      const steered = running && options.mode === 'immediate'
      if (running && !steered) {
        // enqueue: waits for the running turn, then runs
        const wait = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 50))
        void (async () => {
          while (running) await wait()
          await runTurn(options.prompt, false)
        })()
        return `fake-msg-${++counter}`
      }
      if (steered) {
        void turn(options.prompt, true)
        return `fake-msg-${++counter}`
      }
      void runTurn(options.prompt, false)
      return `fake-msg-${++counter}`
    },
    async abort(): Promise<void> {
      aborted = true
      wake?.()
    },
    async setModel(): Promise<void> {},
    async getEvents(): Promise<FakeEvent[]> {
      return [...events]
    },
    async disconnect(): Promise<void> {
      handlers.clear()
    }
  }

  async function runTurn(prompt: string, steered: boolean): Promise<void> {
    running = true
    aborted = false
    try {
      await turn(prompt, steered)
    } catch (error) {
      emit('session.error', { errorType: 'query', message: error instanceof Error ? error.message : String(error) })
    } finally {
      running = false
      remember()
      emit('session.idle', aborted ? { aborted: true } : {})
      remember()
    }
  }

  return session
}

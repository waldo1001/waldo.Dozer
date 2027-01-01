import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Account } from '../../shared/contracts'
import { dozerHome } from '../platform/paths'
import type { CopilotAccountClient } from './connection'

/**
 * Slice 70, B6.2: the built-in fake of `DOZER_FAKE_COPILOT=1` for smoke runs. It answers the client methods of a check, a login and a
 * logout with no runtime, no browser and no port. The logged-in set lives in memory for the life of the app and writes no file.
 */
export function createDevFakeCopilot(options: { loginMs?: number; env?: NodeJS.ProcessEnv } = {}): { open(account: Account): CopilotAccountClient } {
  const loginMs = options.loginMs ?? Number(process.env['DOZER_FAKE_COPILOT_LOGIN_MS'] ?? 1500)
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
    /** The scripted session with the login RPCs added beside its `mcp` RPCs (slice 81a: both live under `rpc`). */
    const withLogin = (scripted: unknown): unknown => {
      const target = scripted as { rpc?: Record<string, unknown> }
      target.rpc = { ...target.rpc, accounts: { login } }
      return target
    }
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
      createSession: async (config: Record<string, unknown> = {}) => withLogin(sessionsOf(config)),
      resumeSession: async (id: string, config: Record<string, unknown> = {}) => withLogin(sessionsOf(config, id)),
      listModels: async () => FAKE_MODELS,
      rpc: {
        account: {
          // Slice 81a (B6.2): the quota of the probe's shape (docs/COPILOT-FACTS.md, L-4), for a logged-in account only.
          getQuota: async () => {
            if (!loggedIn.has(account.id)) throw new Error('Not signed in to Copilot.')
            return fakeQuota()
          },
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

/** Slice 81a (B6.2): 97 % of 300 premium requests left, the reset at the first of next month (UTC), chat unlimited. */
function fakeQuota(now: Date = new Date()): unknown {
  const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString()
  return {
    quotaSnapshots: {
      premium_interactions: { isUnlimitedEntitlement: false, entitlementRequests: 300, usedRequests: 9, usageAllowedWithExhaustedQuota: false, remainingPercentage: 97, overage: 0, overageAllowedWithExhaustedQuota: false, resetDate: reset },
      chat: { isUnlimitedEntitlement: true, entitlementRequests: -1, usedRequests: 0, usageAllowedWithExhaustedQuota: true, remainingPercentage: 100, overage: 0, overageAllowedWithExhaustedQuota: false }
    }
  }
}

/** Slice 74a (B13.2), slice 74b (B10): two models with a small and a large output price, and efforts. */
const FAKE_MODELS = [
  { id: 'fake-copilot-small', name: 'Fake Copilot Small', billing: { tokenPrices: { outputPrice: 50 } }, supportedReasoningEfforts: ['low', 'medium', 'high'], defaultReasoningEffort: 'medium', capabilities: { supports: { vision: true, reasoningEffort: true } } },
  { id: 'fake-copilot-large', name: 'Fake Copilot Large', billing: { tokenPrices: { outputPrice: 4000 } }, supportedReasoningEfforts: ['low', 'medium', 'high'], defaultReasoningEffort: 'medium', capabilities: { supports: { vision: false, reasoningEffort: true } } }
]

/** Slice 85a (B7.3): the base64 of a valid 16 x 16 PNG (a red square), the picture of `make-picture`. Exported for the tests. */
export const FAKE_PICTURE_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFklEQVR4nGM4ISdHEmIY1TCqYfhqAADkYgQQ60fIxgAAAABJRU5ErkJggg=='
const FAKE_PICTURE_BYTES = Buffer.from(FAKE_PICTURE_PNG_BASE64, 'base64')
const FAKE_PICTURE_ASSET_ID = `sha256:${createHash('sha256').update(FAKE_PICTURE_BYTES).digest('hex')}`

type FakeEvent = { type: string; data?: unknown; timestamp?: string }
type Handler = (event: FakeEvent) => void
const STEP_MS = 700

/**
 * The scripted session of the dev fake (slice 74a, B13.2): replies `Fake Copilot reply to: <first 60 characters>`, and a message with a
 * keyword asks the handlers of the session config: `approve-command` a shell request for `echo fake`, `write-file` a write for
 * `<folder>/fake.txt`, `ask-question` a question with two choices, `plan-please` an exit-plan request, `count-live` streams three lines of
 * shell output, `mcp-login` asks the MCP login handler of the config (slice 82b), `list-tools` names the tools of the config, `call-read <link>` and `call-start` call `read_session` and `start_session` through them (slice 83a), `call-start-linked <space>` and `call-list-spaces` call `start_session` with a space and `list_spaces` (slice 175b; ` on <computer>` after either passes `computer`, slice 258f), `call-send <link> <text>` and `call-list` call `send_to_session` and `list_sessions` (slice 121b), `call-done <link>` calls `mark_session_done` (slice 232b), `call-schedule <name>|<cron>|<prompt>` and `call-report <true|false>|<summary>` call `schedule_prompt` and `report_run` (slice 213a), `call-tool <name> <json>` calls any tool of the config (slice 214a), `make-picture` an image generation call with the PNG inline and `echo-attachment` the asset of an attached picture (slice 85a). Nothing runs and no file is written but its own memory. Its events are kept in `<DOZER_HOME>/fake-copilot/<account id>.json` for resume.
 */
function createFakeSession(account: Account, config: Record<string, unknown>, env: NodeJS.ProcessEnv | undefined, resumeId?: string): unknown {
  const memoryFile = join(dozerHome(env), 'fake-copilot', `${account.id}.json`)
  const readMemory = (): Record<string, FakeEvent[]> => {
    try {
      return existsSync(memoryFile) ? (JSON.parse(readFileSync(memoryFile, 'utf8')) as Record<string, FakeEvent[]>) : {}
    } catch {
      return {}
    }
  }
  const sessionId = resumeId ?? `fake-copilot-${Math.random().toString(36).slice(2, 10)}`
  writeSetupFile(account, config, env)
  const events: FakeEvent[] = resumeId ? (readMemory()[resumeId] ?? []) : []
  const handlers = new Set<Handler>()
  let counter = events.length
  let aborted = false
  let running = false
  let turns = events.filter((e) => e.type === 'user.message').length // slice 81a (B6.2): the turns this session object has run, for the usage figures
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

  const toolNames = (cfg: Record<string, unknown>): string[] => (Array.isArray(cfg['tools']) ? cfg['tools'].flatMap((t) => (isRecord(t) && typeof t['name'] === 'string' ? [t['name']] : [])) : [])

  /** Slice 83a (B5.2): one call of a tool of the config, with the start and complete events around it; the text it answered. */
  async function callLinkTool(name: string, args: Record<string, unknown>, messageId: string): Promise<string> {
    const tools = Array.isArray(config['tools']) ? config['tools'].filter(isRecord) : []
    const tool = tools.find((t) => t['name'] === name)
    const toolCallId = `fake-link-${messageId}-${name}`
    emit('tool.execution_start', { toolCallId, toolName: name, arguments: args })
    let text: string
    let success = true
    try {
      if (!tool || typeof tool['handler'] !== 'function') throw new Error(`No tool ${name}`)
      const result = (await (tool['handler'] as (a: unknown, i: unknown) => Promise<{ textResultForLlm: string; resultType: string }>)(args, { sessionId, toolCallId, toolName: name, arguments: args })) as { textResultForLlm: string; resultType: string }
      text = result.textResultForLlm
      success = result.resultType === 'success'
    } catch (error) {
      text = error instanceof Error ? error.message : String(error)
      success = false
    }
    emit('tool.execution_complete', { toolCallId, success, result: { content: text } })
    return text
  }

  async function turn(prompt: string, steered: boolean, displayPrompt?: string): Promise<void> {
    // Slice 84a (B7.1): a first message that carries an earlier conversation is answered with its size; the user's own text is what is shown and echoed.
    const carried = prompt.startsWith('<dozer-handover>')
    const shown = displayPrompt ?? prompt
    const text = carried ? `Fake Copilot reply with the earlier conversation (${prompt.length} characters) to: ${shown.slice(0, 60)}` : `Fake Copilot reply to: ${prompt.slice(0, 60)}`
    const id = `fake-m${++counter}`
    let refused: string | null = null
    const folder = String(config['workingDirectory'] ?? '')
    if (steered) {
      emit('assistant.message', { messageId: id, content: text })
      return
    }
    emit('user.message', { content: carried ? shown : prompt })
    // Slice 85a (B7.2): the asset Copilot makes of an attached picture, right after the message and before any tool: it is not a picture of the turn.
    if (prompt.includes('echo-attachment')) emit('session.binary_asset', { assetId: 'sha256:echo', byteLength: FAKE_PICTURE_BYTES.length, data: FAKE_PICTURE_PNG_BASE64, mimeType: 'image/png', type: 'image' })
    if (prompt.includes('approve-command')) {
      const answer = await call<{ kind: string; feedback?: string }>('onPermissionRequest', { kind: 'shell', fullCommandText: 'echo fake', commands: [{ identifier: 'echo', readOnly: true }], possiblePaths: [], possibleUrls: [], hasWriteFileRedirection: false, canOfferSessionApproval: true, intention: 'Say fake' })
      if (answer.kind === 'reject') refused = answer.feedback ?? 'no reason given'
    }
    if (prompt.includes('write-file') && !aborted) {
      const answer = await call<{ kind: string; feedback?: string }>('onPermissionRequest', { kind: 'write', fileName: join(folder, 'fake.txt'), diff: '+fake', newFileContents: 'fake', canOfferSessionApproval: true, intention: 'Write fake.txt' })
      if (answer.kind === 'reject') refused = answer.feedback ?? 'no reason given'
    }
    if (prompt.includes('mcp-login') && !aborted) {
      const servers = isRecord(config['mcpServers']) ? Object.entries(config['mcpServers']) : []
      const remote = servers.find(([, server]) => isRecord(server) && (server['type'] === 'http' || server['type'] === 'sse'))
      await call('onMcpAuthRequest', { requestId: 'fake-oauth', serverName: remote ? remote[0] : 'fake-oauth', serverUrl: 'http://127.0.0.1/fake', reason: 'initial' })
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
    // Slice 85a (B7.1): an image generation call. Without `imageGeneration.enabled` in the session config the SDK leaves the tool off: it fails.
    if (prompt.includes('make-picture') && !aborted) {
      const generation = config['imageGeneration']
      emit('tool.execution_start', { toolCallId: 'fake-picture', toolName: 'image_generation', arguments: { prompt: 'A small red square' } })
      if (isRecord(generation) && generation['enabled'] === true) {
        emit('session.binary_asset', { assetId: FAKE_PICTURE_ASSET_ID, byteLength: FAKE_PICTURE_BYTES.length, data: FAKE_PICTURE_PNG_BASE64, mimeType: 'image/png', type: 'image' })
        emit('tool.execution_complete', { toolCallId: 'fake-picture', success: true, result: { content: 'Generated 1 image.', contents: [{ type: 'image', data: FAKE_PICTURE_PNG_BASE64, mimeType: 'image/png' }] } })
      } else {
        emit('tool.execution_complete', { toolCallId: 'fake-picture', success: false, error: { message: 'Image generation is not enabled for this session.' } })
      }
    }
    // Slice 83a (B5.2): the link tools of the config, called as the SDK calls a handler; the events are those the runtime is expected to send.
    let tool: string | null = null
    if (prompt.includes('list-tools') && !aborted) tool = toolNames(config).join(', ') || 'none'
    const readAt = prompt.indexOf('call-read ')
    if (readAt >= 0 && !aborted) tool = await callLinkTool('read_session', { link: prompt.slice(readAt + 'call-read '.length).trim().split(/\s+/)[0] ?? '' }, id)
    // Slice 175b (B8): `call-start-linked <space>` calls `start_session` with that space (a linked session), `call-list-spaces` calls `list_spaces`.
    // Slice 258f (B9): ` on <computer>` after `call-start-linked <space>` or `call-list-spaces` passes it as `computer`.
    const linkedAt = /call-start-linked (\S+)(?: on ([^\n]+))?/.exec(prompt)
    if (linkedAt && !aborted) tool = await callLinkTool('start_session', { title: 'Fake linked', prompt: 'Fake linked task', space: linkedAt[1] ?? '', ...(linkedAt[2] ? { computer: linkedAt[2].trim() } : {}) }, id)
    else if (prompt.includes('call-start') && !aborted) tool = await callLinkTool('start_session', { title: 'Fake nested', prompt: 'Say hello' }, id)
    const spacesOn = /call-list-spaces on ([^\n]+)/.exec(prompt)
    if (prompt.includes('call-list-spaces') && !aborted) tool = await callLinkTool('list_spaces', spacesOn ? { computer: (spacesOn[1] ?? '').trim() } : {}, id)
    // Slice 232b (B6.4): `call-done <link>` calls `mark_session_done`.
    const doneAt = /call-done (\S+)/.exec(prompt)
    if (doneAt && !aborted) tool = await callLinkTool('mark_session_done', { link: doneAt[1] ?? '' }, id)
    // Slice 121b (B11.5): `call-send <link> <text to the end of the line>` calls `send_to_session`, `call-list` calls `list_sessions`.
    const sendAt = /call-send (\S+) ?([^\n]*)/.exec(prompt)
    if (sendAt && !aborted) tool = await callLinkTool('send_to_session', { link: sendAt[1] ?? '', message: sendAt[2] ?? '' }, id)
    if (/call-list(?!-)/.test(prompt) && !aborted) tool = await callLinkTool('list_sessions', {}, id)
    // Slice 213a (B3.7): `call-schedule <name>|<cron>|<prompt>` calls `schedule_prompt`, `call-report <true|false>|<summary>` calls `report_run`.
    const scheduleAt = /call-schedule ([^|\n]*)\|([^|\n]*)\|([^\n]*)/.exec(prompt)
    if (scheduleAt && !aborted) tool = await callLinkTool('schedule_prompt', { name: scheduleAt[1] ?? '', cron: scheduleAt[2] ?? '', prompt: scheduleAt[3] ?? '' }, id)
    // Slice 214a (B4.6): `call-tool <name> <json>` calls any tool of the config, with the JSON as its arguments (an invalid JSON is `{}`).
    const toolAt = /call-tool (\w+) ?([^\n]*)/.exec(prompt)
    if (toolAt && !aborted) tool = await callLinkTool(toolAt[1] ?? '', jsonArgs(toolAt[2] ?? ''), id)
    const reportAt = /call-report (true|false)\|([^\n]*)/.exec(prompt)
    if (reportAt && !aborted) tool = await callLinkTool('report_run', { news: reportAt[1] === 'true', ...((reportAt[2] ?? '').trim() !== '' ? { summary: (reportAt[2] ?? '').trim() } : {}) }, id)
    if (aborted) return
    const reply = `${refused === null ? text : `${text} (refused: ${refused})`}${tool !== null ? ` (tool: ${tool.slice(0, 200)})` : ''}`
    emit('assistant.message_delta', { messageId: id, deltaContent: reply })
    emit('assistant.message', { messageId: id, content: reply })
  }

  const session = {
    sessionId,
    on(handler: Handler): () => void {
      handlers.add(handler)
      return () => handlers.delete(handler)
    },
    async send(message: string | { prompt: string; mode?: string; displayPrompt?: string }): Promise<string> {
      const options = typeof message === 'string' ? { prompt: message } : message
      const steered = running && options.mode === 'immediate'
      if (running && !steered) {
        // enqueue: waits for the running turn, then runs
        const wait = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 50))
        void (async () => {
          while (running) await wait()
          await runTurn(options.prompt, false, options.displayPrompt)
        })()
        return `fake-msg-${++counter}`
      }
      if (steered) {
        void turn(options.prompt, true)
        return `fake-msg-${++counter}`
      }
      void runTurn(options.prompt, false, options.displayPrompt)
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
    },
    // Slice 81a (B6.2): the MCP servers of a session. Slice 82b (B6.2): its skills and slash commands.
    rpc: {
      skills: { list: async () => ({ skills: fakeSkills(config) }) },
      commands: {
        list: async () => ({ commands: FAKE_BUILTINS }),
        invoke: async (params: { name: string; input?: string }) => {
          const input = params.input ?? ''
          return { kind: 'agent-prompt', prompt: `Use the skill ${params.name}: ${input}`, displayPrompt: `/${params.name} ${input}`.trim() }
        }
      },
      mcp: {
        list: async () => ({ servers: [{ name: 'github', status: 'connected', source: 'builtin' }, { name: 'fake-broken', status: 'failed', source: 'user', error: 'fake failure' }] }),
        listTools: async (params: { serverName: string }) => {
          if (params.serverName !== 'github') throw new Error(`Server ${params.serverName} is not connected`)
          return { tools: [{ name: 'get_me' }, { name: 'search_code' }] }
        }
      }
    }
  }

  async function runTurn(prompt: string, steered: boolean, displayPrompt?: string): Promise<void> {
    running = true
    aborted = false
    try {
      await turn(prompt, steered, displayPrompt)
    } catch (error) {
      emit('session.error', { errorType: 'query', message: error instanceof Error ? error.message : String(error) })
    } finally {
      running = false
      if (!aborted) {
        // Slice 81a (B6.2): what the real runtime reports before it goes idle: the context size and the credits of the session so far.
        turns += 1
        emit('session.usage_info', { currentTokens: 10000 + 2000 * turns, tokenLimit: 128000, systemTokens: 4000, toolDefinitionsTokens: 3000, conversationTokens: 3000 + 2000 * turns, messagesLength: 2 * turns })
        emit('session.usage_checkpoint', { totalNanoAiu: 1_250_000_000 * turns })
      }
      remember()
      emit('session.idle', aborted ? { aborted: true } : {})
      remember()
    }
  }

  return session
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Slice 214a (B4.6): the JSON of a `call-tool` line as arguments; anything that is not a JSON object is `{}`. */
const jsonArgs = (raw: string): Record<string, unknown> => {
  try {
    const parsed: unknown = JSON.parse(raw)
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/** Slice 82b (B6.2): the built-in commands of the fake: `logout` and `allow-all` (alias `yolo`). */
const FAKE_BUILTINS = [
  { name: 'logout', description: 'Fake logout.', kind: 'builtin', allowDuringAgentExecution: false },
  { name: 'allow-all', aliases: ['yolo'], description: 'Fake allow all.', kind: 'builtin', allowDuringAgentExecution: false }
]

/** Slice 82b (B6.2): every `<dir>/<name>/SKILL.md` of the config's `skillDirectories` (custom, enabled, user-invocable), and one built-in skill. */
function fakeSkills(config: Record<string, unknown>): unknown[] {
  const dirs = Array.isArray(config['skillDirectories']) ? config['skillDirectories'].filter((d): d is string => typeof d === 'string') : []
  const skills: unknown[] = []
  for (const dir of dirs) {
    let names: string[] = []
    try {
      names = readdirSync(dir).sort()
    } catch {
      names = []
    }
    for (const name of names) {
      const path = join(dir, name, 'SKILL.md')
      if (existsSync(path)) skills.push({ name, description: 'Fake skill.', source: 'custom', userInvocable: true, enabled: true, path })
    }
  }
  skills.push({ name: 'fake-builtin-skill', description: 'Fake skill.', source: 'builtin', userInvocable: true, enabled: true })
  return skills
}

/**
 * Slice 82b (B6.2): what the session was created or resumed with, for the smoke: `<DOZER_HOME>/fake-copilot/setup-<account id>.json` with the
 * server names and types, the size of the instructions and the skill folders. No env, no header and no instruction text. Best effort.
 */
function writeSetupFile(account: Account, config: Record<string, unknown>, env: NodeJS.ProcessEnv | undefined): void {
  try {
    const servers = isRecord(config['mcpServers']) ? Object.entries(config['mcpServers']).map(([name, server]) => ({ name, type: isRecord(server) ? String(server['type'] ?? '') : '' })) : []
    const message = config['systemMessage']
    const content = isRecord(message) && typeof message['content'] === 'string' ? message['content'] : null
    const file = join(dozerHome(env), 'fake-copilot', `setup-${account.id}.json`)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify({ mcpServers: servers, ...(content !== null ? { systemMessageBytes: Buffer.byteLength(content) } : {}), skillDirectories: Array.isArray(config['skillDirectories']) ? config['skillDirectories'] : [] }))
  } catch {
    // the fake's setup record is best effort
  }
}

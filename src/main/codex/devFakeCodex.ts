import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Account } from '../../shared/contracts'
import { log } from '../platform/log'
import { dozerHome } from '../platform/paths'
import type { CodexConnection } from './connection'

/**
 * Slice 66, B6.2: a built-in fake of `codex app-server` for smoke runs (`DOZER_FAKE_CODEX=1`). It speaks the protocol of the check and
 * the login in memory: no process, no browser, no port 1455 and no file. The logged-in set lives in memory, per account id, for the life
 * of the app. Loaded only when the variable is set.
 *
 * Slice 68a, B10.2: it also answers threads and turns. A turn replies `Fake Codex reply to: <first 60 characters>`; a message that contains
 * `approve-command` first asks a command approval for `echo fake`, `ask-question` asks one question with two options, `plan-please` streams a
 * plan item, `cut-off` leaves half a message and a running command open, `bg-command` starts a command that survives an interrupt until it is terminated, `count-live` runs a command whose output streams, `search-web` runs a web search whose query arrives at completion, `make-picture` makes a picture (it only reports the path; see slice 75a), `fail-picture` a picture that was not made, `slow` keeps the turn running for `DOZER_FAKE_CODEX_SLOW_MS` (default 4 s) so Stop and a message while it works can be tried.
 *
 * Slice 73a: it records what a session handed it (the `config` and `developerInstructions` of `thread/start` and `thread/resume`, the extra skill roots,
 * the skill inputs of a turn) in `<DOZER_HOME>/fake-codex/setup-<account id>.json` for the smoke, answers `skills/list` from the extra roots (every
 * `<root>/<name>/SKILL.md`, plus one Codex system skill), and a message with `mcp-call` asks one `mcpServer/elicitation/request` for the tool `fx_echo`.
 *
 * Slice 76a: it answers `account/rateLimits/read` with the Go shape of CODEX-FACTS L-3 (one 30-day window; -32600 while the account is logged out),
 * sends `thread/tokenUsage/updated` and `account/rateLimits/updated` when a turn completes (the used percent grows by 1 per turn), and answers
 * `mcpServerStatus/list` with the servers the thread was started with (names only, from what was handed over) plus the built-in `codex_apps`.
 *
 * Slice 68b, B8: it keeps the turns of each thread (the user message, what the fake said, the command) in `<DOZER_HOME>/fake-codex/<account id>.json`,
 * so `thread/resume` with `initialTurnsPage` answers them after the app was restarted. It reads and writes nothing in the account's Codex home
 * (decisions 62, 63, 69: Dozer writes nothing into a config dir); the file is not under `run/`, which is cleared at app start.
 *
 * Slice 214a: `call-tool <name> <json>` asks any tool the thread was given, with the JSON as its arguments.
 * Slice 78a: a message with `call-read <link>` asks the client for the dynamic tool `read_session` of that link (`item/tool/call`, [not verified live]) and
 * says what came back (`Fake Codex got: <first 1,500 characters>`); `call-start` asks `start_session` (title `Fake nested`), `call-start-linked <space>` asks it with that space (title `Fake linked`, slice 175b) and `call-list-spaces` asks `list_spaces` and says the answer the same way (slice 258f: ` on <computer>` after either passes `computer`); `call-done <link>` asks `mark_session_done` (slice 232b). Slice 121b: `call-send <link> <text to the end of the line>` asks `send_to_session` and `call-list` asks `list_sessions`, answered the same way. Slice 213a: `call-schedule <name>|<cron>|<prompt>` asks `schedule_prompt` and `call-report <true|false>|<summary>` asks `report_run`. The
 * names of the `dynamicTools` a thread started with are recorded in `setup-<account id>.json` for the smoke.
 *
 * Slice 77b: `thread/read { threadId, includeTurns: true }` answers the same turns (every item); an unknown thread is an error, so the archive shows its copy of the rollout.
 */
interface FakeThreadTurn {
  id: string
  status: string
  items: Array<Record<string, unknown>>
}

/** Slice 214a (B4.6): the JSON of a `call-tool` line as arguments; anything that is not a JSON object is `{}`. */
const jsonArgs = (raw: string): Record<string, unknown> => {
  try {
    const parsed: unknown = JSON.parse(raw)
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

export function createDevFakeCodex(options: { loginMs?: number; slowMs?: number; startMs?: number; env?: NodeJS.ProcessEnv } = {}): { connect(account: Account): CodexConnection } {
  const loginMs = options.loginMs ?? Number(process.env['DOZER_FAKE_CODEX_LOGIN_MS'] ?? 1500)
  const slowMs = options.slowMs ?? Number(process.env['DOZER_FAKE_CODEX_SLOW_MS'] ?? 4000)
  /** `DOZER_FAKE_CODEX_START_MS`: how long `thread/start` takes, so a Stop during start-up can be tried (default 0). */
  /** `DOZER_FAKE_CODEX_LIVE_MS`: the time between the lines of `count-live` (default 400 ms). */
  const liveMs = Number(process.env['DOZER_FAKE_CODEX_LIVE_MS'] ?? 400)
  const startMs = options.startMs ?? Number(process.env['DOZER_FAKE_CODEX_START_MS'] ?? 0)
  const loggedIn = new Set<string>()
  const memory = new Map<string, Record<string, FakeThreadTurn[]>>()
  const memoryFile = (account: Account): string => join(dozerHome(options.env), 'fake-codex', `${account.id}.json`)
  /** The recorded turns of an account, newest last. The file is read once per account and written after every change. */
  function threadsOf(account: Account): Record<string, FakeThreadTurn[]> {
    let threads = memory.get(account.id)
    if (threads) return threads
    threads = {}
    try {
      const file = memoryFile(account)
      if (existsSync(file)) threads = JSON.parse(readFileSync(file, 'utf8')) as Record<string, FakeThreadTurn[]>
    } catch {
      threads = {}
    }
    memory.set(account.id, threads)
    return threads
  }
  function saveThreads(account: Account): void {
    try {
      const file = memoryFile(account)
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, JSON.stringify(threadsOf(account)))
    } catch {
      // a fake that cannot write its memory still answers; only a reopened session shows less
    }
  }

  /** Slice 73a: what the sessions of an account handed the fake, for the smoke to read. Written after every change; never under the account's config dir. */
  const handed: Record<string, { config: unknown; developerInstructions: unknown; extraRoots: string[]; skillInputs: unknown[]; starts: number; dynamicTools: string[] }> = {}
  function handedOf(account: Account): (typeof handed)[string] {
    return (handed[account.id] ??= { config: null, developerInstructions: null, extraRoots: [], skillInputs: [], starts: 0, dynamicTools: [] })
  }
  function saveHanded(account: Account): void {
    try {
      const file = join(dozerHome(options.env), 'fake-codex', `setup-${account.id}.json`)
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, JSON.stringify(handedOf(account)))
    } catch {
      // the smoke reads less; the fake still answers
    }
  }
  /** Slice 76a: the fake's usage of an account: the used percent of the monthly window, and the turns of each thread (for the token report). Memory only. */
  const usedPercent = new Map<string, number>()
  const resetsAt = Math.floor(Date.now() / 1000) + 30 * 86_400
  const rateLimitsOf = (account: Account): Record<string, unknown> => ({
    limitId: 'codex',
    primary: { usedPercent: usedPercent.get(account.id) ?? 2, windowDurationMins: 43_200, resetsAt },
    secondary: null,
    credits: { hasCredits: false, unlimited: false, balance: null },
    planType: 'go',
    rateLimitReachedType: null
  })

  /**
   * FIX 1 and 2: what the fake writes to disk keeps no secret. Of each MCP server only: `command` (the program, no args), `argsCount`, the url's origin
   * (no user, password, path or query; an unparsable url is `<redacted>`) and the env and header KEYS with `<redacted>` values.
   */
  function redactedConfig(config: unknown): unknown {
    const servers = (config as { mcp_servers?: Record<string, Record<string, unknown>> } | null)?.mcp_servers
    if (!servers || typeof servers !== 'object') return config ?? null
    const redactMap = (map: unknown): unknown => (map && typeof map === 'object' ? Object.fromEntries(Object.keys(map).map((key) => [key, '<redacted>'])) : '<redacted>')
    const originOf = (url: unknown): string => {
      try {
        return new URL(String(url)).origin
      } catch {
        return '<redacted>'
      }
    }
    const safe: Record<string, unknown> = {}
    for (const [name, server] of Object.entries(servers)) {
      const { command, args, url, env, http_headers: headers } = server ?? {}
      safe[name] = {
        ...(typeof command === 'string' ? { command } : {}),
        ...(Array.isArray(args) ? { argsCount: args.length } : {}),
        ...(url !== undefined ? { url: originOf(url) } : {}),
        ...(env !== undefined ? { env: redactMap(env) } : {}),
        ...(headers !== undefined ? { http_headers: redactMap(headers) } : {})
      }
    }
    return { ...(config as object), mcp_servers: safe }
  }
  /** `skills/list` of the fake: the skills under the extra roots (a folder with a `SKILL.md`), then one system skill. */
  function fakeSkills(account: Account, cwd: string, roots: string[]): Record<string, unknown> {
    const skills: Array<Record<string, unknown>> = []
    for (const root of roots) {
      let names: string[] = []
      try {
        names = readdirSync(root).sort()
      } catch {
        names = []
      }
      for (const name of names) {
        const path = join(root, name, 'SKILL.md')
        if (!existsSync(path)) continue
        const description = /^description:\s*(.+)$/m.exec(readFileSync(path, 'utf8'))?.[1] ?? ''
        skills.push({ name, description, path, scope: 'user', enabled: true, pluginId: null })
      }
    }
    skills.push({ name: 'fake-system-skill', description: 'A skill of Codex itself', path: join(account.configDir, 'skills', '.system', 'fake-system-skill', 'SKILL.md'), scope: 'system', enabled: true, pluginId: null })
    return { data: [{ cwd, skills, errors: [] }] }
  }

  function connect(account: Account): CodexConnection {
    let extraRoots: string[] = [] // extra roots live with the process (this connection)
    const lineListeners: Array<(line: string) => void> = []
    const closeListeners: Array<(reason: string) => void> = []
    let closed = false
    let timer: ReturnType<typeof setTimeout> | undefined
    // Slice 68a: the turn that runs, the requests the fake sent that wait for an answer, and the counters of its ids.
    interface FakeTurn {
      id: string
      threadId: string
      cancelled: boolean
      wake?: () => void
      /** What the turn did, for `thread/resume`. */
      record: FakeThreadTurn
    }
    let active: FakeTurn | null = null
    /** Decision 703: the commands that keep running after an interrupt, until `thread/backgroundTerminals/terminate` ends them. */
    const terminals = new Map<string, { itemId: string; processId: string; command: string }>()
    let serverCount = 0
    const waiting = new Map<number, (result: unknown) => void>()

    const emit = (message: Record<string, unknown>): void => {
      if (closed) return
      const line = JSON.stringify(message)
      for (const listener of [...lineListeners]) listener(line)
    }
    const close = (reason: string): void => {
      if (closed) return
      if (timer) clearTimeout(timer)
      if (active) {
        active.cancelled = true
        active.wake?.()
        active = null
      }
      closed = true
      for (const listener of [...closeListeners]) listener(reason)
    }

    const inputText = (params: unknown): string => {
      const input = (params as { input?: unknown } | null)?.input
      return Array.isArray(input) ? input.map((i) => ((i as { type?: string; text?: string }).type === 'text' ? ((i as { text?: string }).text ?? '') : '')).join('\n\n') : ''
    }
    const fakeTurn = (id: string, status: string, durationMs: number | null = null): Record<string, unknown> => ({ id, rootTurnId: null, items: [], itemsView: 'full', status, error: null, startedAt: 1, completedAt: null, durationMs })
    const pause = (turn: FakeTurn, ms: number): Promise<void> =>
      new Promise((resolve) => {
        const t = setTimeout(resolve, ms)
        turn.wake = () => {
          clearTimeout(t)
          resolve()
        }
      })
    /** A request of the server to the client; resolves with the client's result, or null when the turn is cancelled first. */
    const askClient = (turn: FakeTurn, method: string, params: Record<string, unknown>): Promise<unknown> =>
      new Promise((resolve) => {
        serverCount += 1
        const id = 9000 + serverCount
        waiting.set(id, resolve)
        turn.wake = () => {
          waiting.delete(id)
          resolve(null)
        }
        emit({ id, method, params: { threadId: turn.threadId, turnId: turn.id, startedAtMs: 1, ...params } })
      })
    const complete = (turn: FakeTurn, status: 'completed' | 'interrupted'): void => {
      if (active !== turn) return
      active = null
      turn.record.status = status
      saveThreads(account)
      if (status === 'completed') {
        // Slice 76a: what a real turn reports before it completes (CODEX-FACTS L-5): the token usage of the thread and the rate limits.
        const total = 14_238 + 1_200 * (threadsOf(account)[turn.threadId]?.length ?? 1)
        const breakdown = { totalTokens: total, inputTokens: total - 5, cachedInputTokens: 11_264, outputTokens: 5, reasoningOutputTokens: 0 }
        emit({ method: 'thread/tokenUsage/updated', params: { threadId: turn.threadId, turnId: turn.id, tokenUsage: { total: breakdown, last: breakdown, modelContextWindow: 258_400 } } })
        usedPercent.set(account.id, (usedPercent.get(account.id) ?? 2) + 1)
        emit({ method: 'account/rateLimits/updated', params: { rateLimits: rateLimitsOf(account), rateLimitsByLimitId: null } })
      }
      emit({ method: 'turn/completed', params: { threadId: turn.threadId, turn: fakeTurn(turn.id, status, 12) } })
    }
    const say = (turn: FakeTurn, itemId: string, text: string, type: 'agentMessage' | 'plan' = 'agentMessage'): void => {
      const item = { type, id: itemId, text: '', phase: null }
      emit({ method: 'item/started', params: { threadId: turn.threadId, turnId: turn.id, startedAtMs: 1, item } })
      const half = Math.ceil(text.length / 2)
      for (const delta of [text.slice(0, half), text.slice(half)]) {
        if (delta !== '') emit({ method: type === 'plan' ? 'item/plan/delta' : 'item/agentMessage/delta', params: { threadId: turn.threadId, turnId: turn.id, itemId, delta } })
      }
      emit({ method: 'item/completed', params: { threadId: turn.threadId, turnId: turn.id, completedAtMs: 2, item: { ...item, text } } })
      turn.record.items.push({ ...item, text, completedAtMs: Date.now() })
    }
    const runTurn = async (turn: FakeTurn, text: string): Promise<void> => {
      emit({ method: 'turn/started', params: { threadId: turn.threadId, turn: fakeTurn(turn.id, 'inProgress') } })
      await pause(turn, 30)
      if (turn.cancelled) return
      const at = { threadId: turn.threadId, turnId: turn.id }
      if (text.includes('cut-off')) {
        // Half a message and a running command, then the turn waits (`DOZER_FAKE_CODEX_SLOW_MS`): what Stop cuts short.
        const messageId = `${turn.id}-cut`
        emit({ method: 'item/started', params: { ...at, startedAtMs: 1, item: { type: 'agentMessage', id: messageId, text: '', phase: null } } })
        for (const delta of ["I'll print each number ", 'in sequence, waiting one second between lines.']) emit({ method: 'item/agentMessage/delta', params: { ...at, itemId: messageId, delta } })
        emit({ method: 'item/started', params: { ...at, startedAtMs: 1, item: { type: 'commandExecution', id: `${turn.id}-run`, command: 'for i in 1 2 3; do echo $i; sleep 1; done', cwd: '/', status: 'inProgress', commandActions: [], aggregatedOutput: null, exitCode: null, durationMs: null } } })
        await pause(turn, slowMs)
        if (turn.cancelled) return
      }
      if (text.includes('bg-command')) {
        // A command that outlives an interrupt: it stays in the background terminals until the client terminates it.
        const item = { type: 'commandExecution', id: `${turn.id}-bg`, command: 'sleep 30 # bg-command', cwd: '/', processId: 'p-bg', status: 'inProgress', commandActions: [], aggregatedOutput: null, exitCode: null, durationMs: null }
        emit({ method: 'item/started', params: { ...at, startedAtMs: 1, item } })
        terminals.set('p-bg', { itemId: item.id, processId: 'p-bg', command: item.command })
        await pause(turn, slowMs)
        if (turn.cancelled) return
      }
      if (text.includes('count-live')) {
        // A command that prints a line every `DOZER_FAKE_CODEX_LIVE_MS` (default 400 ms) for five lines: its output streams while it runs.
        const item = { type: 'commandExecution', id: `${turn.id}-count`, command: 'for i in 1 2 3 4 5; do echo line $i; sleep 1; done', cwd: '/', status: 'inProgress', commandActions: [], aggregatedOutput: null, exitCode: null, durationMs: null }
        emit({ method: 'item/started', params: { ...at, startedAtMs: 1, item } })
        let output = ''
        for (let n = 1; n <= 5; n++) {
          await pause(turn, liveMs)
          if (turn.cancelled) return
          const delta = `line ${n}\n`
          output += delta
          emit({ method: 'item/commandExecution/outputDelta', params: { ...at, itemId: item.id, delta } })
        }
        const done = { ...item, status: 'completed', aggregatedOutput: output, exitCode: 0 }
        emit({ method: 'item/completed', params: { ...at, completedAtMs: 2, item: done } })
        turn.record.items.push({ ...done, completedAtMs: Date.now() })
      }
      if (text.includes('search-web')) {
        // Codex starts a web search before it knows the query and completes it with the query.
        const search = { type: 'webSearch', id: `${turn.id}-web`, action: null, results: null }
        emit({ method: 'item/started', params: { ...at, startedAtMs: 1, item: { ...search, query: '' } } })
        await pause(turn, 100)
        if (turn.cancelled) return
        emit({ method: 'item/completed', params: { ...at, completedAtMs: 2, item: { ...search, query: 'latest node lts' } } })
      }
      if (text.includes('make-picture') || text.includes('fail-picture')) {
        // Slice 75a: a picture. The fake only REPORTS where Codex saved it (`<account Codex home>/generated_images/<thread id>/fake-picture.png`) and writes
        // nothing there (decisions 62, 63, 69): a smoke places a PNG at that path itself, as Codex would. `fail-picture` is a picture that was not made.
        const id = `${turn.id}-picture`
        const failed = text.includes('fail-picture')
        const base = { type: 'imageGeneration', id, revisedPrompt: 'A fake picture of a fox', result: '', savedPath: null }
        emit({ method: 'item/started', params: { ...at, startedAtMs: 1, item: { ...base, status: 'inProgress' } } })
        await pause(turn, 100)
        if (turn.cancelled) return
        const done = failed
          ? { ...base, status: 'failed', error: { message: 'The fake picture was refused.' } }
          : { ...base, status: 'completed', result: 'iVBORw0KGgo='.repeat(200), savedPath: join(account.configDir, 'generated_images', turn.threadId, 'fake-picture.png') }
        emit({ method: 'item/completed', params: { ...at, completedAtMs: 2, item: done } })
        turn.record.items.push({ ...done, result: '', completedAtMs: Date.now() })
      }
      if (text.includes('mcp-call')) {
        // Slice 73a: an MCP tool call asks first (CODEX-FACTS X-1); accept runs it, decline fails it, cancel ends the turn.
        const answer = (await askClient(turn, 'mcpServer/elicitation/request', {
          serverName: 'fx', mode: 'form', message: 'Allow the fx MCP server to run tool "fx_echo"?', requestedSchema: { type: 'object', properties: {} },
          _meta: { codex_approval_kind: 'mcp_tool_call', persist: ['session', 'always'], tool_name: 'fx_echo', tool_description: 'Echo a word', tool_params: { word: 'hi' }, tool_params_display: [{ name: 'word', value: 'hi' }] }
        })) as { action?: string } | null
        if (turn.cancelled || answer === null || answer.action === 'cancel') return complete(turn, 'interrupted')
        const ran = answer.action === 'accept'
        const item = { type: 'mcpToolCall', id: `${turn.id}-mcp`, server: 'fx', tool: 'fx_echo', status: 'inProgress', arguments: { word: 'hi' }, appContext: null, result: null, error: null }
        emit({ method: 'item/started', params: { ...at, startedAtMs: 1, item } })
        const done = { ...item, status: ran ? 'completed' : 'failed', result: ran ? { content: [{ type: 'text', text: 'hello' }] } : null, error: ran ? null : { message: 'user cancelled MCP tool call' } }
        emit({ method: 'item/completed', params: { ...at, completedAtMs: 2, item: done } })
        turn.record.items.push({ ...done, completedAtMs: Date.now() })
      }
      const callRead = /call-read (\S+)/.exec(text)
      // Slice 121b (B11.5): `call-send <link> <text to the end of the line>` asks `send_to_session`, `call-list` asks `list_sessions`.
      const callSend = /call-send (\S+) ?([^\n]*)/.exec(text)
      const callList = /call-list(?!-)/.test(text)
      // Slice 175b (B8): `call-start-linked <space>` asks `start_session` with that space, `call-list-spaces` asks `list_spaces`.
      const callLinked = /call-start-linked (\S+)(?: on ([^\n]+))?/.exec(text)
      // Slice 258f (B9): ` on <computer>` after either of the two passes it as `computer`.
      const callSpaces = text.includes('call-list-spaces')
      const spacesOn = /call-list-spaces on ([^\n]+)/.exec(text)
      // Slice 232b (B6.4): `call-done <link>` asks `mark_session_done`.
      const callDone = /call-done (\S+)/.exec(text)
      // Slice 213a (B3.7): `call-schedule <name>|<cron>|<prompt>` asks `schedule_prompt`, `call-report <true|false>|<summary>` asks `report_run`.
      const callSchedule = /call-schedule ([^|\n]*)\|([^|\n]*)\|([^\n]*)/.exec(text)
      const callReport = /call-report (true|false)\|([^\n]*)/.exec(text)
      // Slice 214a (B4.6): `call-tool <name> <json>` asks any tool the thread was given, with the JSON as its arguments (an invalid JSON is `{}`).
      const callTool = /call-tool (\w+) ?([^\n]*)/.exec(text)
      const called = callTool !== null || callDone !== null || callRead !== null || callSend !== null || callList || callLinked !== null || callSpaces || callSchedule !== null || callReport !== null || text.includes('call-start')
      if (called) {
        // Slice 78a (B2): a dynamic tool call of Dozer' link tools; the answer comes back as the text of the reply.
        const tool = callTool ? (callTool[1] as string) : callDone ? 'mark_session_done' : callRead ? 'read_session' : callSend ? 'send_to_session' : callList ? 'list_sessions' : callSpaces ? 'list_spaces' : callSchedule ? 'schedule_prompt' : callReport ? 'report_run' : 'start_session'
        const args = callTool
          ? jsonArgs(callTool[2] ?? '')
          : callDone
          ? { link: callDone[1] }
          : callRead
          ? { link: callRead[1] }
          : callSchedule
            ? { name: callSchedule[1], cron: callSchedule[2], prompt: callSchedule[3] }
            : callReport
              ? { news: callReport[1] === 'true', ...((callReport[2] ?? '').trim() !== '' ? { summary: (callReport[2] ?? '').trim() } : {}) }
              : callSend
                ? { link: callSend[1], message: callSend[2] }
                : callSpaces
                  ? spacesOn
                    ? { computer: (spacesOn[1] as string).trim() }
                    : {}
                  : callList
                    ? {}
                    : callLinked
                      ? { title: 'Fake linked', prompt: 'Fake linked task', space: callLinked[1], ...(callLinked[2] ? { computer: callLinked[2].trim() } : {}) }
                      : { title: 'Fake nested', prompt: 'Fake nested task' }
        const item = { type: 'dynamicToolCall', id: `${turn.id}-dyn`, namespace: null, tool, arguments: args, status: 'inProgress', contentItems: null, success: null, durationMs: null }
        emit({ method: 'item/started', params: { ...at, startedAtMs: 1, item } })
        const result = (await askClient(turn, 'item/tool/call', { callId: `${turn.id}-call`, namespace: null, tool, arguments: args })) as { contentItems?: Array<{ text?: string }>; success?: boolean } | null
        if (turn.cancelled || result === null) return complete(turn, 'interrupted')
        const answerText = (result.contentItems ?? []).map((c) => c.text ?? '').join('\n')
        const done = { ...item, status: result.success === false ? 'failed' : 'completed', success: result.success ?? null, contentItems: result.contentItems ?? [], durationMs: 5 }
        emit({ method: 'item/completed', params: { ...at, completedAtMs: 2, item: done } })
        turn.record.items.push({ ...done, completedAtMs: Date.now() })
        say(turn, `${turn.id}-got`, `Fake Codex got: ${answerText.slice(0, 1500)}`)
      }
      if (text.includes('approve-command')) {
        const answer = (await askClient(turn, 'item/commandExecution/requestApproval', {
          kind: 'command', itemId: `${turn.id}-cmd`, environmentId: null, command: 'echo fake', cwd: '/', reason: 'May I run echo fake?'
        })) as { decision?: string } | null
        if (turn.cancelled || answer === null || answer.decision === 'cancel') return complete(turn, 'interrupted')
        const ran = answer.decision === 'accept' || answer.decision === 'acceptForSession'
        const item = { type: 'commandExecution', id: `${turn.id}-cmd`, command: 'echo fake', cwd: '/', status: 'inProgress', commandActions: [], aggregatedOutput: null, exitCode: null, durationMs: null }
        emit({ method: 'item/started', params: { threadId: turn.threadId, turnId: turn.id, startedAtMs: 1, item } })
        const done = { ...item, status: ran ? 'completed' : 'declined', aggregatedOutput: ran ? 'fake\n' : '', exitCode: ran ? 0 : null }
        emit({ method: 'item/completed', params: { threadId: turn.threadId, turnId: turn.id, completedAtMs: 2, item: done } })
        turn.record.items.push({ ...done, completedAtMs: Date.now() })
      }
      if (text.includes('ask-question')) {
        const answer = (await askClient(turn, 'item/tool/requestUserInput', {
          itemId: `${turn.id}-ask`, isBlocking: true, autoResolutionMs: null,
          questions: [{ id: 'q1', header: 'Pick', question: 'Which one?', isOther: false, isSecret: false, options: [{ label: 'First', description: 'the first' }, { label: 'Second', description: 'the second' }] }]
        })) as { answers?: Record<string, { answers: string[] }> } | null
        if (turn.cancelled || answer === null) return
        say(turn, `${turn.id}-answer`, `You picked: ${answer.answers?.['q1']?.answers[0] ?? 'nothing'}`)
      } else if (text.includes('plan-please')) {
        say(turn, `${turn.id}-plan`, '1. Look at the folder\n2. Make the change\n3. Check it', 'plan')
      } else if (!called) {
        say(turn, `${turn.id}-msg`, `Fake Codex reply to: ${text.slice(0, 60)}`)
      }
      if (text.includes('slow')) await pause(turn, slowMs)
      if (!turn.cancelled) complete(turn, 'completed')
    }

    /** What a real Codex answers when `itemsView` is not `full`: the user message and the last agent message of the turn only. */
    const summaryItems = (items: Array<Record<string, unknown>>): Array<Record<string, unknown>> => {
      const lastAgent = [...items].reverse().find((i) => i['type'] === 'agentMessage')
      return items.filter((i) => i['type'] === 'userMessage' || i === lastAgent)
    }

    /** `thread/start` and `thread/resume`: what the session handed over, as the smoke reads it back. */
    const noteStart = (params: unknown): void => {
      const given = (params ?? {}) as { config?: unknown; developerInstructions?: unknown; dynamicTools?: unknown }
      const record = handedOf(account)
      if (Array.isArray(given.dynamicTools)) record.dynamicTools = given.dynamicTools.flatMap((t) => (typeof (t as { name?: unknown })?.name === 'string' ? [(t as { name: string }).name] : []))
      record.config = redactedConfig(given.config)
      record.developerInstructions = given.developerInstructions ?? null
      record.starts += 1
      saveHanded(account)
    }

    const answer = (id: number, method: string, params: unknown): void => {
      switch (method) {
        case 'thread/start': {
          // A new id each time: the memory of the threads outlives the app, so a counter would meet an old thread after a restart.
          const threadId = `fake-thread-${randomUUID().slice(0, 8)}`
          noteStart(params)
          return void setTimeout(() => emit({ id, result: { thread: { id: threadId }, model: 'fake-codex-model', modelProvider: 'openai', reasoningEffort: null } }), startMs)
        }
        case 'thread/resume': {
          const threadId = (params as { threadId?: string } | null)?.threadId ?? 'fake-thread-0'
          noteStart(params)
          const page = (params as { initialTurnsPage?: { limit?: number; itemsView?: string } | null } | null)?.initialTurnsPage
          const turns = threadsOf(account)[threadId] ?? []
          const limit = typeof page?.limit === 'number' ? page.limit : 30
          const newestFirst = [...turns].reverse()
          const initialTurnsPage = page ? { data: newestFirst.slice(0, limit).map((t) => ({ ...fakeTurn(t.id, t.status, 12), items: page.itemsView === 'full' ? t.items : summaryItems(t.items) })), nextCursor: newestFirst.length > limit ? 'older' : null } : null
          return emit({ id, result: { thread: { id: threadId }, model: 'fake-codex-model', reasoningEffort: null, collaborationMode: null, initialTurnsPage } })
        }
        case 'thread/read': {
          // Slice 77b: the archive view of a Codex session. A thread the fake never ran has no turns to give: it answers an error, as Codex does for a thread
          // it does not know, and the archive falls back to its copy of the rollout. Nothing is written (decisions 62, 63, 69).
          const given = params as { threadId?: string; includeTurns?: boolean } | null
          const threadId = given?.threadId ?? ''
          const known = threadsOf(account)[threadId]
          if (!known) return emit({ id, error: { code: -32600, message: `thread not found: ${threadId}` } })
          return emit({ id, result: { thread: { id: threadId, model: 'fake-codex-model', turns: given?.includeTurns ? known.map((t) => ({ ...fakeTurn(t.id, t.status, 12), items: t.items })) : [] } } })
        }
        case 'skills/extraRoots/set': {
          const roots = (params as { extraRoots?: unknown } | null)?.extraRoots
          extraRoots = Array.isArray(roots) ? roots.filter((r): r is string => typeof r === 'string') : []
          handedOf(account).extraRoots = extraRoots
          saveHanded(account)
          return emit({ id, result: {} })
        }
        case 'skills/list': {
          const cwd = (params as { cwds?: string[] } | null)?.cwds?.[0] ?? '/'
          return emit({ id, result: fakeSkills(account, cwd, extraRoots) })
        }
        case 'turn/start': {
          const threadId = (params as { threadId?: string } | null)?.threadId ?? ''
          const userText = inputText(params)
          const skillItems = ((params as { input?: unknown[] } | null)?.input ?? []).filter((i) => (i as { type?: string }).type === 'skill')
          if (skillItems.length > 0) {
            handedOf(account).skillInputs.push(...skillItems)
            saveHanded(account)
          }
          const turnId = `fake-turn-${randomUUID().slice(0, 8)}`
          const record: FakeThreadTurn = { id: turnId, status: 'inProgress', items: [{ type: 'userMessage', id: `${turnId}-user`, content: [{ type: 'text', text: userText, text_elements: [] }], completedAtMs: Date.now() }] }
          const turns = (threadsOf(account)[threadId] ??= [])
          turns.push(record)
          const turn: FakeTurn = { id: record.id, threadId, cancelled: false, record }
          active = turn
          emit({ id, result: { turn: fakeTurn(turn.id, 'inProgress') } })
          void runTurn(turn, userText)
          return
        }
        case 'turn/steer': {
          if (!active) return emit({ id, error: { code: -32600, message: 'no active turn' } })
          emit({ id, result: { turnId: active.id } })
          say(active, `${active.id}-steer-${++serverCount}`, `Fake Codex took: ${inputText(params).slice(0, 60)}`)
          return
        }
        case 'thread/backgroundTerminals/list':
          return emit({ id, result: { data: [...terminals.values()].map((t) => ({ ...t, cwd: '/', osPid: 4242, cpuPercent: 0, rssKb: 1 })), nextCursor: null } })
        case 'thread/backgroundTerminals/terminate': {
          const processId = (params as { processId?: string } | null)?.processId ?? ''
          const known = terminals.delete(processId)
          if (known) log('info', 'codex-fake', 'background terminal terminated', { processId })
          return emit({ id, result: { terminated: known } })
        }
        case 'thread/backgroundTerminals/clean':
          terminals.clear()
          return emit({ id, result: {} })
        case 'turn/interrupt': {
          const turn = active
          emit({ id, result: {} })
          if (turn) {
            turn.cancelled = true
            turn.wake?.()
            setTimeout(() => complete(turn, 'interrupted'), 20)
          }
          return
        }
        case 'mcpServerStatus/list': {
          const servers = (handedOf(account).config as { mcp_servers?: Record<string, unknown> } | null)?.mcp_servers
          const names = [...Object.keys(servers ?? {}), 'codex_apps']
          return emit({
            id,
            result: { data: names.map((name) => ({ name, runtimeStatus: 'connected', authStatus: 'unsupported', tools: name === 'codex_apps' ? {} : { [`${name}_echo`]: {} }, toolsError: null, httpOrigin: null, pluginId: null })), nextCursor: null }
          })
        }
        case 'model/list':
          return emit({
            id,
            result: {
              data: ['fake-codex-model', 'fake-codex-small'].map((model, index) => ({
                id: model, model, displayName: index === 0 ? 'Fake Codex' : 'Fake Codex Small', description: 'A fake model for smoke runs', hidden: false, isDefault: index === 0,
                defaultReasoningEffort: 'medium', inputModalities: ['text'],
                supportedReasoningEfforts: [{ reasoningEffort: 'low', description: 'Fast' }, { reasoningEffort: 'medium', description: 'Balanced' }, { reasoningEffort: 'high', description: 'Deep' }]
              })),
              nextCursor: null
            }
          })
        default:
          return answerAccount(id, method)
      }
    }

    const answerAccount = (id: number, method: string): void => {
      switch (method) {
        case 'initialize':
          return emit({ id, result: { userAgent: 'dev-fake', codexHome: account.configDir, platformFamily: 'unix', platformOs: 'macos' } })
        case 'account/read':
          return emit({
            id,
            result: loggedIn.has(account.id)
              ? { account: { type: 'chatgpt', email: 'test-codex@example.com', planType: 'go', workspaceName: null }, userId: null, requiresOpenaiAuth: true }
              : { account: null, userId: null, requiresOpenaiAuth: true }
          })
        case 'account/login/start':
          emit({ id, result: { type: 'chatgpt', loginId: 'fake-login', authUrl: 'https://auth.openai.com/oauth/authorize?fake=1' } })
          timer = setTimeout(() => {
            loggedIn.add(account.id)
            emit({ method: 'account/login/completed', params: { loginId: 'fake-login', success: true, error: null, onboardingEntrypoint: null } })
          }, loginMs)
          return
        case 'account/rateLimits/read':
          if (!loggedIn.has(account.id)) return emit({ id, error: { code: -32600, message: 'codex account authentication required to read rate limits' } })
          return emit({ id, result: { rateLimits: rateLimitsOf(account), rateLimitsByLimitId: { codex: rateLimitsOf(account) } } })
        case 'account/login/cancel':
          if (timer) clearTimeout(timer)
          return emit({ id, result: { status: 'canceled' } })
        case 'account/logout':
          loggedIn.delete(account.id)
          return emit({ id, result: {} })
        default:
          return emit({ id, error: { code: -32601, message: 'Method not found' } })
      }
    }

    return {
      transport: {
        write(line) {
          if (closed) return
          let message: Record<string, unknown>
          try {
            message = JSON.parse(line) as Record<string, unknown>
          } catch {
            return
          }
          if (typeof message['method'] === 'string' && typeof message['id'] === 'number') answer(message['id'], message['method'], message['params'])
          else if (message['method'] === undefined && typeof message['id'] === 'number') {
            // The client's answer to a request the fake sent.
            const resolve = waiting.get(message['id'])
            waiting.delete(message['id'])
            resolve?.(message['result'] ?? null)
          }
        },
        onLine: (listener) => void lineListeners.push(listener),
        onClose: (listener) => void closeListeners.push(listener),
        close: () => close('exit 0')
      },
      stop: async () => close('exit 0')
    }
  }

  return { connect }
}

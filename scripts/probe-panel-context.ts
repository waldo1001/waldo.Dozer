/**
 * Slice 17a probes P-1 and P-2 (docs/slices/17-right-panel.md).
 *
 *   P-1  What does `getContextUsage({ detail: 'summary' })` hold before any turn, after a turn and during a turn? Are
 *        `categories[].id` and `tokens` filled in `summary`, and does the call reject mid-turn?
 *   P-2  Do `mcpServerStatus()`, `reconnectMcpServer()` and `stopTask()` answer while a turn runs, or do they block?
 *
 * Two modes. Build first (from the repo root; the bundle goes to `out/`, which is gitignored, so the external SDK import resolves):
 *
 *   node_modules/.bin/rolldown scripts/probe-panel-context.ts --platform node --format esm \
 *     --external @anthropic-ai/claude-agent-sdk --file out/probe/panel-context.mjs
 *
 * 1. Fixture, NO login (a session can run it): `node out/probe/panel-context.mjs <scratch>`. `<scratch>` must be a new or empty folder,
 *    or one a probe made (it holds `.probe-panel-fixture`), strictly inside the temp dir; anything else is refused before a single file
 *    is deleted. An empty account dir, a scratch HOME, a STUB `security` first on PATH (it exits 44 and logs the sub-command only, so the
 *    real keychain is never called; decision 114), a prompt that never yields, so no model call is made. Prints the stub's call count.
 *    Answers "before any turn" of P-1 and the idle baseline of P-2.
 * 2. Live, MANUAL, WALDO ONLY (one logged-in `Test-*` account in a SCRATCH `CLAUNES_HOME`, `<scratch>/accounts/<id>/claude`):
 *    `node out/probe/panel-context.mjs --live <configDir> <work> [model] [--during-turn]`. Model `haiku` by default. Costs one tiny
 *    turn, or with `--during-turn` one turn that runs `sleep 30` in Bash. It runs with the REAL HOME, PATH and `security` (the login of
 *    that account may live in the keychain), so it REFUSES to start when `CLAUNES_AGENTS_SESSION=1` (a Claunes session, an agent, or a
 *    terminal tab of the app: `buildShellEnv` -> `buildSessionEnv` sets that marker for the tab's shell too, `src/main/terminal/shellEnv.ts`,
 *    `src/main/profiles/env.ts:67`) or `CLAUDECODE` is set (Claude Code sets it for the commands its Bash tool runs). Waldo runs it from a normal Terminal window. Both paths must be strictly inside the temp dir or `/tmp`
 *    and clear of `~/.claude`, `~/.claunes`, `~/.clauth` and `~/.claude.json`. `canUseTool` allows only a `Bash` command starting with
 *    `sleep ` and denies the rest. It exits 1 when the turn ends in an error (for example not logged in) or when `--during-turn` never ran.
 *
 * Prints structure only (ids, kinds, counts, token numbers, elapsed ms, error text), never a token, an email, a prompt or a
 * file's content. The fixture MCP server (`probe-mcp`, stdio `/usr/bin/true`) is passed inline in `mcpServers`: it holds no
 * secret, so the argv exposure of decision 80 does not apply to this probe.
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { query, type Options, type Query, type SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { buildSessionEnv } from '../src/main/profiles/env'
import { bin, check, checkStubUsed, exitCode, isObject, makeFixture, neverPrompt, printStub, refuseInSession, refuseReal, scrub, timed } from './probe-panel-common'

const args = process.argv.slice(2)
const live = args[0] === '--live'
const duringTurn = args.includes('--during-turn')
const positional = args.filter((a, i) => !(a === '--live' || a === '--during-turn') && !(i === 0 && live))
const MCP = { 'probe-mcp': { type: 'stdio' as const, command: '/usr/bin/true' } }

/** What `getContextUsage({ detail: 'summary' })` held, as structure. */
function describeContext(label: string, raw: unknown, root: string): { categoriesWithId: number; categoriesWithTokens: number; count: number } {
  const facts = { categoriesWithId: 0, categoriesWithTokens: 0, count: 0 }
  console.log(`--- ${label}`)
  if (!isObject(raw)) return console.log('not an object'), facts
  console.log(`keys: ${Object.keys(raw).sort().join(', ')}`)
  const cats = Array.isArray(raw['categories']) ? (raw['categories'] as Record<string, unknown>[]) : []
  facts.count = cats.length
  console.log(`categories: ${cats.length}`)
  for (const c of cats) {
    if (typeof c['id'] === 'string') facts.categoriesWithId += 1
    if (typeof c['tokens'] === 'number' && c['tokens'] > 0) facts.categoriesWithTokens += 1
    console.log(`  id=${String(c['id'])} kind=${String(c['kind'])} tokens=${String(c['tokens'])} isDeferred=${String(c['isDeferred'])} name=${JSON.stringify(c['name'])}`)
  }
  for (const k of ['totalTokens', 'maxTokens', 'rawMaxTokens', 'percentage', 'autoCompactThreshold', 'isAutoCompactEnabled', 'model']) console.log(`${k}: ${JSON.stringify(raw[k])}`)
  const mem = Array.isArray(raw['memoryFiles']) ? (raw['memoryFiles'] as Record<string, unknown>[]) : []
  console.log(`memoryFiles: ${mem.length}${mem.length ? ' -> ' + mem.map((m) => `${scrub(String(m['path']), root).split('/').slice(-2).join('/')}(${String(m['type'])},${String(m['tokens'])})`).join(', ') : ''}`)
  const tools = Array.isArray(raw['mcpTools']) ? (raw['mcpTools'] as Record<string, unknown>[]) : []
  console.log(`mcpTools: ${tools.length}${tools.length ? ' servers=' + [...new Set(tools.map((t) => String(t['serverName'])))].join(',') : ''}`)
  console.log(`mcpInstructions: ${Array.isArray(raw['mcpInstructions']) ? raw['mcpInstructions'].length : 'absent'}  agents: ${Array.isArray(raw['agents']) ? raw['agents'].length : 'absent'}  messageBreakdown: ${isObject(raw['messageBreakdown']) ? 'present' : 'absent'}  apiUsage: ${raw['apiUsage'] === null ? 'null' : isObject(raw['apiUsage']) ? 'present' : 'absent'}`)
  return facts
}

const summary = (q: Query) => () => q.getContextUsage({ detail: 'summary' })

async function fixtureMode(): Promise<void> {
  const [scratch] = positional
  if (!scratch) throw new Error('usage: probe-panel-context <scratch> | --live <configDir> <work> [model] [--during-turn]')
  const fx = makeFixture(scratch)
  const q = query({ prompt: neverPrompt(), options: { ...fx.options, mcpServers: MCP } })
  try {
    await Promise.race([q.initializationResult(), new Promise<never>((_, rej) => setTimeout(() => rej(new Error('init timeout 45 s')), 45_000))])
    const ctx = await timed(summary(q), 20_000)
    console.log(`getContextUsage(summary) before any turn: ${ctx.outcome} in ${ctx.ms} ms${ctx.error ? ` error=${ctx.error}` : ''}`)
    const f = describeContext('P-1 before any turn (fixture, no login)', ctx.value, fx.root)
    const status = await timed(() => q.mcpServerStatus(), 20_000)
    console.log(`--- P-2 idle baseline\nmcpServerStatus: ${status.outcome} in ${status.ms} ms ${status.value ? JSON.stringify(status.value.map((s) => ({ name: s.name, status: s.status, scope: s.scope, source: s.source }))) : status.error ?? ''}`)
    const reconnect = await timed(() => q.reconnectMcpServer('probe-mcp'), 20_000)
    console.log(`reconnectMcpServer(probe-mcp): ${reconnect.outcome} in ${reconnect.ms} ms${reconnect.error ? ` error=${scrub(reconnect.error, fx.root)}` : ''}`)
    const stop = await timed(() => q.stopTask('no-such-task'), 20_000)
    console.log(`stopTask(no-such-task): ${stop.outcome} in ${stop.ms} ms${stop.error ? ` error=${scrub(stop.error, fx.root)}` : ''}`)
    console.log('---')
    check('getContextUsage(summary) answers before any turn', ctx.outcome === 'answered', ctx.error ?? '')
    check('summary holds categories', f.count > 0, `${f.count} categories`, false)
    check('every category has an id in summary', f.count > 0 && f.categoriesWithId === f.count, `${f.categoriesWithId}/${f.count}`, false)
    check('some category has tokens > 0 in summary', f.categoriesWithTokens > 0, `${f.categoriesWithTokens}/${f.count}`, false)
    check('mcpServerStatus lists probe-mcp', Array.isArray(status.value) && status.value.some((s) => s.name === 'probe-mcp'), '', false)
    printStub(fx, 'P-1/P-2 fixture')
    checkStubUsed(fx)
  } finally {
    q.close()
  }
}

async function liveMode(): Promise<void> {
  const [argDir, argWork, model = 'haiku'] = positional
  if (!argDir || !argWork) throw new Error('usage: probe-panel-context --live <configDir> <work> [model] [--during-turn]')
  refuseInSession()
  const configDir = refuseReal(argDir)
  const work = refuseReal(argWork)
  const cwd = join(work, 'cwd')
  mkdirSync(cwd, { recursive: true })
  const tasks: string[] = []
  const t0 = Date.now()
  const stamp = (): string => `${String(Date.now() - t0).padStart(6)} ms`
  let resultAt: number | null = null
  let duringStarted: Promise<void> | null = null
  let duringStartedAt: number | null = null
  let releasePrompt: () => void = () => {}
  const gate = new Promise<void>((r) => (releasePrompt = r))
  const prompt = (async function* () {
    await gate
    yield {
      type: 'user' as const,
      message: { role: 'user' as const, content: duringTurn ? 'Run `sleep 30` with the Bash tool, then reply with the single word OK.' : 'Reply with the single word OK.' },
      parent_tool_use_id: null
    }
    await new Promise(() => {}) // keep the input open: when it ends, the process shuts down and the calls after the result are refused
  })()
  const options: Options = {
    cwd,
    model,
    pathToClaudeCodeExecutable: bin,
    env: buildSessionEnv({ base: process.env, configDir }),
    settingSources: [],
    mcpServers: MCP,
    permissionMode: 'default',
    maxTurns: 3,
    canUseTool: async (name, input) => {
      const cmd = typeof input['command'] === 'string' ? input['command'] : ''
      if (name === 'Bash' && cmd.startsWith('sleep ')) return { behavior: 'allow', updatedInput: input }
      console.log(`denied tool: ${name}`)
      return { behavior: 'deny', message: 'probe: only `sleep` is allowed' }
    }
  }
  const q = query({ prompt, options })
  const late = (what: string) => (l: { ms: number; outcome: string; error?: string }): void =>
    console.log(`${stamp()}  LATE ${what}: ${l.outcome} after ${l.ms} ms, ${resultAt === null ? 'BEFORE' : 'after'} the result${l.error ? ` error=${l.error}` : ''}`)

  /** Starts the during-turn calls once, 2 s after the assistant frame that holds the Bash `tool_use` (not from `canUseTool`, which may never run). */
  function startDuringTurn(): void {
    if (duringStarted) return
    duringStarted = new Promise<void>((done) => setTimeout(() => void probeDuringTurn().finally(done), 2_000))
  }
  async function probeDuringTurn(): Promise<void> {
    duringStartedAt = Date.now() - t0
    console.log(`${stamp()}  --- during the turn (the Bash sleep runs)`)
    const ctx = await timed(summary(q), 6_000, late('getContextUsage'))
    console.log(`${stamp()}  getContextUsage(summary): ${ctx.outcome} in ${ctx.ms} ms${ctx.error ? ` error=${ctx.error}` : ''}`)
    describeContext('P-1 during the turn', ctx.value, work)
    const st = await timed(() => q.mcpServerStatus(), 6_000, late('mcpServerStatus'))
    console.log(`${stamp()}  mcpServerStatus: ${st.outcome} in ${st.ms} ms${st.error ? ` error=${st.error}` : ''}`)
    const rc = await timed(() => q.reconnectMcpServer('probe-mcp'), 6_000, late('reconnectMcpServer'))
    console.log(`${stamp()}  reconnectMcpServer(probe-mcp): ${rc.outcome} in ${rc.ms} ms${rc.error ? ` error=${rc.error}` : ''}`)
    const id = tasks[tasks.length - 1] ?? 'no-such-task'
    console.log(`${stamp()}  stopTask target: ${tasks.length ? `task ${id} seen in a task_started frame` : 'no task_started frame was seen; using an unknown id'}`)
    const stop = await timed(() => q.stopTask(id), 6_000, late('stopTask'))
    console.log(`${stamp()}  stopTask: ${stop.outcome} in ${stop.ms} ms${stop.error ? ` error=${stop.error}` : ''}`)
  }

  await q.initializationResult()
  const before = await timed(summary(q), 30_000)
  console.log(`${stamp()}  getContextUsage(summary) after init, before the first turn: ${before.outcome} in ${before.ms} ms${before.error ? ` error=${before.error}` : ''}`)
  describeContext('P-1 before the first turn (logged in)', before.value, work)
  releasePrompt()

  let ctxMidTurn = false
  let resultError: boolean | null = null
  // Not `for await ... break`: leaving that loop calls `return()` on the iterator, which closes the query ("Query closed before
  // response received" on every later call). The probe needs the query open after the result.
  const frames = (q as AsyncIterable<SDKMessage>)[Symbol.asyncIterator]()
  for (let next = await frames.next(); !next.done; next = await frames.next()) {
    const m = next.value
    if (m.type === 'system' && 'task_id' in m && m.subtype === 'task_started') tasks.push(m.task_id)
    if (m.type === 'system' && m.subtype === 'task_notification') console.log(`${stamp()}  task_notification status=${m.status}`)
    if (duringTurn && m.type === 'assistant' && Array.isArray(m.message.content) && m.message.content.some((b) => b.type === 'tool_use' && b.name === 'Bash')) startDuringTurn()
    if (m.type === 'assistant' && !duringTurn && !ctxMidTurn) {
      ctxMidTurn = true
      const mid = await timed(summary(q), 15_000)
      console.log(`${stamp()}  getContextUsage(summary) while the turn runs (first assistant frame): ${mid.outcome} in ${mid.ms} ms${mid.error ? ` error=${mid.error}` : ''}`)
      describeContext('P-1 during the turn', mid.value, work)
    }
    if (m.type === 'result') {
      resultAt = Date.now() - t0
      resultError = m.is_error
      console.log(`${stamp()}  result subtype=${m.subtype} is_error=${String(m.is_error)}${m.is_error && 'result' in m && typeof m.result === 'string' ? ` text=${JSON.stringify(m.result.slice(0, 120))}` : ''}`)
      break
    }
  }
  if (duringStarted) await duringStarted // the during-turn calls may settle after the result; let them print
  const after = await timed(summary(q), 30_000)
  console.log(`${stamp()}  getContextUsage(summary) after the turn: ${after.outcome} in ${after.ms} ms${after.error ? ` error=${after.error}` : ''}`)
  const f = describeContext('P-1 after the turn', after.value, work)
  const afterStatus = await timed(() => q.mcpServerStatus(), 15_000)
  console.log(`${stamp()}  mcpServerStatus after the turn: ${afterStatus.outcome} in ${afterStatus.ms} ms${afterStatus.error ? ` error=${afterStatus.error}` : ''}`)
  // Lifecycle: leaving the frame iterator with `return()` (what `for await ... break` does) closes the query.
  await frames.return?.()
  const closed = await timed(() => q.mcpServerStatus(), 15_000)
  console.log(`${stamp()}  after frames.return() (what a \`for await\` + \`break\` calls): mcpServerStatus ${closed.outcome}${closed.error ? ` error=${closed.error}` : ''}`)
  q.close()
  check('the turn ended without error (logged in; a result with is_error is a failed probe)', resultError === false, `is_error=${String(resultError)}`)
  check('getContextUsage(summary) answers after the turn', after.outcome === 'answered', after.error ?? '')
  check('categories have ids and tokens after the turn', f.count > 0 && f.categoriesWithId === f.count && f.categoriesWithTokens > 0, `${f.categoriesWithId}/${f.count} ids, ${f.categoriesWithTokens} with tokens`, false)
  if (duringTurn) {
    // The section must have STARTED while the turn was still running (before the result), or it measured an idle session.
    const ranDuring = duringStartedAt !== null && resultAt !== null && duringStartedAt < resultAt
    check('the during-turn section started before the result (the Bash sleep was still running)', ranDuring, duringStartedAt === null ? 'no assistant frame with a Bash tool_use arrived: nothing about P-2 was measured' : `section started at ${duringStartedAt} ms, result at ${String(resultAt)} ms`)
  }
}

void (live ? liveMode() : fixtureMode()).then(
  () => process.exit(exitCode()),
  (e: unknown) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  }
)

/**
 * Slice 42a fixture probe (decisions 268-290): what the SDK and the bundled CLI do for the slash command menu. Probes A-F of the
 * spec's "Verified against the code" table. No login, no network and no model call is possible: the fixture account is empty, and a
 * STUB `security` is first on PATH (`probe-panel-common.ts`, decision 114), so the real keychain is never called.
 *
 * It refuses to run unless HOME and CLAUDE_CONFIG_DIR are set ON THE COMMAND to `<scratch>/home` and `<scratch>/account`, and the
 * scratch folder is strictly inside the temp dir and overlaps none of ~/.claude, ~/.claunes, ~/.clauth (`checkFixtureRoot`):
 *
 *   node_modules/.bin/rolldown scripts/probe-slash-commands.ts --platform node --format esm \
 *     --external @anthropic-ai/claude-agent-sdk --file out/probe/slash-commands.mjs
 *   S=$(mktemp -d /tmp/claunes-slash-probe.XXXXXX)      # must be empty (or made by a probe): the probe wipes and rebuilds it
 *   HOME="$S/home" CLAUDE_CONFIG_DIR="$S/account" node out/probe/slash-commands.mjs "$S"    # from the repo root
 *
 * Probes: A the list on a bare process (timing, rows, hidden built-ins, nothing written); B local commands answer with a `<synthetic>`
 * assistant message and `/clear` moves to a new session id; C a slow MCP server (3 s initialize) adds its prompt after it connects;
 * D commands that do nothing in the Agent SDK; E `commands_changed` and `mcpServerStatus` pending to connected; F MCP prompt dispatch
 * by name. Prints one line per observation and PASS/FAIL per check; exits 1 when a check fails.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { userInfo } from 'node:os'
import { join } from 'node:path'
import { query, type Options, type SDKMessage, type SlashCommand } from '@anthropic-ai/claude-agent-sdk'
import { userMessage } from '../src/main/sessions/input'
import { HIDDEN_BUILTINS, toCommandRows } from '../src/shared/slashCommands'
import { check, checkFixtureRoot, defaultWhere, exitCode, isObject, makeFixture, neverPrompt, printStub, realResolve, scrub, type Fixture, type Where } from './probe-panel-common'

const rootArg = process.argv[2]
if (!rootArg) throw new Error('usage: HOME=<scratch>/home CLAUDE_CONFIG_DIR=<scratch>/account node probe.mjs <scratch>')
// HOME is the scratch folder on purpose, so `homedir()` (which follows HOME) cannot name the real home: ask the user database.
const realHome = userInfo().homedir
const realPaths = ['.claude', '.claunes', '.clauth', '.claude.json'].map((n) => join(realHome, n))
const where: Where = { scratchRoots: defaultWhere().scratchRoots, real: [...new Set([...realPaths, ...realPaths.map(realResolve)])] }
const root = checkFixtureRoot(rootArg, where) // read-only: refuses anything but an empty or probe-made folder strictly inside the temp dir, or one that overlaps a real location
for (const [name, expected] of [['HOME', join(root, 'home')], ['CLAUDE_CONFIG_DIR', join(root, 'account')]] as const) {
  const actual = process.env[name]
  if (!actual || realResolve(actual) !== realResolve(expected)) throw new Error(`refusing: ${name} must be set on the command to ${expected} (it is ${actual ? 'something else' : 'not set'})`)
}
const fx: Fixture = makeFixture(rootArg, where) // wipes the (empty) folder and builds the fixture; the CLI gets its own env, never this process's

const say = (text: string): void => console.log(scrub(text, fx.root))
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

// ---- fixture MCP server: stdio, newline-delimited JSON-RPC, a configurable delay before it answers `initialize`, one prompt `hello` ----
const server = join(fx.root, 'fx-mcp.mjs')
writeFileSync(
  server,
  `
const delay = Number(process.argv[2] || 0)
let buffer = ''
const send = (m) => process.stdout.write(JSON.stringify(m) + '\\n')
process.stdin.on('data', (chunk) => {
  buffer += chunk
  let i
  while ((i = buffer.indexOf('\\n')) >= 0) {
    const line = buffer.slice(0, i)
    buffer = buffer.slice(i + 1)
    if (!line.trim()) continue
    const m = JSON.parse(line)
    if (m.method === 'initialize') setTimeout(() => send({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: m.params.protocolVersion, capabilities: { prompts: {} }, serverInfo: { name: 'fx', version: '1.0.0' } } }), delay)
    else if (m.method === 'prompts/list') send({ jsonrpc: '2.0', id: m.id, result: { prompts: [{ name: 'hello', description: 'A fake prompt', arguments: [{ name: 'who', required: false }] }] } })
    else if (m.method === 'prompts/get') send({ jsonrpc: '2.0', id: m.id, result: { messages: [{ role: 'user', content: { type: 'text', text: 'FX-PROMPT-MARKER hello to ' + ((m.params.arguments || {}).who || 'nobody') } }] } })
    else if (m.id !== undefined && m.method) send({ jsonrpc: '2.0', id: m.id, result: {} })
  }
})
`
)
const fxServer = (delayMs: number): Options['mcpServers'] => ({ fx: { type: 'stdio', command: process.execPath, args: [server, String(delayMs)] } })

const names = (list: readonly SlashCommand[]): string[] => list.map((c) => c.name)

interface Harness {
  q: ReturnType<typeof query>
  frames: SDKMessage[]
  push(text: string): void
  close(): void
}
/** A process whose prompt yields only what `push` gives it; `frames` collects every message. */
function open(extra: Partial<Options> = {}): Harness {
  const queue: ReturnType<typeof userMessage>[] = []
  const waiting: Array<(r: IteratorResult<ReturnType<typeof userMessage>>) => void> = []
  let closed = false
  const prompt: AsyncIterable<ReturnType<typeof userMessage>> = {
    [Symbol.asyncIterator]: () => ({
      next: () => {
        const next = queue.shift()
        if (next) return Promise.resolve({ value: next, done: false as const })
        if (closed) return Promise.resolve({ value: undefined, done: true as const })
        return new Promise((resolve) => waiting.push(resolve))
      }
    })
  }
  const q = query({ prompt, options: { ...fx.options, ...extra } })
  const frames: SDKMessage[] = []
  void (async () => {
    try {
      for await (const m of q) frames.push(m)
    } catch {
      // closed
    }
  })()
  return {
    q,
    frames,
    push: (text) => {
      const m = userMessage('00000000-0000-4000-8000-000000000042', text)
      const w = waiting.shift()
      if (w) w({ value: m, done: false })
      else queue.push(m)
    },
    close: () => {
      closed = true
      for (const w of waiting.splice(0)) w({ value: undefined, done: true })
      q.close()
    }
  }
}

/** Waits until a `result` frame appears after `from`, at most `limitMs`. */
async function turn(h: Harness, from: number, limitMs = 20_000): Promise<SDKMessage[]> {
  const until = Date.now() + limitMs
  while (Date.now() < until) {
    const slice = h.frames.slice(from)
    if (slice.some((m) => m.type === 'result')) return slice
    await sleep(100)
  }
  return h.frames.slice(from)
}
const sum = (m: SDKMessage): string => {
  const x = m as unknown as Record<string, unknown>
  const body = isObject(x['message']) ? (x['message'] as Record<string, unknown>) : undefined
  return [m.type, x['subtype'], x['is_error'] === true ? 'error' : '', body && typeof body['model'] === 'string' ? `model=${body['model']}` : ''].filter(Boolean).join('/')
}
const transcripts = (): string[] => {
  const out: string[] = []
  const walk = (dir: string): void => {
    if (!existsSync(dir)) return
    for (const name of readdirSync(dir)) {
      const p = join(dir, name)
      if (statSync(p).isDirectory()) walk(p)
      else if (name.endsWith('.jsonl')) out.push(p)
    }
  }
  walk(join(fx.account, 'projects'))
  return out
}

// ---- A: the list on a bare process ----
say('--- A: supportedCommands() on a process whose prompt never yields')
{
  const q = query({ prompt: neverPrompt(), options: fx.options })
  try {
    const t0 = Date.now()
    const list = await q.supportedCommands()
    const ms = Date.now() - t0
    const builtin = list.filter((c) => c.builtin === true)
    const rows = toCommandRows(list)
    say(`A1 answered in ${ms} ms with ${list.length} rows (${builtin.length} builtin); after toCommandRows ${rows.length}`)
    say(`A2 internals present as builtin: ${names(builtin).filter((n) => n.startsWith('__') || n === 'workflow-launch-exec').join(', ') || '(none)'}`)
    say(`A3 hide-list names present as builtin: ${names(builtin).filter((n) => HIDDEN_BUILTINS.has(n)).join(', ')}`)
    say(`A4 duplicate names: ${names(list).filter((n, i, all) => all.indexOf(n) !== i).join(', ') || '(none)'}`)
    check('A: answers without a login in under 5 s', ms < 5000, `${ms} ms`)
    check('A: the hide list takes the internals and the hidden built-ins out', rows.every((r) => !(r.builtin && (HIDDEN_BUILTINS.has(r.name) || r.name.startsWith('__')))))
    check('A: no transcript was written', transcripts().length === 0)
  } finally {
    q.close()
  }
}

// ---- B and D: local commands, then /clear ----
say('--- B/D: local commands answer with a <synthetic> assistant message; /clear')
{
  const h = open()
  try {
    await h.q.initializationResult().catch(() => undefined)
    const locals = ['context', 'usage', 'compact', 'model', 'rename', 'color', 'config', 'mcp', 'agents', 'effort', 'fast', 'output-style', 'autocompact', 'recap', 'goal', 'focus', 'reload-skills', 'help']
    let synthetic = 0
    for (const name of locals) {
      const from = h.frames.length
      h.push(`/${name}`)
      const got = await turn(h, from, 15_000)
      const asst = got.filter((m) => m.type === 'assistant')
      const isSynthetic = asst.length > 0 && asst.every((m) => (m as unknown as { message?: { model?: string } }).message?.model === '<synthetic>')
      if (isSynthetic) synthetic++
      say(`B/D /${name}: ${got.map(sum).join(' > ') || '(nothing within 15 s)'}`)
    }
    say(`B: ${synthetic} of ${locals.length} local commands answered with a <synthetic> assistant message`)
    check('B: most local commands answer with a <synthetic> assistant message', synthetic >= locals.length - 6, `${synthetic}/${locals.length}`)

    const idsBefore = new Set(h.frames.filter((m) => m.type === 'system' && (m as unknown as { subtype?: string }).subtype === 'init').map((m) => (m as unknown as { session_id: string }).session_id))
    const from = h.frames.length
    h.push('/clear')
    const got = await turn(h, from, 15_000)
    say(`B /clear: ${got.map(sum).join(' > ')}`)
    const idsAfter = new Set(got.filter((m) => m.type === 'system' && (m as unknown as { subtype?: string }).subtype === 'init').map((m) => (m as unknown as { session_id: string }).session_id))
    const reset = got.some((m) => JSON.stringify(m).includes('conversation_reset'))
    check('B: /clear reports a conversation_reset', reset)
    check('B: /clear opens a new system/init under a different session id', [...idsAfter].some((id) => !idsBefore.has(id)), `before ${idsBefore.size}, after ${idsAfter.size}`)
  } finally {
    h.close()
  }
}

// ---- C and E: a slow MCP server, MCP prompts arrive after it connects, commands_changed ----
say('--- C/E: MCP server with a 3 s initialize')
{
  const h = open({ mcpServers: fxServer(3000) })
  try {
    const t0 = Date.now()
    const first = await h.q.supportedCommands()
    say(`C1 first read after ${Date.now() - t0} ms: ${first.length} rows, MCP prompt present: ${names(first).some((n) => n.startsWith('fx:'))}`)
    let pending = 0
    let connectedAt: number | null = null
    while (Date.now() - t0 < 20_000) {
      const status = await h.q.mcpServerStatus()
      const fxStatus = status.find((s) => s.name === 'fx')?.status
      if (fxStatus === 'pending') pending++
      if (fxStatus === 'connected') {
        connectedAt = Date.now() - t0
        break
      }
      await sleep(250)
    }
    const second = await h.q.supportedCommands()
    const mcpRow = second.find((c) => c.name.startsWith('fx:'))
    say(`C2 server left pending after ${connectedAt} ms (${pending} polls pending); second read ${second.length} rows; MCP prompt row: ${mcpRow ? JSON.stringify(mcpRow.name) : '(none)'}`)
    const pushed = h.frames.filter((m) => m.type === 'system' && (m as unknown as { subtype?: string }).subtype === 'commands_changed')
    say(`E1 commands_changed frames: ${pushed.length}${pushed[0] ? `, first with ${(pushed[0] as unknown as { commands: unknown[] }).commands.length} commands` : ''}`)
    say(`E2 system/init frames without a prompt: ${h.frames.filter((m) => m.type === 'system' && (m as unknown as { subtype?: string }).subtype === 'init').length}`)
    check('C: the MCP prompt is not in the first read and is in the second', !names(first).some((n) => n.startsWith('fx:')) && mcpRow !== undefined)
    check('C: the MCP prompt row name has a space, "fx:hello (MCP)"', mcpRow?.name === 'fx:hello (MCP)', mcpRow?.name ?? 'none')
    check('E: mcpServerStatus reported pending before connected', pending > 0 && connectedAt !== null)
  } finally {
    h.close()
  }
}

// ---- F: how an MCP prompt is dispatched by name ----
say('--- F: MCP prompt dispatch by name (fast server)')
{
  const h = open({ mcpServers: fxServer(0) })
  try {
    for (let i = 0; i < 40; i++) {
      const status = await h.q.mcpServerStatus()
      if (status.find((s) => s.name === 'fx')?.status === 'connected') break
      await sleep(250)
    }
    const typed = ['/fx:hello (MCP) world', '/mcp__fx__hello world', '/fx:hello world']
    for (const text of typed) {
      const from = h.frames.length
      h.push(text)
      const got = await turn(h, from, 20_000)
      say(`F ${JSON.stringify(text)}: ${got.map(sum).join(' > ')}`)
    }
    await sleep(500)
    // What the CLI stored for the three messages: the user lines of the transcripts, as text.
    const users: string[] = []
    for (const path of transcripts()) {
      for (const raw of readFileSync(path, 'utf8').split('\n')) {
        if (!raw.includes('"type":"user"')) continue
        const o = JSON.parse(raw) as { message?: { content?: unknown } }
        const c = o.message?.content
        users.push(typeof c === 'string' ? c : Array.isArray(c) ? c.map((b) => (isObject(b) && typeof b['text'] === 'string' ? b['text'] : '')).join('') : '')
      }
    }
    const dispatched = users.filter((u) => u.includes('<command-name>/mcp__fx__hello</command-name>')).length
    const marker = users.filter((u) => u.includes('FX-PROMPT-MARKER hello to world')).length
    const mcpLeads = users.filter((u) => u.includes('<command-name>/mcp__fx__hello</command-name>') && u.startsWith('<command-message>')).length
    const plain = users.filter((u) => u === '/fx:hello world').length
    say(`F stored user lines: ${dispatched} stored as <command-name>/mcp__fx__hello</command-name> (the full-name and the mcp__ spelling alike), ${marker} with the server's prompt text, ${plain} as the plain text "/fx:hello world"; ${mcpLeads} of the tag lines start with <command-message>, not <command-name>`)
    check('F: "/fx:hello (MCP) world" and "/mcp__fx__hello world" both dispatch to the server', dispatched === 2 && marker === 2, `${dispatched} dispatched, ${marker} with the prompt text`)
    check('F: "/fx:hello world" is plain text for the model, not a dispatch', plain === 1)
  } finally {
    h.close()
  }
}

printStub(fx, 'all probes')
process.exit(exitCode())

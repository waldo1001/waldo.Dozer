/**
 * Slice 62a fixture probe (decisions 581-604, step 1 of the spec): what the SDK and the bundled CLI do with the third tool of the link server
 * (`start_session`, `linkServer(service, reader, { nest })`, the real one with a fake service). Same form as `probe-session-links.ts`: no login,
 * no network, no model call (the fixture account is empty) and a STUB `security` first on PATH (`probe-panel-common.ts`, decision 114).
 *
 * It refuses to run unless HOME and CLAUDE_CONFIG_DIR are set ON THE COMMAND to `<scratch>/home` and `<scratch>/account`, and the scratch folder is
 * strictly inside the temp dir and overlaps none of ~/.claude, ~/.claunes, ~/.clauth (`checkFixtureRoot`):
 *
 *   node_modules/.bin/rolldown scripts/probe-nested-sessions.ts --platform node --format esm \
 *     --external @anthropic-ai/claude-agent-sdk --external zod --file out/probe/nested-sessions.mjs
 *   S=$(mktemp -d /tmp/claunes-nested-probe.XXXXXX)      # must be empty (or made by a probe): the probe wipes and rebuilds it
 *   HOME="$S/home" CLAUDE_CONFIG_DIR="$S/account" node out/probe/nested-sessions.mjs "$S"    # from the repo root
 *
 * Checks: A `linkServer(service, 'r', { nest: true })`: after one prompt `system/init.tools` lists `mcp__claunes-links__start_session` beside the two
 * link tools, deferred as they are (`isLoaded: false`); B `{ nest: false }`: it is not listed; C the token count of the new server instruction
 * (`getContextUsage({ detail: 'summary' }).mcpInstructions`), recorded; D the command line of the probe's own child (`ps -ww -o args= -p <pid>`, only
 * searched, never printed) holds no `claunes-links` JSON (decision 80). Prints one line per observation and PASS/FAIL per check; exits 1 when A, B or D fails.
 */
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { userInfo } from 'node:os'
import { dirname, join } from 'node:path'
import { query, type Options, type SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { userMessage } from '../src/main/sessions/input'
import { readJsonFile, sessionSetupContent } from '../src/main/setups/options'
import { LINK_SERVER, LINK_TOOLS, NEST_TOOL, linkServer } from '../src/main/sessionLinks/server'
import type { LinkService } from '../src/main/sessionLinks/service'
import { check, checkFixtureRoot, defaultWhere, exitCode, makeFixture, printStub, realResolve, scrub, type Fixture, type Where } from './probe-panel-common'

const rootArg = process.argv[2]
if (!rootArg) throw new Error('usage: HOME=<scratch>/home CLAUDE_CONFIG_DIR=<scratch>/account node probe.mjs <scratch>')
// HOME is the scratch folder on purpose, so `homedir()` (which follows HOME) cannot name the real home: ask the user database.
const realHome = userInfo().homedir
const realPaths = ['.claude', '.claunes', '.clauth', '.claude.json'].map((n) => join(realHome, n))
const where: Where = { scratchRoots: defaultWhere().scratchRoots, real: [...new Set([...realPaths, ...realPaths.map(realResolve)])] }
const root = checkFixtureRoot(rootArg, where)
for (const [name, expected] of [['HOME', join(root, 'home')], ['CLAUDE_CONFIG_DIR', join(root, 'account')]] as const) {
  const actual = process.env[name]
  if (!actual || realResolve(actual) !== realResolve(expected)) throw new Error(`refusing: ${name} must be set on the command to ${expected} (it is ${actual ? 'something else' : 'not set'})`)
}
const fx: Fixture = makeFixture(rootArg, where)

const say = (text: string): void => console.log(scrub(text, fx.root))
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const write = (path: string, text: string): void => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}

// ---- fixture MCP server (stdio, newline-delimited JSON-RPC) with one tool ----
const server = join(fx.root, 'fx-mcp.mjs')
write(
  server,
  `
const tool = process.argv[2]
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
    if (m.method === 'initialize') send({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: tool, version: '1.0.0' } } })
    else if (m.method === 'tools/list') send({ jsonrpc: '2.0', id: m.id, result: { tools: [{ name: tool, description: 'Fixture tool', inputSchema: { type: 'object', properties: {} } }] } })
    else if (m.id !== undefined && m.method) send({ jsonrpc: '2.0', id: m.id, result: {} })
  }
})
`
)
// The profile's setup folder of a session: a local plugin, as `ensureSetupDir` makes it (decision 63), empty here.
const setupDir = join(fx.root, 'setup')
write(join(setupDir, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'shared', version: '1.0.0', description: 'Fixture setup plugin of probe-session-links' }))
const accountServers: Record<string, unknown> = { fx: { type: 'stdio', command: process.execPath, args: [server, 'ping'] } }

/** A service that is never called: the probe makes no model call, so no tool call comes. */
const unusedService = {} as LinkService

/** The options of a run, built by the app's own code (the setup content of a profile, or of a chat) plus the link server and its tool names. */
function linkOptions(id: string, nest: boolean, extra: Partial<Options> = {}): { options: Options; pid: () => number | undefined } {
  const content = sessionSetupContent({
    profile: { id: 'probe-profile', sharedItems: [], telemetryEnabled: false, mcpServerNames: [] },
    account: { id: 'probe-account', configDir: fx.account },
    sourceDir: join(fx.home, 'no-source'),
    setupDir,
    readJson: readJsonFile,
    mcpConfigs: () => ({}),
    accountMcpConfigs: () => accountServers,
    base: { HOME: fx.home, PATH: fx.options.env?.['PATH'], TMPDIR: join(fx.root, 'tmp') },
    warn: (m) => say(`warn: ${m}`)
  })
  const settingsFile = join(fx.root, `settings-${id}.json`)
  write(settingsFile, JSON.stringify(content.settings ?? {}))
  const mcpFile = join(fx.root, `mcp-${id}.json`)
  write(mcpFile, JSON.stringify({ mcpServers: content.mcpServers ?? {} }))
  let pid: number | undefined
  const spawnClaudeCodeProcess: NonNullable<Options['spawnClaudeCodeProcess']> = ({ command, args, cwd, env, signal }) => {
    const child = spawn(command, args, { cwd, env: env as NodeJS.ProcessEnv, signal, stdio: ['pipe', 'pipe', 'pipe'] })
    pid = child.pid
    return child
  }
  return {
    pid: () => pid,
    options: {
      cwd: fx.cwd,
      pathToClaudeCodeExecutable: fx.options.pathToClaudeCodeExecutable,
      env: content.env,
      settingSources: content.settingSources,
      settings: settingsFile,
      extraArgs: { 'mcp-config': mcpFile },
      plugins: content.plugins,
      pluginDelivery: 'initialize',
      mcpServers: { [LINK_SERVER]: linkServer(unusedService, 'probe-reader', { nest }) },
      allowedTools: [...LINK_TOOLS, ...(nest ? [NEST_TOOL] : [])],
      permissionMode: 'default',
      spawnClaudeCodeProcess,
      ...extra
    }
  }
}

interface Harness {
  q: ReturnType<typeof query>
  frames: SDKMessage[]
  push(text: string): void
  close(): void
}
function open(options: Options): Harness {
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
  const q = query({ prompt, options })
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
      const m = userMessage('00000000-0000-4000-8000-000000000048', text)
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
async function turn(h: Harness, from: number, limitMs = 25_000): Promise<SDKMessage[]> {
  const until = Date.now() + limitMs
  while (Date.now() < until) {
    const slice = h.frames.slice(from)
    if (slice.some((m) => m.type === 'result')) return slice
    await sleep(100)
  }
  return h.frames.slice(from)
}
/** Waits until `mcpServerStatus()` lists the link server and the fixture server, all connected. */
async function connected(h: Harness, limitMs = 20_000): Promise<string[]> {
  const until = Date.now() + limitMs
  let last: string[] = []
  while (Date.now() < until) {
    const status = await h.q.mcpServerStatus()
    last = status.map((s) => `${s.name}=${s.status}`)
    if (status.some((s) => s.name === LINK_SERVER) && status.some((s) => s.name === 'fx') && status.every((s) => s.status === 'connected')) return last
    await sleep(250)
  }
  return last
}
const initOf = (frames: SDKMessage[]): (SDKMessage & { tools: string[]; session_id: string }) | undefined =>
  frames.find((m) => m.type === 'system' && (m as unknown as { subtype?: string }).subtype === 'init') as never

const holdsLinkTools = (tools: string[]): boolean => LINK_TOOLS.every((t) => tools.includes(t))

// ---- A, C, D: a run with the nesting tool ----
say('--- A/C/D: a session run with { nest: true }')
{
  const run = linkOptions('nest', true)
  const h = open(run.options)
  try {
    const status = await connected(h)
    say(`A1 mcpServerStatus: ${status.join(', ') || '(none)'}`)
    check('A: mcpServerStatus lists the link server and the fixture server, both connected', status.includes(`${LINK_SERVER}=connected`) && status.includes('fx=connected'), status.join(', '))

    // D: the command line of this probe's own child, searched and never printed.
    const pid = run.pid()
    if (pid === undefined) check('D: the probe knows the pid of its own child', false)
    else {
      const cmd = execFileSync('ps', ['-ww', '-o', 'args=', '-p', String(pid)], { encoding: 'utf8' })
      const quoted = cmd.includes(`"${LINK_SERVER}"`)
      const flagged = /--mcp-config[ =]\{[^ ]*claunes-links/.test(cmd)
      say(`D1 command line: ${cmd.length} characters; the nesting tool name in --allowedTools: ${cmd.includes(NEST_TOOL) ? 'yes' : 'no'}; "${LINK_SERVER}" as a JSON key: ${quoted ? 'yes' : 'no'}; inline --mcp-config JSON: ${/--mcp-config[ =]\{/.test(cmd) ? 'yes' : 'no'}`)
      check('D: the command line holds no claunes-links server inside any --mcp-config JSON', !quoted && !flagged)
    }

    const from = h.frames.length
    h.push('hello')
    const got = await turn(h, from)
    const init = initOf(got) ?? initOf(h.frames)
    const tools = init?.tools ?? []
    say(`A2 init.tools (${tools.length}): ${tools.join(', ')}`)
    const listed = holdsLinkTools(tools) && tools.includes(NEST_TOOL)
    check('A: init.tools lists start_session beside the two link tools', listed, tools.filter((t) => t.startsWith('mcp__')).join(', '))

    const usage = await h.q.getContextUsage({ detail: 'summary' })
    const loaded = usage.mcpTools.filter((t) => t.serverName === LINK_SERVER)
    say(`A3 mcpTools of the link server: ${loaded.map((t) => `${t.name} ${t.tokens} tokens, isLoaded ${String(t.isLoaded)}`).join('; ') || '(none; not reported)'}`)
    const start = loaded.find((t) => t.name.includes('start_session'))
    check('A: start_session is deferred as the two link tools are (isLoaded false)', start !== undefined && start.isLoaded === false, start ? `isLoaded ${String(start.isLoaded)}` : 'not reported')
    const row = usage.mcpInstructions?.find((r) => r.serverName === LINK_SERVER)
    const category = usage.categories.find((c) => c.id === 'mcp_instructions')
    say(`C1 mcpInstructions: ${JSON.stringify(usage.mcpInstructions ?? '(absent)')}; link server row: ${row ? `${row.tokens} tokens` : '(none)'}; category mcp_instructions: ${category ? `${category.tokens} tokens` : '(none)'}`)
  } finally {
    h.close()
  }
}

// ---- B: a run without the nesting tool ----
say('--- B: a session run with { nest: false } (a chat, or a nested session)')
{
  const run = linkOptions('plain', false)
  const h = open(run.options)
  try {
    const status = await connected(h)
    say(`B1 mcpServerStatus: ${status.join(', ') || '(none)'}`)
    const from = h.frames.length
    h.push('hello')
    const got = await turn(h, from)
    const init = initOf(got) ?? initOf(h.frames)
    const tools = init?.tools ?? []
    say(`B2 init.tools (${tools.length}): ${tools.join(', ')}`)
    check('B: init.tools holds the two link tools and not start_session', holdsLinkTools(tools) && !tools.includes(NEST_TOOL), tools.filter((t) => t.startsWith('mcp__')).join(', '))
    const usage = await h.q.getContextUsage({ detail: 'summary' })
    const row = usage.mcpInstructions?.find((r) => r.serverName === LINK_SERVER)
    say(`B3 mcpInstructions without the tool: ${row ? `${row.tokens} tokens` : '(none)'} (the instruction text is the same for every launch)`)
  } finally {
    h.close()
  }
}

printStub(fx, 'all probes')
process.exit(exitCode())

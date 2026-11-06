/**
 * Slice 45a fixture probe (decisions 317-344, step 1 of the spec): what the SDK and the bundled CLI do with the options of a plain
 * chat (B4, B5): `tools`, `allowedTools`, `systemPrompt`, `settingSources: []`, `settings.disableAllHooks`, the account's plugins and
 * MCP servers. No login, no network and no model call is possible: the fixture account is empty, and a STUB `security` is first on
 * PATH (`probe-panel-common.ts`, decision 114), so the real keychain is never called.
 *
 * It refuses to run unless HOME and CLAUDE_CONFIG_DIR are set ON THE COMMAND to `<scratch>/home` and `<scratch>/account`, and the
 * scratch folder is strictly inside the temp dir and overlaps none of ~/.claude, ~/.claunes, ~/.clauth (`checkFixtureRoot`):
 *
 *   node_modules/.bin/rolldown scripts/probe-chat-options.ts --platform node --format esm \
 *     --external @anthropic-ai/claude-agent-sdk --file out/probe/chat-options.mjs
 *   S=$(mktemp -d /tmp/claunes-chat-probe.XXXXXX)      # must be empty (or made by a probe): the probe wipes and rebuilds it
 *   HOME="$S/home" CLAUDE_CONFIG_DIR="$S/account" node out/probe/chat-options.mjs "$S"    # from the repo root
 *
 * The options come from the app's own code (`sessionSetupContent` with `purpose: 'chat'`, `CHAT_TOOLS`, `CHAT_SYSTEM_PROMPT`), written to
 * files the way `sessionSetupOptions` does (decision 80). The first run of this probe, before any code of the slice existed, used the same
 * options written out by hand from B4 and B5 and gave the same answers. Probes: A tools (init), B memory (three CLAUDE.md files), C hooks (a control run without
 * `disableAllHooks` must write the markers, the run with it must not), D plugin servers and no way to call the skill, E resume.
 * Prints one line per observation and PASS/FAIL per check; exits 1 when a check fails.
 */
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { userInfo } from 'node:os'
import { dirname, join } from 'node:path'
import { query, type Options, type SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { userMessage } from '../src/main/sessions/input'
import { CHAT_SYSTEM_PROMPT, CHAT_TOOLS } from '../src/main/sessions/chat'
import { readJsonFile, sessionSetupContent } from '../src/main/setups/options'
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

// ---- fixture MCP server (stdio, newline-delimited JSON-RPC) with one tool `<tool>` ----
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

// ---- fixture plugin: a skill, an agent, a stdio MCP server and hooks for SessionStart and UserPromptSubmit that touch a marker ----
const markers = { sessionStart: join(fx.root, 'marker-session-start'), prompt: join(fx.root, 'marker-user-prompt') }
const plugin = join(fx.account, 'plugins', 'cache', 'fx-market', 'chat-plugin', '1.0.0')
write(join(plugin, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'chat-plugin', version: '1.0.0', description: 'Fixture plugin of probe-chat-options' }))
write(join(plugin, 'skills/chat-skill/SKILL.md'), '---\nname: chat-skill\ndescription: Fixture skill of the chat probe\n---\nSay hello.\n')
write(join(plugin, 'agents/chat-agent.md'), '---\nname: chat-agent\ndescription: Fixture agent of the chat probe\n---\nYou are a fixture.\n')
write(join(plugin, '.mcp.json'), JSON.stringify({ mcpServers: { pfx: { command: process.execPath, args: [server, 'pping'] } } }))
write(
  join(plugin, 'hooks/hooks.json'),
  JSON.stringify({
    hooks: {
      SessionStart: [{ hooks: [{ type: 'command', command: `touch '${markers.sessionStart}'` }] }],
      UserPromptSubmit: [{ hooks: [{ type: 'command', command: `touch '${markers.prompt}'` }] }]
    }
  })
)
// The account's install table and enable flag, as `claude plugin install` writes them (slice 19c): the app finds the plugin from these two files.
write(join(fx.account, 'settings.json'), JSON.stringify({ enabledPlugins: { 'chat-plugin@fx-market': true } }))
write(join(fx.account, 'plugins/installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'chat-plugin@fx-market': [{ scope: 'user', installPath: plugin, version: '1.0.0' }] } }))
// The account's MCP server, in the form the app reads from its account servers.
const accountServers: Record<string, unknown> = { fx: { type: 'stdio', command: process.execPath, args: [server, 'ping'] } }

// ---- CLAUDE.md in the cwd, its parent and the account dir ----
const MEMORY = 'CHAT-PROBE-MEMORY-MARKER'
write(join(fx.cwd, 'CLAUDE.md'), `${MEMORY} cwd\n`)
write(join(fx.root, 'CLAUDE.md'), `${MEMORY} parent\n`)
write(join(fx.account, 'CLAUDE.md'), `${MEMORY} account\n`)

/** The options of a chat run, built by the app's own code (B4, B5): the setup content of `purpose: 'chat'` plus the chat keys. `hooksOff` false = the control run. */
function chatOptions(id: string, hooksOff: boolean, extra: Partial<Options> = {}): Options {
  const content = sessionSetupContent({
    purpose: 'chat',
    profile: { id: '', sharedItems: [], telemetryEnabled: false },
    account: { id: 'probe-account', configDir: fx.account },
    sourceDir: join(fx.home, 'no-source'),
    setupDir: '',
    readJson: readJsonFile,
    mcpConfigs: () => ({}),
    accountMcpConfigs: () => accountServers,
    base: { HOME: fx.home, PATH: fx.options.env?.['PATH'], TMPDIR: join(fx.root, 'tmp') },
    warn: (m) => say(`warn: ${m}`)
  })
  const settings = { ...(content.settings as Record<string, unknown>) }
  if (!hooksOff) delete settings['disableAllHooks'] // the control run
  const settingsFile = join(fx.root, `settings-${id}.json`)
  write(settingsFile, JSON.stringify(settings))
  const mcpFile = join(fx.root, `mcp-${id}.json`)
  write(mcpFile, JSON.stringify({ mcpServers: content.mcpServers ?? {} }))
  return {
    cwd: fx.cwd,
    pathToClaudeCodeExecutable: fx.options.pathToClaudeCodeExecutable,
    env: content.env,
    settingSources: content.settingSources,
    settings: settingsFile,
    extraArgs: { 'mcp-config': mcpFile },
    plugins: content.plugins,
    pluginDelivery: 'initialize',
    tools: [...CHAT_TOOLS],
    allowedTools: [...CHAT_TOOLS],
    systemPrompt: CHAT_SYSTEM_PROMPT,
    permissionMode: 'default',
    ...extra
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
      const m = userMessage('00000000-0000-4000-8000-000000000045', text)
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
async function connected(h: Harness, names: (s: string) => boolean[], limitMs = 20_000): Promise<string[]> {
  const until = Date.now() + limitMs
  let last: string[] = []
  while (Date.now() < until) {
    const status = await h.q.mcpServerStatus()
    last = status.map((s) => `${s.name}=${s.status}`)
    if (names(JSON.stringify(status)).every(Boolean) && status.length >= 2 && status.every((s) => s.status === 'connected')) return last
    await sleep(250)
  }
  return last
}
const initOf = (frames: SDKMessage[]): (SDKMessage & { tools: string[]; session_id: string }) | undefined =>
  frames.find((m) => m.type === 'system' && (m as unknown as { subtype?: string }).subtype === 'init') as never
const fired = (path: string): boolean => existsSync(path)
const unmark = (): void => {
  for (const m of Object.values(markers)) if (existsSync(m)) rmSync(m)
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

const FORBIDDEN = ['Bash', 'Read', 'Write', 'Edit', 'Glob', 'Grep', 'Agent', 'Skill', 'NotebookEdit']
const WANTED = ['WebSearch', 'WebFetch', 'ToolSearch']

let sessionId = ''
let firstTools: string[] = []

// ---- A, B, D, E part 1: one chat process with hooks off ----
say('--- A/B/D: a chat process (disableAllHooks: true)')
{
  unmark()
  const h = open(chatOptions('a', true))
  try {
    const status = await connected(h, (s) => [s.includes('"fx"'), s.includes('pfx')])
    say(`D1 mcpServerStatus: ${status.join(', ') || '(none)'}`)
    const from = h.frames.length
    h.push('hello')
    const got = await turn(h, from)
    const init = initOf(got) ?? initOf(h.frames)
    say(`A0 frames: ${got.map((m) => `${m.type}${(m as unknown as { subtype?: string }).subtype ? '/' + (m as unknown as { subtype?: string }).subtype : ''}`).join(' > ')}`)
    firstTools = init?.tools ?? []
    sessionId = init?.session_id ?? ''
    say(`A1 init.tools (${firstTools.length}): ${firstTools.join(', ')}`)
    check('A: init.tools holds WebSearch, WebFetch and ToolSearch', WANTED.every((t) => firstTools.includes(t)), WANTED.filter((t) => !firstTools.includes(t)).join(', '))
    check('A: init.tools holds the mcp__ tools of the account server and of the plugin server', firstTools.some((t) => t.startsWith('mcp__fx__')) && firstTools.some((t) => t.startsWith('mcp__') && t.includes('pfx')))
    check('A: init.tools holds none of Bash, Read, Write, Edit, Glob, Grep, Agent, Skill, NotebookEdit', FORBIDDEN.every((t) => !firstTools.includes(t)), FORBIDDEN.filter((t) => firstTools.includes(t)).join(', '))

    const usage = await h.q.getContextUsage({ detail: 'summary' })
    say(`B1 memoryFiles: ${JSON.stringify(usage.memoryFiles.map((f) => ({ type: f.type, tokens: f.tokens })))}`)
    check('B: getContextUsage reports no memory file from any of the three CLAUDE.md files', usage.memoryFiles.length === 0, `${usage.memoryFiles.length} file(s)`)

    const status2 = await h.q.mcpServerStatus()
    check('D: both servers (the account\'s and the plugin\'s) appear in mcpServerStatus', status2.some((s) => s.name === 'fx') && status2.some((s) => s.name.includes('pfx')), status2.map((s) => s.name).join(', '))
    const cmds = await h.q.supportedCommands()
    say(`D2 supportedCommands: ${cmds.map((c) => c.name).filter((n) => /chat-/.test(n)).join(', ') || '(no chat-* row)'}`)
    check('D: no Skill and no Agent tool in init.tools, so the model cannot call the plugin skill or agent', !firstTools.includes('Skill') && !firstTools.includes('Agent'))
    check('C: the run with disableAllHooks wrote no SessionStart marker', !fired(markers.sessionStart))
    check('C: the run with disableAllHooks wrote no UserPromptSubmit marker', !fired(markers.prompt))
    await sleep(1500)
    check('C: still no marker 1.5 s after the turn', !fired(markers.sessionStart) && !fired(markers.prompt))
  } finally {
    h.close()
  }
}

// ---- C control: the same options without disableAllHooks must fire the markers, else the check cannot conclude ----
say('--- C control: the same options without disableAllHooks')
{
  unmark()
  const h = open(chatOptions('control', false))
  try {
    await connected(h, () => [true])
    const from = h.frames.length
    h.push('hello')
    await turn(h, from)
    await sleep(1500)
    say(`C0 control markers: SessionStart ${fired(markers.sessionStart)}, UserPromptSubmit ${fired(markers.prompt)}`)
    check('C: the control run (hooks on) wrote the SessionStart marker, so the probe can conclude', fired(markers.sessionStart))
    check('C: the control run (hooks on) wrote the UserPromptSubmit marker', fired(markers.prompt))
  } finally {
    h.close()
  }
}

// ---- E: transcript path and resume ----
say('--- E: transcript and resume')
{
  const files = transcripts()
  say(`E1 transcripts: ${files.map((f) => f.replace(fx.account, '<account>')).join(', ') || '(none)'}`)
  const mine = files.filter((f) => f.endsWith(`${sessionId}.jsonl`))
  const slug = mine[0] ? mine[0].split('/projects/')[1]?.split('/')[0] : undefined
  say(`E2 slug of the cwd: ${slug ?? '(none)'}; the cwd is ${fx.cwd.replace(fx.root, '<scratch>')}`)
  check('E: a transcript exists at <account>/projects/<slug of cwd>/<id>.jsonl', mine.length === 1 && slug !== undefined && slug.length > 0, `${mine.length} file(s)`)
  unmark()
  const h = open(chatOptions('resume', true, { resume: sessionId }))
  try {
    await connected(h, () => [true])
    const from = h.frames.length
    h.push('and again')
    const got = await turn(h, from)
    const init = initOf(got) ?? initOf(h.frames)
    const tools = init?.tools ?? []
    say(`E3 resumed init.session_id ${init?.session_id === sessionId ? 'is the same id' : 'differs: ' + init?.session_id}; tools (${tools.length})`)
    check('E: a second process with resume: <id> and the same options reports the same tool list', tools.length > 0 && [...tools].sort().join(',') === [...firstTools].sort().join(','))
    check('E: the resumed process kept the id', init?.session_id === sessionId)
    check('E: the resumed process with hooks off wrote no marker', !fired(markers.sessionStart) && !fired(markers.prompt))
  } finally {
    h.close()
  }
}

printStub(fx, 'all probes')
process.exit(exitCode())

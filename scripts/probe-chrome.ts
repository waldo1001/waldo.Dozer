/**
 * Slice 63a probe (docs/slices/63-claude-in-chrome.md, step 1; decisions 606-615): does `--chrome` give a session the Claude in Chrome
 * tools through the SDK, and what do the bridge and the pairing do? Two modes.
 *
 * Build first (from the repo root; the bundle goes to `out/`, which is gitignored, so the external SDK import resolves):
 *
 *   node_modules/.bin/rolldown scripts/probe-chrome.ts --platform node --format esm \
 *     --external @anthropic-ai/claude-agent-sdk --file out/probe/chrome.mjs
 *
 * FIXTURE MODE (no login, no network, no model call; safe in a session). Scratch HOME and CLAUDE_CONFIG_DIR, a STUB `security` first on
 * PATH (`probe-panel-common.ts`, decision 114), refused unless both are set ON THE COMMAND to `<scratch>/home` and `<scratch>/account`:
 *
 *   S=$(mktemp -d /tmp/claunes-chrome-probe.XXXXXX)      # must be empty (or made by a probe): the probe wipes and rebuilds it
 *   HOME="$S/home" CLAUDE_CONFIG_DIR="$S/account" node out/probe/chrome.mjs --fixture "$S"    # from the repo root
 *
 * Two runs of `query()` with `extraArgs: { 'mcp-config': <file> }`, the second with `chrome: null` too. Expected, as recorded in
 * docs/SDK-FACTS.md: `chrome tools: none` for both (the scope gate needs a claude.ai login), and no manifest or wrapper written.
 * Exits 1 when the fixture disagrees with SDK-FACTS.
 *
 * LIVE MODE (MANUAL, WALDO ONLY, from a normal Terminal window, Chrome open with the Claude extension signed in to the account of
 * `--config-dir`; it costs two or three tiny turns on `haiku`):
 *
 *   node out/probe/chrome.mjs [--live] --config-dir <account dir> [--second-config-dir <another account dir>] [--model haiku]
 *
 * It REFUSES to start when `CLAUNES_AGENTS_SESSION=1` or `CLAUDECODE` is set. Both dirs must exist and must not be, or lie inside,
 * `~/.claude`, `~/.clauth` or `~/.claude.json` (an account dir of the real `~/.claunes/accounts/<id>/claude` is what this mode is for).
 * It runs with the real HOME, PATH and `security` (the login lives there) and prints structure only (counts, names, statuses, error
 * text cut to 200 characters and redacted): never a token, an email, a tab title or a URL. This run DOES rewrite the global native
 * messaging manifest (SDK-FACTS, "Each start rewrites the native host"); the probe prints the manifest `path` before and after.
 *
 *   P-A  `init.mcp_servers` holds `claude-in-chrome` (status at init) and `init.tools` holds `mcp__claude-in-chrome__*`; after the first
 *        `result`, the `mcpServerStatus()` status of `claude-in-chrome`.
 *   P-B  The prompt asks for `mcp__claude-in-chrome__tabs_context_mcp` once: the tool result must come back without an error. Chrome's
 *        native host is whatever binary the manifest names (print the CLI versions: bundled and `~/.local/bin/claude`).
 *   P-C  After the run: the `exec` line of `<config dir>/chrome/chrome-native-host` and the `path` of every global manifest, read only.
 *   P-D  `canUseTool` is called for the tool of P-B (its name is logged). With `--second-config-dir` (an account the extension is NOT
 *        signed in to) the same run shows the pairing refusal in the status or in the tool result.
 *
 * Exit 0 when P-A and P-B pass (and P-D's `canUseTool` was reached), 1 otherwise; P-A failing means 63a stops (the slice is BLOCKED).
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { dirname, join, sep } from 'node:path'
import { query, type Options, type SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { buildSessionEnv } from '../src/main/profiles/env'
import { userMessage } from '../src/main/sessions/input'
import { bin, check, checkFixtureRoot, defaultWhere, exitCode, makeFixture, printStub, realResolve, refuseInSession, scrub, type Fixture, type Where } from './probe-panel-common'

const SERVER = 'claude-in-chrome'
const TOOL = 'mcp__claude-in-chrome__tabs_context_mcp'
const PROMPT = `Call ${TOOL} once and reply with the number of tabs.`
const MANIFEST = 'com.anthropic.claude_code_browser_extension.json'
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** Error text for the log: redacted, one line, cut to 200 characters. */
function safe(text: unknown): string {
  const raw = typeof text === 'string' ? text : (JSON.stringify(text) ?? '')
  const redacted = raw
    .replace(/sk-ant-[\w-]+/g, '<redacted>')
    .replace(/[A-Za-z0-9+/_=-]{40,}/g, '<redacted>')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '<email>')
    .replace(/https?:\/\/\S+/g, '<url>')
    .replace(/\s+/g, ' ')
  return redacted.length > 200 ? `${redacted.slice(0, 200)}...` : redacted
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
      const m = userMessage('00000000-0000-4000-8000-000000000063', text)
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
async function untilResult(h: Harness, limitMs: number): Promise<SDKMessage[]> {
  const until = Date.now() + limitMs
  while (Date.now() < until) {
    if (h.frames.some((m) => m.type === 'result')) return h.frames
    await sleep(100)
  }
  return h.frames
}

interface Init {
  tools: string[]
  mcp_servers: Array<{ name: string; status: string }>
  claude_code_version?: string
}
const initOf = (frames: SDKMessage[]): Init | undefined => frames.find((m) => m.type === 'system' && (m as unknown as { subtype?: string }).subtype === 'init') as unknown as Init | undefined
const chromeTools = (tools: string[]): string[] => tools.filter((t) => t.startsWith('mcp__claude-in-chrome__'))
const describeTools = (tools: string[]): string => {
  const found = chromeTools(tools)
  return found.length === 0 ? 'none' : `${found.length} (${found.join(', ')})`
}

const args = process.argv.slice(2)
const mode = args[0]
const flag = (name: string): string | undefined => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Fixture mode
// ---------------------------------------------------------------------------------------------------------------------------------
async function fixtureMode(rootArg: string): Promise<number> {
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

  const mcpFile = join(fx.root, 'mcp.json')
  mkdirSync(dirname(mcpFile), { recursive: true })
  writeFileSync(mcpFile, JSON.stringify({ mcpServers: {} }))

  const run = async (label: string, withChrome: boolean): Promise<string> => {
    const options: Options = { ...fx.options, extraArgs: withChrome ? { 'mcp-config': mcpFile, chrome: null } : { 'mcp-config': mcpFile } }
    const h = open(options)
    try {
      h.push('hello')
      const frames = await untilResult(h, 25_000)
      const init = initOf(frames)
      say(`${label}: frames ${frames.map((m) => m.type).join(' > ')}`)
      say(`${label}: init.tools ${init?.tools.length ?? 0}, mcp_servers [${(init?.mcp_servers ?? []).map((s) => `${s.name}=${s.status}`).join(', ')}]`)
      const out = describeTools(init?.tools ?? [])
      say(`${label}: chrome tools: ${out}`)
      return out
    } finally {
      h.close()
    }
  }
  say('--- fixture: scratch HOME and account, no login (stub security first on PATH)')
  const without = await run('without --chrome', false)
  const withIt = await run('with --chrome', true)
  check('fixture: no Chrome tool without --chrome (no login)', without === 'none', without)
  check('fixture: no Chrome tool with --chrome either (the scope gate needs a claude.ai login; SDK-FACTS)', withIt === 'none', withIt)

  const found: string[] = []
  const walk = (dir: string): void => {
    if (!existsSync(dir)) return
    for (const name of readdirSync(dir)) {
      const p = join(dir, name)
      if (statSync(p).isDirectory()) walk(p)
      else if (name === MANIFEST || name === 'chrome-native-host') found.push(p.replace(fx.root, '<scratch>'))
    }
  }
  walk(fx.home)
  walk(join(fx.account, 'chrome'))
  check('fixture: no native host wrapper or manifest was written under the scratch HOME or account', found.length === 0, found.join(', '))
  // The live mode's guard, in both directions: the home dir (which contains ~/.claude and ~/.claude.json) and / are refused, and so is ~/.claude itself.
  for (const dir of [realHome, '/', join(realHome, '.claude')]) {
    let refused = false
    try {
      liveDir(dir, '--config-dir')
    } catch {
      refused = true
    }
    check(`fixture: the live mode refuses --config-dir ${dir === realHome ? '~' : dir.replace(realHome, '~')}`, refused)
  }
  printStub(fx, 'fixture')
  return exitCode()
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Live mode
// ---------------------------------------------------------------------------------------------------------------------------------
/**
 * The real account dirs are allowed here (that is the point of the live mode). `~/.claude`, `~/.clauth` and `~/.claude.json` never, in both
 * directions: the dir may not be one of them, inside one, or CONTAIN one (so `~` and `/` are refused too: the CLI would read `~/.claude.json` from it).
 */
function liveDir(p: string, what: string): string {
  const home = userInfo().homedir
  const real = realResolve(p).toLowerCase()
  if (!existsSync(realResolve(p)) || !statSync(realResolve(p)).isDirectory()) throw new Error(`refusing ${what}: ${p} is not a directory`)
  for (const n of ['.claude', '.clauth', '.claude.json']) {
    const guarded = realResolve(join(home, n)).toLowerCase()
    if (real === guarded || real.startsWith(guarded + sep) || guarded.startsWith(real.endsWith(sep) ? real : real + sep)) throw new Error(`refusing ${what}: ${p} overlaps ~/${n}`)
  }
  return realResolve(p)
}

/** Every known browser's NativeMessagingHosts manifest of the extension: browser folder -> `path` (read only). */
function manifestPaths(): Record<string, string> {
  const base = join(homedir(), 'Library/Application Support')
  const dirs: Record<string, string> = {
    Chrome: 'Google/Chrome/NativeMessagingHosts',
    Brave: 'BraveSoftware/Brave-Browser/NativeMessagingHosts',
    Arc: 'Arc/User Data/NativeMessagingHosts',
    Chromium: 'Chromium/NativeMessagingHosts',
    Edge: 'Microsoft Edge/NativeMessagingHosts'
  }
  const out: Record<string, string> = {}
  for (const [browser, rel] of Object.entries(dirs)) {
    const file = join(base, rel, MANIFEST)
    if (!existsSync(file)) continue
    try {
      out[browser] = String((JSON.parse(readFileSync(file, 'utf8')) as { path?: unknown }).path ?? '(no path)').replace(homedir(), '~')
    } catch {
      out[browser] = '(unreadable)'
    }
  }
  return out
}
const printManifests = (label: string): Record<string, string> => {
  const m = manifestPaths()
  const keys = Object.keys(m)
  console.log(`${label}: ${keys.length === 0 ? '(no manifest)' : keys.map((k) => `${k} path=${m[k]}`).join('; ')}`)
  return m
}

const versionOf = (exe: string): string => {
  try {
    return execFileSync(exe, ['--version'], { encoding: 'utf8', timeout: 15_000 }).trim().replace(/\s+/g, ' ')
  } catch {
    return '(unavailable)'
  }
}

/** The `exec` line of the wrapper a session writes into its account dir (P-C), read only. */
function wrapperExec(configDir: string): string {
  const file = join(configDir, 'chrome', 'chrome-native-host')
  if (!existsSync(file)) return '(no wrapper)'
  const line = readFileSync(file, 'utf8')
    .split('\n')
    .find((l) => l.trim().startsWith('exec '))
  return (line ?? '(no exec line)').trim().replace(homedir(), '~')
}

interface Outcome {
  statusAtInit: string
  statusAfter: string
  tools: number
  toolNames: string[]
  canUseToolFor: string[]
  toolResult: { seen: boolean; isError: boolean; length: number; errorText: string }
  isErrorResult: boolean
}

async function liveRun(label: string, configDir: string, model: string): Promise<Outcome> {
  console.log(`--- ${label}`)
  const canUseToolFor: string[] = []
  const options: Options = {
    cwd: process.cwd(),
    model,
    pathToClaudeCodeExecutable: bin,
    env: buildSessionEnv({ base: process.env, configDir }),
    settingSources: [],
    permissionMode: 'default',
    maxTurns: 4,
    extraArgs: { chrome: null },
    canUseTool: async (name, input) => {
      canUseToolFor.push(name)
      console.log(`    canUseTool called for ${name}`)
      return name === TOOL ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: 'probe: only the tabs tool is expected' }
    }
  }
  const h = open(options)
  try {
    h.push(PROMPT)
    const frames = await untilResult(h, 120_000)
    const init = initOf(frames)
    const server = init?.mcp_servers.find((s) => s.name === SERVER)
    const tools = chromeTools(init?.tools ?? [])
    console.log(`    init: claude_code_version ${init?.claude_code_version ?? '?'}, mcp_servers [${(init?.mcp_servers ?? []).map((s) => `${s.name}=${s.status}`).join(', ')}]`)
    console.log(`    init.tools chrome: ${describeTools(init?.tools ?? [])}`)
    let statusAfter = '(missing)'
    try {
      const statuses = await h.q.mcpServerStatus()
      statusAfter = statuses.find((s) => s.name === SERVER)?.status ?? '(missing)'
      console.log(`    mcpServerStatus after the first result: [${statuses.map((s) => `${s.name}=${s.status}`).join(', ')}]`)
    } catch (e) {
      console.log(`    mcpServerStatus failed: ${safe(e instanceof Error ? e.message : e)}`)
    }
    // The tool result of the Chrome tool: only whether it was an error, how long it was and, for an error, the redacted text.
    const toolResult = { seen: false, isError: false, length: 0, errorText: '' }
    for (const m of frames) {
      if (m.type !== 'user') continue
      const content = (m as unknown as { message: { content: unknown } }).message.content
      if (!Array.isArray(content)) continue
      for (const b of content as Array<{ type?: string; is_error?: boolean; content?: unknown }>) {
        if (b.type !== 'tool_result') continue
        toolResult.seen = true
        toolResult.isError = b.is_error === true
        const text = typeof b.content === 'string' ? b.content : JSON.stringify(b.content ?? '')
        toolResult.length = text.length
        if (b.is_error) toolResult.errorText = safe(text)
      }
    }
    console.log(`    tool result: ${toolResult.seen ? `${toolResult.isError ? 'ERROR' : 'ok'}, ${toolResult.length} characters${toolResult.errorText ? `, ${toolResult.errorText}` : ''}` : 'none seen'}`)
    const result = frames.find((m) => m.type === 'result') as unknown as { is_error?: boolean; errors?: unknown } | undefined
    console.log(`    result: ${result ? (result.is_error ? `is_error ${safe(result.errors ?? '')}` : 'ok') : 'none within 120 s'}`)
    return { statusAtInit: server?.status ?? '(missing)', statusAfter, tools: tools.length, toolNames: tools, canUseToolFor, toolResult, isErrorResult: result?.is_error === true }
  } finally {
    h.close()
  }
}

async function liveMode(): Promise<number> {
  refuseInSession()
  const first = liveDir(flag('--config-dir') ?? '', '--config-dir')
  const secondArg = flag('--second-config-dir')
  const second = secondArg ? liveDir(secondArg, '--second-config-dir') : undefined
  const model = flag('--model') ?? 'haiku'

  console.log(`CLI versions: bundled ${versionOf(bin)}; ~/.local/bin/claude ${versionOf(join(homedir(), '.local/bin/claude'))}`)
  const before = printManifests('P-C manifest before')

  const a = await liveRun('P-A, P-B, P-D: the account the extension is signed in to', first, model)
  check('P-A: init.mcp_servers holds claude-in-chrome', a.statusAtInit !== '(missing)', `status at init: ${a.statusAtInit}`)
  check('P-A: init.tools holds mcp__claude-in-chrome__*', a.tools > 0, `${a.tools} tool(s)`)
  check('P-A: mcpServerStatus after the first result is connected', a.statusAfter === 'connected', a.statusAfter, false)
  check('P-B: the tabs tool returned a result without an error', a.toolResult.seen && !a.toolResult.isError, a.toolResult.seen ? (a.toolResult.isError ? a.toolResult.errorText : `${a.toolResult.length} characters`) : 'no tool result')
  check('P-D: canUseTool was called for the Chrome tool (default permission mode)', a.canUseToolFor.includes(TOOL), a.canUseToolFor.join(', ') || 'never called')

  console.log(`P-C wrapper exec of the first account: ${wrapperExec(first)}`)
  const after = printManifests('P-C manifest after ')
  const changed = JSON.stringify(before) !== JSON.stringify(after)
  console.log(`P-C the global manifest ${changed ? 'CHANGED' : 'did not change'} during the run`)

  if (second) {
    const b = await liveRun('P-D: a second account the extension is NOT signed in to', second, model)
    console.log(`P-D second account: status at init ${b.statusAtInit}, after ${b.statusAfter}, chrome tools ${b.tools}, tool result ${b.toolResult.seen ? (b.toolResult.isError ? 'ERROR' : 'ok') : 'none'}`)
    check('P-D: the second account does not get a working Chrome tool result (pairing refusal)', !b.toolResult.seen || b.toolResult.isError || b.statusAfter !== 'connected', `status ${b.statusAfter}`, false)
    console.log(`P-C wrapper exec of the second account: ${wrapperExec(second)}`)
    printManifests('P-C manifest after the second run')
  }
  if (a.tools === 0 || a.statusAtInit === '(missing)') console.log('P-A FAILED: no Chrome tools with --chrome in an SDK session. Slice 63a stops; the slice is BLOCKED (spec, step 1).')
  return exitCode()
}

async function main(): Promise<number> {
  if (mode === '--fixture') {
    if (!args[1]) throw new Error('usage: HOME=<scratch>/home CLAUDE_CONFIG_DIR=<scratch>/account node chrome.mjs --fixture <scratch>')
    return fixtureMode(args[1])
  }
  // The spec's M1 command has no `--live`: `--config-dir` alone is the live mode.
  if (mode === '--live' || args.includes('--config-dir')) return liveMode()
  console.error('usage: chrome.mjs --fixture <scratch>   |   chrome.mjs [--live] --config-dir <account dir> [--second-config-dir <dir>] [--model haiku]')
  return 2
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(`probe failed: ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  }
)

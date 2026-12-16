/**
 * Slice 183a fixture probe: what a newer Claude Agent SDK puts on the command line of the `claude` child when the delivery options
 * of Claunes' `Options` are set or left out (`mcpServersDelivery`, `settingsDelivery`; decision 80). It is the evidence for the section
 * "Re-read for SDK <v>" of docs/SDK-FACTS.md and the check that the settings 183b makes (`SDK_DELIVERY`) behave as the spec says.
 *
 * It runs the SDK that sits next to the built file (the repo's `node_modules`, or a scratch install when the bundle is written there)
 * and its bundled `claude`, on fixtures only: a scratch HOME, CLAUDE_CONFIG_DIR and cwd, an empty account (no login, no network, no
 * model call: the prompt iterable never yields), and a STUB `security` first on PATH (decision 114; `probe-panel-common.ts`), so the
 * real keychain is never called. A fixture stdio MCP server carries a FAKE secret in its `env`; a fixture settings FILE (a path, as
 * Claunes passes it to sessions) carries another. Runs, each a fresh `claude` child started through `spawnClaudeCodeProcess` (a plain
 * `child_process.spawn`, so the pid is known; the command line is read with `ps -ww -o args= -p <that pid>`, only searched, never printed):
 *
 * (A to C put an external stdio server in `options.mcpServers` on purpose, to exercise the option: Claunes' own builders never do, `options.mcpServers`
 * holds only in-process `sdk` servers there and the external ones travel as a file, run F. So both delivery options are no-ops for Claunes today and
 * guard future code.)
 *
 *   A  no delivery options (what an app gets that sets none).
 *   B  `settingsDelivery: 'argv'`, `mcpServersDelivery: 'initialize'` (what slice 183b sets).
 *   C  `mcpServersDelivery: 'argv'` (control: the probe can see a leak).
 *   E  inline `settings` object, `settingsDelivery: 'argv'`: no deprecation warning.
 *   D  inline `settings` object, `settingsDelivery` unset: one DeprecationWarning per process (E runs first, the SDK warns only once).
 *      E and D are not shapes Claunes has today (every builder goes through `sessionSetupOptions`, which writes the settings to a file); they show the
 *      deprecation of an unset `settingsDelivery`, which only INLINE settings trigger, for any future code that passes an object.
 *
 * It refuses to run unless HOME and CLAUDE_CONFIG_DIR are set ON THE COMMAND to `<scratch>/home` and `<scratch>/account` and the scratch
 * folder is strictly inside the temp dir (`checkFixtureRoot`). macOS and Linux only (`ps`).
 *
 *   node_modules/.bin/rolldown scripts/probe-sdk-delivery.ts --platform node --format esm \
 *     --external @anthropic-ai/claude-agent-sdk --file out/probe/sdk-delivery.mjs
 *   S=$(mktemp -d /tmp/claunes-sdk-delivery.XXXXXX)
 *   HOME="$S/home" CLAUDE_CONFIG_DIR="$S/account" node out/probe/sdk-delivery.mjs "$S"      (from the repo root)
 *
 * To read a SDK version that is not installed in the repo, install it in a scratch folder (`npm install --save-exact`) and write the
 * bundle INTO that folder (`--file <folder>/probe/sdk-delivery.mjs`): the external import then resolves to the scratch install.
 *
 * Exits 1 when a check fails. Prints the SDK and CLI versions and a PASS/FAIL line per check, never a secret or a command line.
 */
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { userInfo } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createSdkMcpServer, query, tool, type Options } from '@anthropic-ai/claude-agent-sdk'
import { check, checkFixtureRoot, defaultWhere, checkStubUsed, exitCode, makeFixture, neverPrompt, realResolve, scrub, type Where } from './probe-panel-common'

if (process.platform === 'win32') throw new Error('probe-sdk-delivery reads the command line with `ps`: not run on Windows')
const rootArg = process.argv[2]
if (!rootArg) throw new Error('usage: HOME=<scratch>/home CLAUDE_CONFIG_DIR=<scratch>/account node probe-sdk-delivery.mjs <scratch>')
// HOME is the scratch folder on purpose, so `homedir()` (which follows HOME) cannot name the real home: ask the user database.
const realHome = userInfo().homedir
const realPaths = ['.claude', '.claunes', '.clauth', '.claude.json'].map((n) => join(realHome, n))
const where: Where = { scratchRoots: defaultWhere().scratchRoots, real: [...new Set([...realPaths, ...realPaths.map(realResolve)])] }
const root = checkFixtureRoot(rootArg, where)
for (const [name, expected] of [['HOME', join(root, 'home')], ['CLAUDE_CONFIG_DIR', join(root, 'account')]] as const) {
  const actual = process.env[name]
  if (!actual || realResolve(actual) !== realResolve(expected)) throw new Error(`refusing: ${name} must be set on the command to ${expected} (it is ${actual ? 'something else' : 'not set'})`)
}
const fx = makeFixture(rootArg, where)

// The SDK and its binary that sit next to this file (decision 85: the pinned one in the repo, or the scratch install under test).
const sdkEntry = fileURLToPath(import.meta.resolve('@anthropic-ai/claude-agent-sdk'))
const sdkVersion = (JSON.parse(readFileSync(join(dirname(sdkEntry), 'package.json'), 'utf8')) as { version: string }).version
const bin = fileURLToPath(import.meta.resolve(`@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/claude`))
const cliVersion = execFileSync(bin, ['--version'], { encoding: 'utf8', env: fx.options.env as NodeJS.ProcessEnv }).trim()
console.log(`SDK ${sdkVersion}, bundled CLI ${cliVersion}`)

const SECRET_MCP = 'FAKE-SECRET-MCP-ENV-123'
const SECRET_SETTINGS = 'FAKE-SECRET-SETTINGS-ENV-789'
const write = (path: string, text: string): void => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}

// A stdio MCP server that answers the handshake and records (as booleans, never values) what it was given.
const markerFile = join(fx.root, 'mcp-marker.json')
const serverFile = join(fx.root, 'fixture-mcp-server.cjs')
write(
  serverFile,
  `const fs = require('fs')
fs.writeFileSync(process.argv[2], JSON.stringify({ started: true, hasMcpEnv: !!process.env.FIXTURE_MCP_TOKEN }))
let buf = ''
process.stdin.on('data', (chunk) => {
  buf += chunk
  let i
  while ((i = buf.indexOf('\\n')) >= 0) {
    const line = buf.slice(0, i).trim()
    buf = buf.slice(i + 1)
    if (!line) continue
    const msg = JSON.parse(line)
    if (msg.id === undefined) continue
    const result = msg.method === 'initialize' ? { protocolVersion: msg.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'probe', version: '1' } } : msg.method === 'tools/list' ? { tools: [] } : {}
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }) + '\\n')
  }
})
`
)
const mcpServers = { 'probe-mcp': { type: 'stdio' as const, command: process.execPath, args: [serverFile, markerFile], env: { FIXTURE_MCP_TOKEN: SECRET_MCP } } }
const settingsContent = { outputStyle: 'Explanatory', env: { FIXTURE_TOKEN: SECRET_SETTINGS } }
const settingsFile = join(fx.root, 'settings-fixture.json')
write(settingsFile, JSON.stringify(settingsContent))

const mcpConfigFile = join(fx.root, 'mcp-config-fixture.json')
write(mcpConfigFile, JSON.stringify({ mcpServers }))

const warnings: { code: string; message: string }[] = []
process.on('warning', (w) => warnings.push({ code: String((w as NodeJS.ErrnoException).code ?? ''), message: w.message }))

interface Seen {
  secretInArgv: boolean
  mcpConfigFlag: boolean
  mcpConfigInline: boolean
  settingsFlagWithPath: boolean
  settingsFlagInline: boolean
  awaitInitialize: boolean
  outputStyle: string
  mcpServersApplied: unknown
  mcpConfigWithPath: boolean
  mcp: { name: string; status: string }[] | string
  marker: Record<string, boolean> | undefined
  childStderrDeprecation: boolean
  hostWarnings: string[]
}

async function observe(label: string, options: Partial<Options>): Promise<Seen> {
  rmSync(markerFile, { force: true })
  const warnedBefore = warnings.length
  let pid: number | undefined
  let childStderr = ''
  const spawnClaudeCodeProcess: NonNullable<Options['spawnClaudeCodeProcess']> = ({ command, args, cwd, env, signal }) => {
    const child = spawn(command, args, { cwd, env: env as NodeJS.ProcessEnv, signal, stdio: ['pipe', 'pipe', 'pipe'] })
    pid = child.pid
    return child
  }
  // The prompt never yields: the process starts, answers the initialize request, and nothing is ever sent to a model.
  const q = query({
    prompt: neverPrompt(),
    options: { cwd: fx.cwd, pathToClaudeCodeExecutable: bin, env: fx.options.env, settingSources: [], stderr: (data: string) => (childStderr += data), ...options, spawnClaudeCodeProcess }
  })
  try {
    const init = await Promise.race([q.initializationResult(), new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout after 45 s')), 45_000))])
    // Only the pid this probe started. The command line is searched, never printed.
    const cmd = execFileSync('ps', ['-ww', '-o', 'args=', '-p', String(pid)], { encoding: 'utf8' })
    await new Promise((r) => setTimeout(r, 1500)) // let the MCP server connect; also lets process warnings fire
    const mcp = await q.mcpServerStatus().then((list) => list.map((m) => ({ name: m.name, status: m.status })), (e: Error) => `error: ${e.message}`)
    return {
      secretInArgv: cmd.includes('FAKE-SECRET'),
      mcpConfigFlag: /--mcp-config/.test(cmd),
      mcpConfigInline: /--mcp-config[ =]\{/.test(cmd),
      mcpConfigWithPath: cmd.includes(`--mcp-config ${mcpConfigFile}`) || cmd.includes(`--mcp-config=${mcpConfigFile}`),
      settingsFlagWithPath: cmd.includes(`--settings ${settingsFile}`) || cmd.includes(`--settings=${settingsFile}`),
      settingsFlagInline: /--settings[ =]\{/.test(cmd),
      awaitInitialize: /--await-initialize/.test(cmd),
      outputStyle: init.output_style,
      mcpServersApplied: (init as unknown as Record<string, unknown>)['mcp_servers_applied'],
      mcp,
      marker: existsSync(markerFile) ? (JSON.parse(readFileSync(markerFile, 'utf8')) as Record<string, boolean>) : undefined,
      childStderrDeprecation: /settingsDelivery/.test(childStderr),
      hostWarnings: warnings.slice(warnedBefore).map((w) => w.code)
    }
  } finally {
    q.close()
    console.error(`[${label}] done`)
  }
}

const withMcp = { mcpServers }
const seenA = await observe('A: no delivery options', { ...withMcp, settings: settingsFile })
const seenB = await observe('B: settingsDelivery argv, mcpServersDelivery initialize', { ...withMcp, settings: settingsFile, settingsDelivery: 'argv', mcpServersDelivery: 'initialize' })
const seenC = await observe('C: mcpServersDelivery argv (control)', { ...withMcp, settings: settingsFile, settingsDelivery: 'argv', mcpServersDelivery: 'argv' })
const sdkServer = createSdkMcpServer({ name: 'probe-sdk', tools: [tool('ping', 'fixture tool', {}, async () => ({ content: [{ type: 'text' as const, text: 'pong' }] }))] })
const seenF = await observe('F: session shape (sdk server, mcp-config file, settings file, SDK_DELIVERY)', {
  mcpServers: { 'probe-sdk': sdkServer },
  extraArgs: { 'mcp-config': mcpConfigFile },
  settings: settingsFile,
  settingsDelivery: 'argv',
  mcpServersDelivery: 'initialize'
})
const seenE = await observe('E: inline settings, settingsDelivery argv', { settings: settingsContent as Options['settings'], settingsDelivery: 'argv' })
const seenD = await observe('D: inline settings, settingsDelivery unset', { settings: settingsContent as Options['settings'] })

const DEPRECATION = 'CLAUDE_SDK_SETTINGS_ARGV_DEPRECATED'
const connected = (s: Seen): boolean => Array.isArray(s.mcp) && s.mcp.some((m) => m.name === 'probe-mcp' && m.status === 'connected')
console.log(JSON.stringify({ A: summary(seenA), B: summary(seenB), C: summary(seenC), F: summary(seenF), D: summary(seenD), E: summary(seenE) }, null, 2))
function summary(s: Seen): Record<string, unknown> {
  return { secretInArgv: s.secretInArgv, mcpConfigFlag: s.mcpConfigFlag, mcpConfigInline: s.mcpConfigInline, mcpConfigWithPath: s.mcpConfigWithPath, settingsFlagWithPath: s.settingsFlagWithPath, settingsFlagInline: s.settingsFlagInline, awaitInitialize: s.awaitInitialize, outputStyle: s.outputStyle, mcpServersApplied: s.mcpServersApplied, mcp: s.mcp, mcpEnvReachedServer: s.marker?.['hasMcpEnv'], hostWarnings: s.hostWarnings, childStderrDeprecation: s.childStderrDeprecation }
}

// B is what 183b sets; the checks of the spec (rule 3) come first.
check('B (SDK_DELIVERY): the child command line has no FAKE-SECRET-MCP (nor any FAKE secret)', !seenB.secretInArgv)
check('B: the child command line has no --mcp-config', !seenB.mcpConfigFlag)
check('B: the child command line has --settings <path>', seenB.settingsFlagWithPath && !seenB.settingsFlagInline)
check('B: no deprecation line for settingsDelivery (host warnings and child stderr; meaningful for inline settings only, which E and D cover)', !seenB.hostWarnings.includes(DEPRECATION) && !seenB.childStderrDeprecation && !seenB.hostWarnings.some((c) => /SETTINGS/.test(c)))
check('B: the servers went over initialize (--await-initialize, mcp_servers_applied true)', seenB.awaitInitialize && seenB.mcpServersApplied === true)
check('B: the stdio MCP server connects, with its env', connected(seenB) && seenB.marker?.['hasMcpEnv'] === true)
check('B: the settings file loads (output style Explanatory)', seenB.outputStyle === 'Explanatory')
const connectedNamed = (s: Seen, name: string): boolean => Array.isArray(s.mcp) && s.mcp.some((m) => m.name === name && m.status === 'connected')
// F: the shape Claunes' sessions have (decision 80): nothing inline, the file of external servers still works next to the initialize delivery.
check('F (session shape): no FAKE secret on the command line, --mcp-config is the file path, --settings the file path', !seenF.secretInArgv && !seenF.mcpConfigInline && seenF.mcpConfigWithPath && seenF.settingsFlagWithPath)
check('F: the stdio server of the mcp-config file connects with its env, and the in-process (sdk) server connects', connectedNamed(seenF, 'probe-mcp') && seenF.marker?.['hasMcpEnv'] === true && connectedNamed(seenF, 'probe-sdk'))
check('F: an sdk-only mcpServers needs no --await-initialize and gives no deprecation warning', !seenF.awaitInitialize && seenF.hostWarnings.length === 0)
// A: what an app gets that sets nothing (the default moved to initialize in 0.3.333).
check('A (no options): the default of mcpServersDelivery keeps the secret off the command line (initialize)', !seenA.secretInArgv && !seenA.mcpConfigFlag && seenA.mcpServersApplied === true)
check('A: a settings FILE path gives no deprecation warning (only inline settings do)', !seenA.hostWarnings.includes(DEPRECATION))
// C: the probe can see a leak.
check('C (control, mcpServersDelivery argv): the probe sees the secret and an inline --mcp-config', seenC.secretInArgv && seenC.mcpConfigInline)
// E and D: the deprecation of an unset settingsDelivery.
check('E (inline settings, settingsDelivery argv): no deprecation warning', !seenE.hostWarnings.includes(DEPRECATION))
check('D (inline settings, settingsDelivery unset): the DeprecationWarning is emitted (the probe can see it)', seenD.hostWarnings.includes(DEPRECATION))
checkStubUsed(fx)
console.log(scrub(`fixture ${fx.root}`, fx.root))
process.exit(exitCode())

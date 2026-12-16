/**
 * Decision 80 fixture probe: do secrets of a session's setup reach the command line of the `claude` child?
 *
 * Runs the REAL SDK (0.3.318) and the bundled `claude` on fixtures only: a fixture "~/.claude" (the setup source, with a
 * settings.json whose `env` holds a FAKE secret), a fixture account dir, a fixture HOME, and a fixture stdio MCP server
 * (a small node script, FAKE secret in its `env`). The prompt iterable never yields, so no model is called and no login
 * is needed. A STUB `security` is first on the child's PATH (decision 114): the real keychain is never called, and the probe fails when the stub was
 * never called. It refuses to start without the stub in place. Two phases, same fixtures:
 *
 *   BEFORE  the inline options (`sessionSetupContent`): what the SDK would receive without decision 80.
 *   AFTER   `sessionSetupOptions` with run files: what the app passes now.
 *
 * For each phase the child is started through `spawnClaudeCodeProcess` (a plain `child_process.spawn`, so the pid is known),
 * its command line is read with `ps -ww -o args= -p <that pid>` and only searched for `FAKE-SECRET`; it is never printed.
 * No other process is listed or inspected. It also checks that the MCP server and the settings still load
 * (`initializationResult`, `mcpServerStatus`), the file modes (0700 folder, 0600 files) and that removing the run folder works.
 *
 *   node_modules/.bin/rolldown scripts/probe-argv-secrets.ts --platform node --format esm \
 *     --external @anthropic-ai/claude-agent-sdk --file out/probe/argv-secrets.mjs
 *   node out/probe/argv-secrets.mjs <scratch>/fixture      (run from the repo root; the build must sit inside the repo so the external SDK resolves)
 *
 * Exits 1 when a check fails. Prints "secret present: yes|no" per phase and a PASS/FAIL line per check, never a secret.
 */
import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { query, type Options } from '@anthropic-ai/claude-agent-sdk'
import { buildSessionEnv } from '../src/main/profiles/env'
import { ensureSetupDir } from '../src/main/setups/build'
import { argvExposure, SDK_DELIVERY } from '../src/main/setups/argv'
import { sessionSetupContent, sessionSetupOptions } from '../src/main/setups/options'
import { createRunFiles } from '../src/main/setups/runFiles'

const root = resolve(process.argv[2] ?? '')
if (!process.argv[2]) throw new Error('usage: probe-argv-secrets <scratch-folder>')
for (const real of [join(homedir(), '.claude'), join(homedir(), '.claunes')]) {
  if (root === real || root.startsWith(real + sep) || real.startsWith(root + sep)) throw new Error(`refusing to use ${root}: it overlaps ${real}`)
}
rmSync(root, { recursive: true, force: true })

const source = join(root, 'source') // stands in for ~/.claude
const account = join(root, 'account')
const home = join(root, 'home')
const claunesHome = join(root, 'claunes-home')
const runRoot = join(claunesHome, 'run')
const cwd = join(root, 'cwd')
const bin = join(process.cwd(), 'node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude')
const SECRET_MCP = 'FAKE-SECRET-MCP-ENV-123'
const SECRET_HEADER = 'FAKE-SECRET-MCP-HEADER-456'
const SECRET_SETTINGS = 'FAKE-SECRET-SETTINGS-ENV-789'

const write = (path: string, text: string): void => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}
for (const d of [home, cwd, claunesHome, account]) mkdirSync(d, { recursive: true })

// A STUB `security` first on the child's PATH (decision 114, like `makeFixture` in probe-panel-common.ts). The CLI runs `security` through PATH for its
// secure storage; the stub exits 44 (item not found) and logs the sub-command only (`$1`), so the real keychain is never called. The child PATH is
// passed in `base` below (`buildSessionEnv` keeps it), and BOTH runs get an explicit `env`, so nothing is inherited from the shell that started the probe.
const stubs = join(root, 'stubs')
const stubLog = join(stubs, 'security-calls.log')
if (/['":\n\r]/.test(root)) throw new Error(`refusing ${root}: a colon, a quote or a line break in the path (it is spliced into PATH and the stub script)`)
mkdirSync(stubs, { recursive: true })
writeFileSync(join(stubs, 'security'), `#!/bin/sh\necho "$1" >> '${stubLog}'\nexit 44\n`)
chmodSync(join(stubs, 'security'), 0o755)
const childBase = { HOME: home, PATH: `${stubs}:/usr/bin:/bin` }
const childEnv = buildSessionEnv({ base: childBase, configDir: account })
if (!existsSync(join(stubs, 'security')) || (childEnv['PATH'] ?? '').split(':')[0] !== stubs) {
  // Always fatal; stated for a Claunes session (CLAUNES_AGENTS_SESSION=1) as well: there the real keychain belongs to the running app.
  console.error(`refusing: the stub security is not in place and first on the child PATH${process.env['CLAUNES_AGENTS_SESSION'] === '1' ? ' (this runs inside a Claunes session)' : ''}`)
  process.exit(1)
}
const stubCalls = (): number => (existsSync(stubLog) ? readFileSync(stubLog, 'utf8').split('\n').filter(Boolean).length : 0)

// source ("~/.claude")
write(join(source, 'skills/shared-skill/SKILL.md'), '---\nname: shared-skill\ndescription: probe fixture\n---\nfixture\n')
write(join(source, 'commands/shared-cmd.md'), '---\ndescription: probe fixture\n---\nfixture\n')
const pluginPath = join(source, 'plugins/cache/fx/fx-plugin/1.0.0')
write(join(pluginPath, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'fx-plugin', version: '1.0.0', description: 'probe fixture plugin' }))
write(join(pluginPath, 'commands/fx-cmd.md'), '---\ndescription: probe fixture\n---\nfixture\n')
write(join(source, 'plugins/installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'fx-plugin@fx': [{ scope: 'user', installPath: pluginPath, version: '1.0.0' }] } }))
write(join(source, 'settings.json'), JSON.stringify({ outputStyle: 'Explanatory', env: { FIXTURE_TOKEN: SECRET_SETTINGS }, enabledPlugins: { 'fx-plugin@fx': true } }))

// A stdio MCP server that answers the handshake and records (as booleans, never values) what it was given.
const markerFile = join(root, 'mcp-marker.json')
const serverFile = join(root, 'fixture-mcp-server.cjs')
write(
  serverFile,
  `const fs = require('fs')
fs.writeFileSync(process.argv[2], JSON.stringify({ started: true, hasMcpEnv: !!process.env.FIXTURE_MCP_TOKEN, hasSettingsEnv: !!process.env.FIXTURE_TOKEN }))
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
const mcpConfigs = {
  'probe-mcp': { type: 'stdio', command: process.execPath, args: [serverFile, markerFile], env: { FIXTURE_MCP_TOKEN: SECRET_MCP } },
  'probe-http': { type: 'http', url: 'http://127.0.0.1:9/mcp', headers: { Authorization: `Bearer ${SECRET_HEADER}` } }
}

const profile = { id: 'probe-profile', sharedItems: ['skills', 'commands', 'plugins', 'settings.json'] as ('skills' | 'commands' | 'plugins' | 'settings.json')[], telemetryEnabled: false, mcpServerNames: ['probe-mcp', 'probe-http'] }
const setupDir = ensureSetupDir({ id: profile.id, sharedItems: [...profile.sharedItems] }, source, { CLAUNES_HOME: claunesHome })
const content = {
  profile,
  account: { id: 'probe-account', configDir: account },
  sourceDir: source,
  setupDir,
  base: childBase,
  readJson: (path: string): unknown => {
    try {
      return JSON.parse(readFileSync(path, 'utf8'))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      throw error
    }
  },
  mcpConfigs: (names: string[]) => Object.fromEntries(names.map((n) => [n, (mcpConfigs as Record<string, unknown>)[n]]))
}

// Slice 183b: BEFORE passes mcpServersDelivery 'argv' (the SDK's old default), so the inline --mcp-config is still on the command line and the probe can see a leak; AFTER passes SDK_DELIVERY as the app does.
const before: Options = { cwd, pathToClaudeCodeExecutable: bin, mcpServersDelivery: 'argv', ...sessionSetupContent(content), env: childEnv }
const runFiles = createRunFiles({ root: runRoot })
const afterSession = 'probe-session'
const after: Options = { cwd, pathToClaudeCodeExecutable: bin, ...SDK_DELIVERY, ...sessionSetupOptions({ ...content, sessionId: afterSession, runFiles }) }

interface Seen {
  pid: number | undefined
  secretInArgv: boolean
  argvSettingsInline: boolean
  argvMcpInline: boolean
  init: { commands: string[]; outputStyle: string; pluginsApplied: unknown }
  mcp: { name: string; status: string }[] | string
}

async function observe(label: string, runOptions: Options): Promise<Seen> {
  let pid: number | undefined
  let secretInArgv = false
  let argvSettingsInline = false
  let argvMcpInline = false
  const spawnClaudeCodeProcess: NonNullable<Options['spawnClaudeCodeProcess']> = ({ command, args, cwd: dir, env, signal }) => {
    const child = spawn(command, args, { cwd: dir, env: env as NodeJS.ProcessEnv, signal, stdio: ['pipe', 'pipe', 'pipe'] })
    pid = child.pid
    return child
  }
  // The prompt never yields: the process starts, answers the initialize request, and nothing is ever sent to a model.
  const q = query({ prompt: (async function* () { await new Promise(() => {}) })(), options: { ...runOptions, spawnClaudeCodeProcess } })
  try {
    const init = await Promise.race([q.initializationResult(), new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout after 45 s')), 45_000))])
    // Only the pid this probe started. The command line is searched, never printed.
    const cmd = execFileSync('ps', ['-ww', '-o', 'args=', '-p', String(pid)], { encoding: 'utf8' })
    secretInArgv = cmd.includes('FAKE-SECRET')
    argvSettingsInline = /--settings[ =]\{/.test(cmd)
    argvMcpInline = /--mcp-config[ =]\{/.test(cmd)
    await new Promise((r) => setTimeout(r, 1500)) // let the MCP servers connect
    const mcp = await q.mcpServerStatus().then((list) => list.map((m) => ({ name: m.name, status: m.status })), (e: Error) => `error: ${e.message}`)
    return {
      pid,
      secretInArgv,
      argvSettingsInline,
      argvMcpInline,
      init: { commands: init.commands.map((c) => c.name).filter((n) => /shared|fx-/.test(n)).sort(), outputStyle: init.output_style, pluginsApplied: (init as unknown as Record<string, unknown>)['plugins_applied'] },
      mcp
    }
  } finally {
    q.close()
    console.error(`[${label}] done`)
  }
}

const seenBefore = await observe('BEFORE: inline options', before)
const markerBefore = existsSync(markerFile) ? (JSON.parse(readFileSync(markerFile, 'utf8')) as Record<string, boolean>) : undefined
rmSync(markerFile, { force: true })
const modes = (path: string): number => statSync(path).mode & 0o777
const settingsPath = String(after.settings)
const mcpPath = String(after.extraArgs?.['mcp-config'])
const modeFacts = { runRoot: modes(runRoot), folder: modes(join(runRoot, afterSession)), settings: modes(settingsPath), mcp: modes(mcpPath) }
const seenAfter = await observe('AFTER: files and initialize', after)
const markerAfter = existsSync(markerFile) ? (JSON.parse(readFileSync(markerFile, 'utf8')) as Record<string, boolean>) : undefined
runFiles.remove(afterSession)
const removed = !existsSync(join(runRoot, afterSession))

const connected = (s: Seen, name: string): boolean => Array.isArray(s.mcp) && s.mcp.some((m) => m.name === name && m.status === 'connected')
const listed = (s: Seen, name: string): boolean => Array.isArray(s.mcp) && s.mcp.some((m) => m.name === name)
const has = (list: string[], pattern: RegExp): boolean => list.some((n) => pattern.test(n))
const checks: [string, boolean][] = [
  ['BEFORE (inline options): the child command line holds a secret (the probe can see a leak)', seenBefore.secretInArgv],
  ['BEFORE: --settings and --mcp-config were inline JSON', seenBefore.argvSettingsInline && seenBefore.argvMcpInline],
  ['AFTER: the child command line holds NO secret', !seenAfter.secretInArgv],
  ['AFTER: neither --settings nor --mcp-config is inline JSON', !seenAfter.argvSettingsInline && !seenAfter.argvMcpInline],
  ['AFTER: the model of the SDK mapping agrees (argvExposure has no secret)', !JSON.stringify(argvExposure(after)).includes('FAKE-SECRET')],
  ['AFTER: the stdio MCP server connects, with its env from the file', connected(seenAfter, 'probe-mcp') && markerAfter?.['hasMcpEnv'] === true],
  ['AFTER: the http MCP server (header secret) is listed', listed(seenAfter, 'probe-http')],
  ['AFTER: shared settings load (output style Explanatory)', seenAfter.init.outputStyle === 'Explanatory'],
  ['AFTER: shared command, setup plugin and marketplace plugin load through pluginDelivery initialize', has(seenAfter.init.commands, /^shared:shared-cmd$/) && has(seenAfter.init.commands, /^fx-plugin:fx-cmd$/)],
  ['AFTER: plugins_applied is not false', seenAfter.init.pluginsApplied !== false],
  ['BEFORE and AFTER agree on what loads (commands, output style, MCP servers)', JSON.stringify([seenBefore.init.commands, seenBefore.init.outputStyle, seenBefore.mcp]) === JSON.stringify([seenAfter.init.commands, seenAfter.init.outputStyle, seenAfter.mcp])],
  ['run folder is 0700, its files 0600, the run root 0700', modeFacts.runRoot === 0o700 && modeFacts.folder === 0o700 && modeFacts.settings === 0o600 && modeFacts.mcp === 0o600],
  ['removing the run folder deletes the files', removed],
  ['the stub security was called at least once (the CLI still reaches `security` through PATH, so the real keychain was never used)', stubCalls() > 0]
]
console.log(
  JSON.stringify(
    {
      before: { secretPresent: seenBefore.secretInArgv ? 'yes' : 'no', ...seenBefore, pid: undefined },
      after: { secretPresent: seenAfter.secretInArgv ? 'yes' : 'no', ...seenAfter, pid: undefined },
      markers: { before: markerBefore, after: markerAfter },
      modes: Object.fromEntries(Object.entries(modeFacts).map(([k, v]) => [k, v.toString(8)])),
      afterOptions: { settings: after.settings, extraArgs: after.extraArgs, pluginDelivery: after.pluginDelivery, mcpServers: after.mcpServers }
    },
    null,
    2
  ).replaceAll(root, '<scratch>')
)
let failed = 0
for (const [name, ok] of checks) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`)
  if (!ok) failed += 1
}
console.log(`stub security calls: ${stubCalls()} (the stub never forwards to the real one)`)
console.log(`secret present BEFORE: ${seenBefore.secretInArgv ? 'yes' : 'no'}`)
console.log(`secret present AFTER: ${seenAfter.secretInArgv ? 'yes' : 'no'}`)
process.exit(failed === 0 ? 0 : 1)

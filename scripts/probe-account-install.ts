/**
 * Slice 19a probes (docs/slices/19-account-extensions.md): what do `claude plugin ...` and `claude mcp login` do under an
 * account's `CLAUDE_CONFIG_DIR`, and can what they install reach a session that does not load the account's settings?
 *
 * Fixtures and a scratch folder only: a fixture marketplace (a local path, so no network), a fixture plugin, a fixture OAuth
 * `http` MCP server on a local port, a scratch HOME, a scratch TMPDIR and a scratch config dir. Never a real account, never
 * `~/.claude`, never `~/.claunes`. It refuses a scratch folder that overlaps them. No login is needed and no prompt is ever
 * sent to a model (the prompt iterable of a session never yields). Every run uses `buildSessionEnv()`, as the app does.
 *
 *   node_modules/.bin/rolldown scripts/probe-account-install.ts --platform node --format esm \
 *     --external @anthropic-ai/claude-agent-sdk --file out/probe/account-install.mjs
 *   node out/probe/account-install.mjs <scratch> [--port 9401] [--real-home] [--self-test]      (run from the repo root; the bundle goes to
 *                                                                                 `out/`, gitignored, so the SDK resolves)
 *
 * Steps (each prints OBSERVED facts and PASS/FAIL checks; exits 1 when a check fails):
 *   self-test  the outside-write detector sees a stray file (a mutation of the detector fails this check)
 *   P-1        marketplace add, plugin list, install, a refused marketplace-declared command and its accept, uninstall: exit
 *              codes, the JSON of each, the files in the config dir, writes outside it, and the shape `installedPlugins` reads
 *   P-2        a session with the installed plugin passed by `installPath` (production options: settingSources project+local):
 *              does its `userConfig` value reach the plugin's MCP server? Four variants (see `variants`)
 *   P-3        `claude mcp login` against the fixture OAuth server: `.mcp.json` route, pipes versus a pty, discovery and client
 *              registration, whether it can finish, and whether a session started with `--mcp-config` is `needs-auth` or
 *              `connected`. The pty needs python3. Tokens go to the macOS keychain through the `security` command, which the CLI
 *              finds on PATH. By default the probe puts a STUB `security` (exit 44, "item not found"; it logs only the sub-command) first on
 *              PATH, so the real keychain is never called and no "Keychain Not Found" dialog can appear; the CLI then falls back to a
 *              plaintext `.credentials.json` in the config dir. (The real `security` under a scratch HOME is flaky and pops that dialog.)
 *              `--real-home` is waldo's manual check M1 and applies the real HOME and the real `security` ONLY to the P-3 login and the
 *              sessions after it (P-1, P-2 and P-4 keep the scratch HOME and the stub); it leaves one keychain item for the scratch
 *              config dir, whose exact name the probe prints. Never run it from a session. Note: under `--real-home` the P-3 steps (b) and (c)
 *              (the status before the login, `add-json`) still run with the stub `security`, so a client registered there sits in the plaintext
 *              `<cfg>/.credentials.json` and the real-keychain login starts without it: an "Existing OAuth client information is required" failure
 *              in M1 may come from the probe, not from the keychain. `--self-test` stops after the self-test
 *   P-4        `claude plugin configure --values-stdin`: what it takes, saves and prints
 *
 * Never prints a token. The fixture's own dummy values (`fx-token`, `hello`) are not secrets. Real files `~/.claude/settings.json`,
 * `~/.claude.json` and `~/.claude/plugins/installed_plugins.json` are hashed (read only) before and after, to show they are untouched.
 */
import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { homedir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { query, type Options } from '@anthropic-ai/claude-agent-sdk'
import { sessionSetupContent } from '../src/main/setups/options'
import { buildSessionEnv } from '../src/main/profiles/env'

// ---------- arguments and refusals ----------
const argv = process.argv.slice(2)
const flag = (name: string): boolean => argv.includes(name)
const option = (name: string, fallback: string): string => {
  const i = argv.indexOf(name)
  return i >= 0 && argv[i + 1] ? (argv[i + 1] as string) : fallback
}
const positional = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--port')
if (positional.length !== 1) throw new Error('usage: probe-account-install <scratch> [--port 9401] [--real-home] [--self-test]')
const root = resolve(positional[0] as string)
const port = Number(option('--port', '9401'))
const realHome = flag('--real-home')
const REAL_DIRS = [join(homedir(), '.claude'), join(homedir(), '.claunes'), join(homedir(), '.clauth')]
for (const real of REAL_DIRS) {
  if (root === real || root.startsWith(real + sep) || real.startsWith(root + sep)) throw new Error(`refusing ${root}: it overlaps ${real}`)
}
if (existsSync(root) && readdirSync(root).length > 0) throw new Error(`refusing ${root}: not empty (give a new or empty folder)`)

const home = join(root, 'home') // the scratch HOME of every step; `--real-home` swaps it only for the P-3 login and what follows
const stubs = join(root, 'stubs')
const tmp = join(root, 'tmp')
const cfg = join(root, 'cfg') // the account's config dir
const fixtures = join(root, 'fixtures')
const work = join(root, 'work')
const mkt = join(fixtures, 'marketplace')
const cmdPlugin = join(fixtures, 'cmdplug')
for (const d of [home, tmp, cfg, fixtures, work, stubs]) mkdirSync(d, { recursive: true })
const bin = join(process.cwd(), 'node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude')
if (!existsSync(bin)) throw new Error(`bundled claude not found at ${bin}; run from the repo root`)

// ---------- reporting ----------
let failed = false
const check = (name: string, ok: boolean, detail = ''): void => {
  if (!ok) failed = true
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
const observed = (name: string, value: unknown): void => console.log(`OBSERVED  ${name}: ${typeof value === 'string' ? value : JSON.stringify(value)}`)
const heading = (text: string): void => console.log(`\n=== ${text}`)
const scrub = (text: string): string => text.split(root).join('<scratch>').replace(/\s+/g, ' ').trim()
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

// ---------- file snapshots: what is written outside the config dir ----------
type Snapshot = Map<string, string>
const sha = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex')
function snapshot(dir: string): Snapshot {
  const out: Snapshot = new Map()
  if (!existsSync(dir)) return out
  const walk = (d: string): void => {
    for (const name of readdirSync(d)) {
      const p = join(d, name)
      const s = statSync(p)
      if (s.isDirectory()) walk(p)
      else out.set(p, `${s.size}:${sha(p)}`)
    }
  }
  walk(dir)
  return out
}
/** Everything the probe could have written that is NOT the config dir: the scratch HOME, TMPDIR, the fixtures (a marketplace source is read, never written) and the cwd of a session. */
const outsideRoots = (): string[] => [home, tmp, fixtures, work]
const snapshotOutside = (): Snapshot => {
  const all: Snapshot = new Map()
  for (const r of outsideRoots()) for (const [k, v] of snapshot(r)) all.set(k, v)
  return all
}
/** Files that are new or changed between two snapshots. The detector under test of the self-test and the mutation. */
function changedFiles(before: Snapshot, after: Snapshot): string[] {
  const out: string[] = []
  for (const [path, value] of after) if (before.get(path) !== value) out.push(path)
  return out.sort()
}
const shortList = (files: string[]): string => (files.length === 0 ? 'none' : files.map((f) => f.replace(root, '<scratch>')).join(', '))

const realFiles = [join(homedir(), '.claude', 'settings.json'), join(homedir(), '.claude.json'), join(homedir(), '.claude', 'plugins', 'installed_plugins.json')]
const hashReal = (): string[] => realFiles.map((f) => (existsSync(f) ? sha(f) : 'absent'))
const realBefore = hashReal()

// ---------- running the bundled CLI ----------
// The CLI runs `security` through PATH for its secure storage. A stub that exits 44 (item not found) goes first on PATH, so the real
// keychain is not called (a stub that exits 1 would break the writes). It logs only the sub-command, never the arguments (they hold the secret).
const stubLog = join(stubs, 'security-calls.log')
writeFileSync(join(stubs, 'security'), `#!/bin/sh\necho "$1" >> '${stubLog}'\nexit 44\n`, { mode: 0o755 })
const stubCalls = (): number => (existsSync(stubLog) ? readFileSync(stubLog, 'utf8').split('\n').filter(Boolean).length : 0)
const baseEnv = { HOME: home, PATH: `${stubs}:/usr/bin:/bin:/opt/homebrew/bin`, TMPDIR: tmp }
/** The env of every step. `real` (only with `--real-home`, only for the P-3 login and the sessions after it): the real HOME and the real `security`. */
const sessionEnv = (real = false): Record<string, string> =>
  buildSessionEnv({ base: real && realHome ? { ...baseEnv, HOME: homedir(), PATH: '/usr/bin:/bin:/opt/homebrew/bin' } : baseEnv, configDir: cfg, appBundlePath: join(root, 'Probe.app') })
/** Until P-3 every CLI command runs with the network denied (macOS sandbox-exec): P-1 and P-4 are shown not to need it. */
let denyNetwork = true
interface Ran {
  code: number | null
  stdout: string
  stderr: string
  /** The last stdout line that is a JSON object (`--json` prints one such line, after any human lines). */
  json: Record<string, unknown> | undefined
}
function lastJsonLine(stdout: string): Record<string, unknown> | undefined {
  const lines = stdout.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('{') && l.endsWith('}'))
  const last = lines[lines.length - 1]
  if (!last) return undefined
  try {
    const parsed: unknown = JSON.parse(last)
    return isObject(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}
function claude(args: string[], extra: { env?: Record<string, string>; stdin?: string; cwd?: string } = {}): Promise<Ran> {
  return new Promise((done) => {
    const [file, fileArgs] = denyNetwork ? ['/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)(deny network*)', bin, ...args]] : [bin, args]
    const child = execFile(file, fileArgs, { env: extra.env ?? sessionEnv(), cwd: extra.cwd ?? work, timeout: 120_000, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      const code = error && 'code' in error && typeof error.code === 'number' ? error.code : error ? null : 0
      done({ code, stdout: String(stdout), stderr: String(stderr), json: lastJsonLine(String(stdout)) })
    })
    // No TTY, as in the app. stdin is closed at once unless values are given.
    if (extra.stdin !== undefined) child.stdin?.end(extra.stdin)
    else child.stdin?.end()
  })
}
const readJsonFile = (path: string): unknown => (existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as unknown) : undefined)
const write = (path: string, text: string): void => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}
const filesIn = (dir: string): string[] => [...snapshot(dir).keys()].map((p) => p.slice(dir.length + 1)).sort()

// ---------- fixtures ----------
const outFile = (variant: string): string => join(work, variant, 'fx-server-out.json')
write(
  join(mkt, '.claude-plugin/marketplace.json'),
  JSON.stringify({
    name: 'fx-market',
    owner: { name: 'Probe' },
    plugins: [
      { name: 'fx-plugin', source: './plugins/fx-plugin', description: 'Fixture plugin with a userConfig option and an MCP server' },
      { name: 'fx-cmd', source: { source: 'command', command: `printf %s ${cmdPlugin}` }, description: 'Fixture plugin installed by a marketplace-declared command' }
    ]
  })
)
const pluginSrc = join(mkt, 'plugins/fx-plugin')
write(
  join(pluginSrc, '.claude-plugin/plugin.json'),
  JSON.stringify({
    name: 'fx-plugin',
    version: '1.0.0',
    description: 'Fixture',
    userConfig: {
      greeting: { type: 'string', title: 'Greeting', description: 'A greeting', required: false },
      token: { type: 'string', title: 'Token', description: 'A sensitive option (never saved by the probe)', required: false, sensitive: true }
    }
  })
)
write(join(pluginSrc, 'commands/fx-cmd.md'), '---\ndescription: probe fixture\n---\nfixture\n')
write(join(pluginSrc, 'server.js'), `const fs = require('fs')\nfs.writeFileSync(process.argv[2], JSON.stringify({ greeting: process.env.FX_GREETING, configDir: process.env.CLAUDE_CONFIG_DIR, root: process.env.CLAUDE_PLUGIN_ROOT }))\nprocess.stdin.resume()\n`)
// The plugin's MCP server writes what it was started with into the cwd of the session that started it.
write(
  join(pluginSrc, '.mcp.json'),
  JSON.stringify({ mcpServers: { 'fx-server': { command: process.execPath, args: ['${CLAUDE_PLUGIN_ROOT}/server.js', 'fx-server-out.json'], env: { FX_GREETING: '${user_config.greeting}' } } } })
)
write(join(cmdPlugin, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'fx-cmd', version: '0.1.0' }))

// ---------- the OAuth fixture server (P-3) ----------
const base = `http://127.0.0.1:${port}`
const hits: { method: string; path: string; bearer: boolean }[] = []
const jsonReply = (res: import('node:http').ServerResponse, code: number, body: unknown, headers: Record<string, string> = {}): void => {
  res.writeHead(code, { 'content-type': 'application/json', ...headers })
  res.end(JSON.stringify(body))
}
function startOAuthServer(): Promise<Server> {
  const server = createServer((req, res) => {
    let data = ''
    req.on('data', (c) => (data += String(c)))
    req.on('end', () => {
      const path = (req.url ?? '').split('?')[0] ?? ''
      const bearer = req.headers.authorization === 'Bearer fx-token'
      hits.push({ method: req.method ?? '', path, bearer })
      if (path.startsWith('/.well-known/oauth-protected-resource')) return jsonReply(res, 200, { resource: `${base}/mcp`, authorization_servers: [base] })
      if (path.startsWith('/.well-known/oauth-authorization-server')) {
        return jsonReply(res, 200, { issuer: base, authorization_endpoint: `${base}/authorize`, token_endpoint: `${base}/token`, registration_endpoint: `${base}/register`, response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'] })
      }
      if (path === '/register') {
        const body = JSON.parse(data || '{}') as { redirect_uris?: string[] }
        return jsonReply(res, 201, { client_id: 'fx-client', redirect_uris: body.redirect_uris, token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] })
      }
      if (path === '/token') return jsonReply(res, 200, { access_token: 'fx-token', token_type: 'Bearer', expires_in: 3600, refresh_token: 'fx-refresh' })
      if (path === '/mcp') {
        if (!bearer) return jsonReply(res, 401, { error: 'unauthorized' }, { 'www-authenticate': `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"` })
        if (req.method !== 'POST') {
          res.writeHead(405)
          return void res.end()
        }
        const msg = JSON.parse(data || '{}') as { id?: number; method?: string; params?: { protocolVersion?: string } }
        if (msg.id === undefined) {
          res.writeHead(202)
          return void res.end()
        }
        if (msg.method === 'initialize') return jsonReply(res, 200, { jsonrpc: '2.0', id: msg.id, result: { protocolVersion: msg.params?.protocolVersion ?? '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'fx-oauth', version: '1' } } })
        if (msg.method === 'tools/list') return jsonReply(res, 200, { jsonrpc: '2.0', id: msg.id, result: { tools: [] } })
        return jsonReply(res, 200, { jsonrpc: '2.0', id: msg.id, result: {} })
      }
      res.writeHead(404)
      res.end()
    })
  })
  return new Promise((ok, fail) => {
    server.once('error', fail)
    server.listen(port, '127.0.0.1', () => ok(server))
  })
}

// ---------- a session with no model call ----------
interface Seen {
  commands: string[]
  pluginsApplied: boolean | undefined
  mcp: { name: string; status: string }[]
  error?: string
}
async function observeSession(label: string, cwd: string, options: Partial<Options>): Promise<Seen> {
  mkdirSync(cwd, { recursive: true })
  const q = query({ prompt: (async function* () { await new Promise(() => {}) })(), options: { cwd, pathToClaudeCodeExecutable: bin, env: sessionEnv(), ...options } })
  try {
    const timeout = <T>(p: Promise<T>): Promise<T> => Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout after 45 s')), 45_000))])
    const init = await timeout(q.initializationResult())
    // MCP servers start after the initialize answer: poll the status once a second (at most 20 s) until none is `pending`.
    let mcp: { name: string; status: string }[] = []
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 1000))
      mcp = await timeout(q.mcpServerStatus()).then((list) => list.map((m) => ({ name: m.name, status: m.status })), () => [])
      if (i >= 2 && !mcp.some((m) => m.status === 'pending')) break
    }
    return { commands: init.commands.map((c) => c.name).filter((n) => /fx-/.test(n)).sort(), pluginsApplied: init.plugins_applied, mcp }
  } catch (error) {
    return { commands: [], pluginsApplied: undefined, mcp: [], error: error instanceof Error ? error.message : String(error) }
  } finally {
    q.close()
    console.error(`[${label}] done`)
  }
}

const run = async (): Promise<void> => {
  // ----- self-test -----
  heading('self-test: the outside-write detector')
  {
    const before = snapshotOutside()
    const stray = join(home, 'stray-from-self-test.txt')
    write(stray, 'stray')
    const flagged = changedFiles(before, snapshotOutside())
    check('a stray file outside the config dir is flagged', flagged.some((f) => f.endsWith('stray-from-self-test.txt')), shortList(flagged))
    rmSync(stray, { force: true })
  }

  if (flag('--self-test')) return

  // ----- P-1 -----
  heading('P-1: marketplace and plugin commands under CLAUDE_CONFIG_DIR')
  const outsideBefore = snapshotOutside() // before the first P-1 command; compared again at the end of P-1 and of the whole run
  const add = await claude(['plugin', 'marketplace', 'add', mkt, '--json'])
  observed('marketplace add', { code: add.code, json: add.json })
  check('marketplace add of a local path works without a TTY and prints a JSON result', add.code === 0 && add.json?.['outcome'] === 'ok')
  const marketplaces = await claude(['plugin', 'marketplace', 'list', '--json'])
  observed('marketplace list --json (shape)', { code: marketplaces.code, stdout: scrub(marketplaces.stdout).slice(0, 300) })
  check('marketplace list --json is a JSON array that holds fx-market', (() => { try { return (JSON.parse(marketplaces.stdout) as { name?: string }[]).some((m) => m.name === 'fx-market') } catch { return false } })())

  // The listing of available plugins (every command here runs with the network denied).
  const availableOffline = await claude(['plugin', 'list', '--available', '--json'])
  let availableParsed: unknown
  try { availableParsed = JSON.parse(availableOffline.stdout) } catch { availableParsed = undefined }
  const availableList = isObject(availableParsed) && Array.isArray(availableParsed['available']) ? (availableParsed['available'] as Record<string, unknown>[]) : []
  observed('plugin list --available --json, network denied: keys', isObject(availableParsed) ? Object.keys(availableParsed) : 'not an object')
  observed('available entry of the fixture plugin', availableList.find((a) => a['pluginId'] === 'fx-plugin@fx-market') ?? 'absent')
  observed('available marketplaces seen offline', [...new Set(availableList.map((a) => String(a['marketplaceName'])))])
  check('list --available --json works with the network denied (local marketplace)', availableOffline.code === 0 && availableList.some((a) => a['pluginId'] === 'fx-plugin@fx-market' && a['name'] === 'fx-plugin'))
  const commandEntry = availableList.find((a) => a['pluginId'] === 'fx-cmd@fx-market')
  check('the command-source plugin lists its declared command in `source`', isObject(commandEntry?.['source']) && (commandEntry?.['source'] as Record<string, unknown>)['source'] === 'command')

  const install = await claude(['plugin', 'install', 'fx-plugin@fx-market', '--json'])
  observed('install --json', { code: install.code, json: install.json })
  check('install of a plugin from the local marketplace works logged out and without a TTY', install.code === 0 && install.json?.['outcome'] === 'ok' && install.json?.['pluginId'] === 'fx-plugin@fx-market')
  const installedFile = readJsonFile(join(cfg, 'plugins', 'installed_plugins.json'))
  const settingsFile = readJsonFile(join(cfg, 'settings.json'))
  observed('installed_plugins.json', installedFile ?? 'absent')
  observed('settings.json keys', isObject(settingsFile) ? Object.keys(settingsFile) : 'absent')
  observed('settings.json enabledPlugins', isObject(settingsFile) ? settingsFile['enabledPlugins'] : 'absent')

  // The reader the sessions use (`installedPlugins`, through its exported caller), pointed at the account dir.
  const fakeProfile = { id: 'probe', sharedItems: ['plugins' as const], telemetryEnabled: false }
  const content = sessionSetupContent({
    profile: fakeProfile,
    account: { id: 'probe', configDir: cfg },
    sourceDir: cfg,
    setupDir: join(root, 'setup'),
    base: baseEnv,
    readJson: (p) => readJsonFile(p),
    mcpConfigs: () => ({}),
    warn: (m) => console.log(`reader warning: ${scrub(m)}`)
  })
  const passed = (content.plugins ?? []).map((p) => (p.type === 'local' ? p.path : ''))
  const entry = isObject(installedFile) && isObject(installedFile['plugins']) ? (installedFile['plugins']['fx-plugin@fx-market'] as Record<string, unknown>[] | undefined)?.[0] : undefined
  const installPath = typeof entry?.['installPath'] === 'string' ? entry['installPath'] : ''
  check('installed_plugins.json holds a user-scope entry with an installPath inside the config dir', entry?.['scope'] === 'user' && installPath.startsWith(cfg + sep) && existsSync(installPath), installPath.replace(root, '<scratch>'))
  check('settings.json enabledPlugins[id] === true', isObject(settingsFile) && isObject(settingsFile['enabledPlugins']) && settingsFile['enabledPlugins']['fx-plugin@fx-market'] === true)
  check('the real `installedPlugins` reader, pointed at the account dir, passes exactly that installPath', passed.includes(installPath) && passed.length === 2, passed.map((p) => p.replace(root, '<scratch>')).join(', '))

  const list = await claude(['plugin', 'list', '--json'])
  let listParsed: unknown
  try { listParsed = JSON.parse(list.stdout) } catch { listParsed = undefined }
  observed('plugin list --json first entry', Array.isArray(listParsed) ? listParsed[0] : 'not an array')
  check('plugin list --json is an array whose entry has id, version, scope, enabled, installPath', Array.isArray(listParsed) && isObject(listParsed[0]) && ['id', 'version', 'scope', 'enabled', 'installPath'].every((k) => k in (listParsed as Record<string, unknown>[])[0]!))

  // A marketplace-declared command: refused, shown with its sha256, accepted only for exactly that sha.
  const refused = await claude(['plugin', 'install', 'fx-cmd@fx-market', '--json'])
  const shown = isObject(refused.json?.['shownCommand']) ? (refused.json?.['shownCommand'] as Record<string, unknown>) : undefined
  observed('refused install: exit code and JSON', { code: refused.code, json: refused.json })
  observed('refused install: stdout lines before the JSON line', refused.stdout.split('\n').filter((l) => l && !l.startsWith('{')).map(scrub))
  observed('refused install: stderr', scrub(refused.stderr).slice(0, 300))
  check('a marketplace-declared command is refused without -y (exit 1, command_source_refused, shownCommand with command and sha256)', refused.code === 1 && refused.json?.['failureCode'] === 'command_source_refused' && typeof shown?.['sha256'] === 'string' && typeof shown?.['command'] === 'string')
  const refusedAgain = await claude(['plugin', 'install', 'fx-cmd@fx-market', '--json'])
  const shownAgain = isObject(refusedAgain.json?.['shownCommand']) ? (refusedAgain.json?.['shownCommand'] as Record<string, unknown>) : undefined
  check('the sha256 is the same on a second run', shown?.['sha256'] === shownAgain?.['sha256'])
  const sha256 = String(shown?.['sha256'])
  const wrong = await claude(['plugin', 'install', 'fx-cmd@fx-market', '--json', '--accept-command', '0'.repeat(64)])
  observed('install with a wrong sha256', { code: wrong.code, acceptCommandMatched: (wrong.json?.['shownCommand'] as Record<string, unknown> | undefined)?.['acceptCommandMatched'], failureCode: wrong.json?.['failureCode'] })
  check('a wrong sha256 is refused again', wrong.code !== 0 && wrong.json?.['outcome'] === 'failed')
  const inSession = await claude(['plugin', 'install', 'fx-cmd@fx-market', '--json', '--accept-command', sha256], { env: { ...sessionEnv(), CLAUDECODE: '1' } })
  observed('accept with CLAUDECODE=1 in the env (what a session env without the scrub would carry)', { code: inSession.code, stdout: scrub(inSession.stdout).slice(0, 400) })
  check('--accept-command is ignored when the env says it runs inside Claude Code (so the scrub of buildSessionEnv is required)', inSession.code !== 0 && /ignored inside a Claude Code session/.test(inSession.stdout + inSession.stderr))
  const accepted = await claude(['plugin', 'install', 'fx-cmd@fx-market', '--json', '--accept-command', sha256])
  observed('accept with the shown sha256', { code: accepted.code, json: accepted.json })
  check('the right sha256 installs the command-source plugin', accepted.code === 0 && accepted.json?.['outcome'] === 'ok')
  const installedAfterCmd = readJsonFile(join(cfg, 'plugins', 'installed_plugins.json'))
  const cmdEntry = isObject(installedAfterCmd) && isObject(installedAfterCmd['plugins']) ? (installedAfterCmd['plugins']['fx-cmd@fx-market'] as Record<string, unknown>[] | undefined)?.[0] : undefined
  observed('installed entry of the command-source plugin: keys', cmdEntry ? Object.keys(cmdEntry) : 'absent')

  const outsideNow = changedFiles(outsideBefore, snapshotOutside())
  observed('files written outside the config dir during P-1 (scratch HOME, TMPDIR, cwd)', shortList(outsideNow))
  check('P-1 wrote nothing outside the config dir', outsideNow.length === 0, shortList(outsideNow))
  observed('files in the config dir after P-1', filesIn(cfg))

  const uninstall = await claude(['plugin', 'uninstall', 'fx-cmd@fx-market', '--json'])
  observed('uninstall --json', { code: uninstall.code, json: uninstall.json })
  const afterUninstall = readJsonFile(join(cfg, 'settings.json'))
  check('uninstall works and removes the enabledPlugins entry', uninstall.code === 0 && isObject(afterUninstall) && isObject(afterUninstall['enabledPlugins']) && !('fx-cmd@fx-market' in afterUninstall['enabledPlugins']))

  // ----- P-4 (before P-2: P-2 needs a configured value) -----
  heading('P-4: plugin configure --values-stdin')
  const schemaRun = await claude(['plugin', 'configure', 'fx-plugin@fx-market', '--json'])
  observed('configure --json (nothing set): keys', isObject(tryParse(schemaRun.stdout)) ? Object.keys(tryParse(schemaRun.stdout) as Record<string, unknown>) : 'not an object')
  observed('configure --json schema of the sensitive option', ((tryParse(schemaRun.stdout) as { schema?: Record<string, unknown> } | undefined)?.schema ?? {})['token'] ?? 'absent')
  const stdinRun = await claude(['plugin', 'configure', 'fx-plugin@fx-market', '--values-stdin', '--json'], { stdin: JSON.stringify({ greeting: 'hello' }) })
  observed('configure --values-stdin --json', { code: stdinRun.code, stdout: scrub(stdinRun.stdout).slice(0, 300) })
  check('--values-stdin takes a JSON object from stdin and reports what it saved', stdinRun.code === 0 && JSON.stringify((tryParse(stdinRun.stdout) as { saved?: string[] } | undefined)?.saved) === JSON.stringify(['greeting']))
  const settingsAfterConfigure = readJsonFile(join(cfg, 'settings.json'))
  observed('settings.json pluginConfigs after configure', isObject(settingsAfterConfigure) ? settingsAfterConfigure['pluginConfigs'] : 'absent')
  check('a non-sensitive value is stored in the config dir settings.json under pluginConfigs', isObject(settingsAfterConfigure) && JSON.stringify(settingsAfterConfigure['pluginConfigs']) === JSON.stringify({ 'fx-plugin@fx-market': { options: { greeting: 'hello' } } }))
  const noStdin = await claude(['plugin', 'configure', 'fx-plugin@fx-market', '--values-stdin', '--json'], { stdin: '' })
  observed('--values-stdin with empty stdin', { code: noStdin.code, stdout: scrub(noStdin.stdout).slice(0, 200), stderr: scrub(noStdin.stderr).slice(0, 200) })
  const badJson = await claude(['plugin', 'configure', 'fx-plugin@fx-market', '--values-stdin', '--json'], { stdin: 'not json' })
  observed('--values-stdin with invalid JSON', { code: badJson.code, stdout: scrub(badJson.stdout).slice(0, 200), stderr: scrub(badJson.stderr).slice(0, 200) })
  const unknownKey = await claude(['plugin', 'configure', 'fx-plugin@fx-market', '--values-stdin', '--json'], { stdin: JSON.stringify({ nope: 'x' }) })
  observed('--values-stdin with an unknown key', { code: unknownKey.code, stdout: scrub(unknownKey.stdout).slice(0, 200), stderr: scrub(unknownKey.stderr).slice(0, 200) })
  const afterRead = await claude(['plugin', 'configure', 'fx-plugin@fx-market', '--json'])
  observed('configure --json prints the saved values back (a sensitive option would be a secret in a log)', (tryParse(afterRead.stdout) as { inputs?: unknown } | undefined)?.inputs)
  console.log('NOTE  a sensitive option is NOT saved by the probe: on macOS it would go to the keychain, outside the config dir.')

  // ----- P-2 -----
  heading('P-2: the installed plugin in a session, passed by installPath')
  const plugins = [{ type: 'local' as const, path: installPath }]
  const production: Partial<Options> = { settingSources: ['project', 'local'], plugins, pluginDelivery: 'initialize', settings: {} as Options['settings'] }
  const runDir = join(root, 'run')
  mkdirSync(runDir, { recursive: true })
  const injected = join(runDir, 'settings.json')
  write(injected, JSON.stringify({ pluginConfigs: { 'fx-plugin@fx-market': { options: { greeting: 'hello' } } } }))
  // A plugin passed by path is an `@inline` plugin (`name@inline` is the sentinel the CLI gives `--plugin-dir` plugins), so its
  // options may be keyed by that id, not by `name@marketplace`.
  const injectedInline = join(runDir, 'settings-inline.json')
  write(injectedInline, JSON.stringify({ pluginConfigs: { 'fx-plugin@inline': { options: { greeting: 'hello' } } } }))
  const variants: { id: string; note: string; options: Partial<Options> }[] = [
    { id: 'v0', note: 'production options: settingSources project+local, the account settings.json is NOT loaded', options: production },
    { id: 'v1', note: 'control: the user settings source on (the account settings.json with pluginConfigs is loaded)', options: { settingSources: ['user', 'project', 'local'], plugins, pluginDelivery: 'initialize' } },
    { id: 'v2', note: 'pluginConfigs injected through the `settings` file (a path, mode as the run files)', options: { settingSources: ['project', 'local'], plugins, pluginDelivery: 'initialize', settings: injected } },
    { id: 'v4', note: 'pluginConfigs injected through the `settings` file, keyed by the inline id fx-plugin@inline', options: { settingSources: ['project', 'local'], plugins, pluginDelivery: 'initialize', settings: injectedInline } },
    { id: 'v3', note: 'no value configured anywhere: a fresh config dir copy is not needed, the plugin is passed with settings {} and nothing injected, in a cwd of its own', options: production }
  ]
  const seen: Record<string, { seen: Seen; out: unknown }> = {}
  for (const v of variants) {
    const cwd = join(work, v.id)
    const s = await observeSession(`P-2 ${v.id}`, cwd, v.options)
    const out = readJsonFile(outFile(v.id))
    seen[v.id] = { seen: s, out }
    observed(`${v.id} (${v.note})`, { commands: s.commands, plugins_applied: s.pluginsApplied, mcp: s.mcp, serverEnv: out === undefined ? 'server never wrote its file' : out, error: s.error })
  }
  check('the plugin loads in a session by installPath (command fx-plugin:fx-cmd listed, plugins_applied true)', seen['v0']?.seen.commands.includes('fx-plugin:fx-cmd') === true && seen['v0']?.seen.pluginsApplied === true)
  const greeting = (id: string): unknown => (isObject(seen[id]?.out) ? (seen[id]?.out as Record<string, unknown>)['greeting'] : undefined)
  const cfgOf = (id: string): unknown => (isObject(seen[id]?.out) ? (seen[id]?.out as Record<string, unknown>)['configDir'] : undefined)
  observed('v0 userConfig value reached the plugin MCP server', greeting('v0') ?? 'no')
  observed('v1 (control) userConfig value reached the plugin MCP server', greeting('v1') ?? 'no')
  observed('v2 (injected through settings) userConfig value reached the plugin MCP server', greeting('v2') ?? 'no')
  observed('v4 (injected through settings, keyed fx-plugin@inline) userConfig value reached the plugin MCP server', greeting('v4') ?? 'no')
  check('control: some variant resolves the configured value (the fixture can see a resolution)', ['v0', 'v1', 'v2', 'v4'].some((id) => greeting(id) === 'hello'))
  check('with CLAUDE_CONFIG_DIR set, the plugin server runs under the account config dir', [cfgOf('v0'), cfgOf('v1'), cfgOf('v2'), cfgOf('v4')].filter((c) => c !== undefined).every((c) => c === cfg))
  const unconfigured = greeting('v3')
  observed('v3 plugin without a stored value: what the server sees for the option', unconfigured === undefined ? 'server did not start or no value' : JSON.stringify(unconfigured))

  // ----- P-3 -----
  heading('P-3: claude mcp login against a fixture OAuth server')
  denyNetwork = false // the fixture OAuth server is on localhost
  const server = await startOAuthServer()
  try {
    const cwd = join(work, 'p3')
    mkdirSync(cwd, { recursive: true })
    const mcpJson = { mcpServers: { 'fx-oauth': { type: 'http', url: `${base}/mcp` } } }

    // (a) `.mcp.json` in the cwd, with the project settings that enable it.
    write(join(cwd, '.mcp.json'), JSON.stringify(mcpJson))
    write(join(cwd, '.claude/settings.local.json'), JSON.stringify({ enabledMcpjsonServers: ['fx-oauth'], enableAllProjectMcpServers: true }))
    const viaMcpJson = await claude(['mcp', 'login', 'fx-oauth', '--no-browser'], { cwd })
    observed('login of a server from .mcp.json (with project settings enabling it)', { code: viaMcpJson.code, stdout: scrub(viaMcpJson.stdout).slice(0, 200), stderr: scrub(viaMcpJson.stderr).slice(0, 300) })
    check('a server that is only in .mcp.json cannot be logged in to (it awaits an approval that only an interactive `claude` gives)', viaMcpJson.code !== 0 && /awaiting approval/.test(viaMcpJson.stderr + viaMcpJson.stdout))
    rmSync(join(cwd, '.mcp.json'))
    rmSync(join(cwd, '.claude'), { recursive: true })

    // (b) the status of the server in a session before any login.
    const mcpConfigFile = join(runDir, 'mcp.json')
    write(mcpConfigFile, JSON.stringify(mcpJson))
    const before = await observeSession('P-3 needs-auth', join(work, 'p3-before'), { settingSources: ['project', 'local'], extraArgs: { 'mcp-config': mcpConfigFile } })
    observed('session with --mcp-config of the 401 server, no login', before.mcp)
    check('the fixture 401 server shows as needs-auth in a session', before.mcp.some((m) => m.name === 'fx-oauth' && m.status === 'needs-auth'))

    // (c) registered in the account's .claude.json with `claude mcp add-json --scope user` (the spec's fallback route).
    const added = await claude(['mcp', 'add-json', 'fx-oauth', JSON.stringify({ type: 'http', url: `${base}/mcp` }), '--scope', 'user'], { cwd })
    observed('add-json --scope user (no env, no headers)', { code: added.code, stdout: scrub(added.stdout) })
    const piped = await claude(['mcp', 'login', 'fx-oauth', '--no-browser'], { cwd })
    observed('login over pipes (no TTY), --no-browser', { code: piped.code, stdout: scrub(piped.stdout).slice(0, 200), stderr: scrub(piped.stderr).slice(0, 300) })
    check('login needs a TTY: over pipes it refuses ("stdin isn\'t a terminal"), also with --no-browser', piped.code !== 0 && /isn't a terminal/.test(piped.stderr + piped.stdout))

    // (d) with a pty. The hits of the whole of P-3 are kept: once the client is stored, a later login reuses it and does not register again.
    // With the stub `security` the login is deterministic; the retry only covers a genuinely failed attempt (and `--real-home`).
    let pty = await loginThroughPty(cwd)
    let attempts = 1
    while (!pty.finished && attempts < 3 && pty.authParams.length > 0) {
      attempts++
      pty = await loginThroughPty(cwd)
    }
    observed('login attempts until it finished (or 3)', attempts)
    observed('login through a pty: authorization URL parameter names', pty.authParams)
    observed('login through a pty: how it ended', pty.summary)
    observed('fixture hits during the login (method path)', hits.map((h) => `${h.method} ${h.path}`))
    observed('fixture hits during all of P-3 (method path)', hits.map((h) => `${h.method} ${h.path}`))
    check('P-3 discovers the OAuth metadata and registers a client against the fixture (at any step of P-3)', hits.some((h) => h.path.startsWith('/.well-known/')) && hits.some((h) => h.path === '/register') && pty.authParams.length > 0)
    if (!realHome) {
      check('the secure storage went through the stub `security` (the CLI resolves it through PATH, the real keychain was not called by a PATH lookup)', stubCalls() > 0, `${stubCalls()} calls, sub-commands: ${[...new Set(readFileSync(stubLog, 'utf8').split('\n').filter(Boolean))].join(', ')}`)
      check('the login finished on the first try (deterministic with the stub)', pty.finished && attempts === 1)
      const credFile = join(cfg, '.credentials.json')
      check('the CLI fell back to <config dir>/.credentials.json with mode 0600', existsSync(credFile) && (statSync(credFile).mode & 0o777) === 0o600)
    }
    const finished = pty.finished
    observed('login finished and the token was stored', finished)
    const after = await observeSession('P-3 after login', join(work, 'p3-after'), { env: sessionEnv(true), settingSources: ['project', 'local'], extraArgs: { 'mcp-config': mcpConfigFile } })
    observed('session with --mcp-config of the same config AFTER the login attempt', after.mcp)
    if (finished) check('tokens from the login apply when the same config arrives through --mcp-config (connected)', after.mcp.some((m) => m.name === 'fx-oauth' && m.status === 'connected'))
    else console.log(`NOTE  the login did not finish in ${attempts} tries${realHome ? ' with the real keychain' : ''}, so "tokens apply through --mcp-config" is not answered by this run.`)
    if (finished) {
      const without = await observeSession('P-3 no --mcp-config', join(work, 'p3-without'), { env: sessionEnv(true), settingSources: ['project', 'local'] })
      observed('session WITHOUT --mcp-config after the login (the server is in the account .claude.json)', without.mcp)
      check('the server in the account .claude.json is not loaded by a session on its own (so `connected` above came through --mcp-config)', !without.mcp.some((m) => m.name === 'fx-oauth'))
    }
    observed('files in the config dir after the login attempt', filesIn(cfg).filter((f) => !f.startsWith('plugins/')))
  } finally {
    server.close()
  }

  const outsideAll = changedFiles(outsideBefore, snapshotOutside())
  observed('all files written outside the config dir by the whole probe (scratch HOME, TMPDIR, cwd of sessions; the cwds are written on purpose)', shortList(outsideAll.filter((f) => !f.startsWith(work))))
  const realAfter = hashReal()
  check('~/.claude/settings.json, ~/.claude.json and ~/.claude/plugins/installed_plugins.json are unchanged', realAfter.every((h, i) => h === realBefore[i]))
}

function tryParse(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/**
 * Runs `claude mcp login fx-oauth --no-browser` in a pty (python3's `pty`, a helper written into the scratch folder) and
 * pastes the redirect with the fixture's code once the authorization URL appears. Returns only structure.
 */
async function loginThroughPty(cwd: string): Promise<{ authParams: string[]; summary: string; finished: boolean }> {
  const helper = join(root, 'ptyrun.py')
  write(
    helper,
    [
      'import os, pty, sys, select, time, re, signal, json',
      'from urllib.parse import urlparse, parse_qs',
      'cwd, binp, envjson, *args = sys.argv[1:]',
      'env = json.loads(envjson)',
      'pid, fd = pty.fork()',
      'if pid == 0:',
      '    os.chdir(cwd)',
      '    os.execve(binp, [binp] + args, env)',
      "buf = b''",
      'sent = False',
      'params = []',
      'end = time.time() + 30',
      'code = None',
      'while time.time() < end:',
      '    r, _, _ = select.select([fd], [], [], 0.5)',
      '    if r:',
      '        try:',
      '            d = os.read(fd, 4096)',
      '        except OSError:',
      '            d = b""',
      '        if not d:',
      '            _, st = os.waitpid(pid, 0)',
      '            code = os.waitstatus_to_exitcode(st)',
      '            break',
      '        buf += d',
      "        text = buf.decode('utf8', 'replace').replace('\\r', '').replace('\\n', '')",
      "        m = re.search(r'https?://127\\.0\\.0\\.1:\\d+/authorize\\?[^\\s\\x1b]+', text)",
      '        if m and not sent:',
      '            sent = True',
      '            q = parse_qs(urlparse(m.group(0)).query)',
      '            params = sorted(q.keys())',
      "            redirect = q['redirect_uri'][0]",
      "            state = q['state'][0]",
      '            time.sleep(3)',
      "            os.write(fd, (redirect + '?code=fx-code&state=' + state + '\\r').encode())",
      'if code is None:',
      '    os.kill(pid, signal.SIGKILL)',
      "text = re.sub(r'\\x1b\\[[0-9;?]*[A-Za-z]|\\x1b\\][^\\x07\\x1b]*(\\x07|\\x1b\\\\\\\\)?', '', buf.decode('utf8', 'replace')).replace('\\r', '')",
      "text = re.sub(r'state=[^&\\s]+', 'state=...', text)",
      "print(json.dumps({'params': params, 'code': code, 'tail': text[-700:]}))"
    ].join('\n')
  )
  const py = await new Promise<{ stdout: string; error?: string }>((done) => {
    const child = spawn('python3', ['-I', helper, cwd, bin, JSON.stringify(sessionEnv(true)), 'mcp', 'login', 'fx-oauth', '--no-browser'], { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    child.stdout.on('data', (d) => (out += String(d)))
    child.on('error', (e) => done({ stdout: '', error: e.message }))
    child.on('close', () => done({ stdout: out }))
  })
  if (py.error) return { authParams: [], summary: `python3 not available (${py.error})`, finished: false }
  const parsed = tryParse(py.stdout.trim().split('\n').pop() ?? '') as { params?: string[]; code?: number | null; tail?: string } | undefined
  if (!parsed) return { authParams: [], summary: 'no result from the pty helper', finished: false }
  const tail = scrub(parsed.tail ?? '')
  const finished = parsed.code === 0 && !/Couldn't complete/.test(tail)
  return { authParams: parsed.params ?? [], summary: `exit ${String(parsed.code)}; tail: ${tail.slice(-380)}`, finished }
}

try {
  await run()
} finally {
  console.log(failed ? '\nRESULT: FAIL' : '\nRESULT: PASS')
  if (realHome) {
    const item = `Claude Code-credentials-${createHash('sha256').update(cfg.normalize('NFC')).digest('hex').slice(0, 8)}`
    console.log(`NOTE  --real-home was used: the P-3 login may have left ONE keychain item for the scratch config dir ${cfg}: service "${item}" (account = your user name; the name is derived from the CLI's secure-storage code: "Claude Code-credentials-" plus the first 8 hex of sha256 of the config dir).`)
    console.log('NOTE  Remove only that exact item in Keychain Access. NEVER delete an item named "Claude Code-credentials" without a suffix: that is your real login.')
  }
}
process.exit(failed ? 1 : 0)

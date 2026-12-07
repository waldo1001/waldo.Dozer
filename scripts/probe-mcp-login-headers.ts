/**
 * Slice 154a probes (docs/slices/154-mcp-login-headers.md): does an MCP login apply to a session when the server has headers,
 * and does the block of `loginCommandBlock` make it so?
 *
 * Fixtures and a scratch folder only: an OAuth `http` MCP server on 127.0.0.1 (no network beyond it), a scratch HOME, a scratch
 * TMPDIR and scratch config dirs. Never a real account, never `~/.claude`, never `~/.claunes`, never the real keychain: a STUB
 * `security` (exit 44, "item not found") is first on PATH, so the CLI falls back to a plaintext `<config dir>/.credentials.json`.
 * A stub `open` records the URL the login tries to open in a browser (so no browser opens). A wrapper `claude` on PATH runs the
 * bundled CLI, so the block runs as typed. Every CLI run uses `buildSessionEnv()` (it scrubs `CLAUDE_CODE_*`; a child of a Claude
 * Code session would otherwise refuse `add-json -`). No prompt is ever sent to a model.
 *
 *   node_modules/.bin/rolldown scripts/probe-mcp-login-headers.ts --platform node --format esm \
 *     --external @anthropic-ai/claude-agent-sdk --file out/probe/mcp-login-headers.mjs
 *   node out/probe/mcp-login-headers.mjs <scratch> [--port 9400] [--callback-port 9401]       (from the repo root)
 *
 * Steps (each prints OBSERVED facts and PASS/FAIL checks; exits 1 when a check fails):
 *   H-1  the fixture: protected-resource metadata names authorization server `/t/<TenantId>` when the request carries `TenantId`, else
 *        `/common`; tokens are `fx-<issuer>`; `/mcp` takes a bearer only when its issuer matches the request's `TenantId`
 *   H-2  the bug: `add-json` (stdin) of `{type,url,oauth}` WITHOUT headers, login in a pty, then a session whose config has
 *        `headers: {TenantId}`: PASS when `needs-auth`
 *   H-3  the block (`loginCommandBlock`) for the config with headers, run through `/bin/zsh -f -i` in a pty (a paste), the login finished
 *        with the pasted redirect URL; then a session with exactly that config: PASS when `connected`
 *   H-4  a session with the same headers in another key order: OBSERVED
 *   H-5  `<config dir>/mcp-needs-auth-cache.json` after H-2 and after H-3, and whether a fresh session connects without Reconnect: OBSERVED
 *   H-6  a header value `a$HOME'b` survives the heredoc: PASS when `.claude.json` holds it literally
 *
 * Never prints a token. The fixture's own dummy values (`fx-...`) are not secrets.
 */
import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createServer, type Server, type ServerResponse } from 'node:http'
import { homedir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { query, type Options } from '@anthropic-ai/claude-agent-sdk'
import { loginCommandBlock } from '../src/main/mcp/loginCommands'
import { buildSessionEnv } from '../src/main/profiles/env'

// ---------- arguments and refusals ----------
const argv = process.argv.slice(2)
const option = (name: string, fallback: string): string => {
  const i = argv.indexOf(name)
  return i >= 0 && argv[i + 1] ? (argv[i + 1] as string) : fallback
}
const positional = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--port' && argv[i - 1] !== '--callback-port')
if (positional.length !== 1) throw new Error('usage: probe-mcp-login-headers <scratch> [--port 9400] [--callback-port 9401]')
const root = resolve(positional[0] as string)
const port = Number(option('--port', '9400'))
const callbackPort = Number(option('--callback-port', '9401'))
const REAL_DIRS = [join(homedir(), '.claude'), join(homedir(), '.claunes'), join(homedir(), '.clauth')]
for (const real of REAL_DIRS) {
  if (root === real || root.startsWith(real + sep) || real.startsWith(root + sep)) throw new Error(`refusing ${root}: it overlaps ${real}`)
}
if (existsSync(root) && readdirSync(root).length > 0) throw new Error(`refusing ${root}: not empty (give a new or empty folder)`)

const home = join(root, 'home')
const stubs = join(root, 'stubs')
const tmp = join(root, 'tmp')
const work = join(root, 'work')
const cfgMain = join(root, 'cfg-main') // H-2, H-3, H-4, H-5: the account's config dir
const cfgQuote = join(root, 'cfg-quote') // H-6
for (const d of [home, tmp, stubs, work, cfgMain, cfgQuote]) mkdirSync(d, { recursive: true })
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
const sha = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex')
const realFiles = [join(homedir(), '.claude', 'settings.json'), join(homedir(), '.claude.json')]
const hashReal = (): string[] => realFiles.map((f) => (existsSync(f) ? sha(f) : 'absent'))
const realBefore = hashReal()
const readJsonFile = (path: string): unknown => (existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as unknown) : undefined)

// ---------- stubs: security (exit 44), open (records the URL), claude (the bundled CLI) ----------
const stubLog = join(stubs, 'security-calls.log')
const openLog = join(stubs, 'open-calls.log')
writeFileSync(join(stubs, 'security'), `#!/bin/sh\necho "$1" >> '${stubLog}'\nexit 44\n`, { mode: 0o755 })
writeFileSync(join(stubs, 'open'), `#!/bin/sh\necho "$1" >> '${openLog}'\nexit 0\n`, { mode: 0o755 })
writeFileSync(join(stubs, 'claude'), `#!/bin/sh\nexec '${bin}' "$@"\n`, { mode: 0o755 })
const baseEnv = { HOME: home, PATH: `${stubs}:/usr/bin:/bin:/opt/homebrew/bin`, TMPDIR: tmp, TERM: 'xterm' }
const sessionEnv = (configDir: string): Record<string, string> => buildSessionEnv({ base: baseEnv, configDir, appBundlePath: join(root, 'Probe.app') })

interface Ran {
  code: number | null
  stdout: string
  stderr: string
}
function claude(configDir: string, args: string[], stdin?: string): Promise<Ran> {
  return new Promise((done) => {
    const child = execFile(bin, args, { env: sessionEnv(configDir), cwd: work, timeout: 60_000, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      const code = error && 'code' in error && typeof error.code === 'number' ? error.code : error ? null : 0
      done({ code, stdout: String(stdout), stderr: String(stderr) })
    })
    if (stdin !== undefined) child.stdin?.end(stdin)
    else child.stdin?.end()
  })
}

// ---------- H-1: the OAuth fixture with tenants ----------
const base = `http://127.0.0.1:${port}`
const hits: { method: string; path: string; tenant: string | null }[] = []
const reply = (res: ServerResponse, code: number, body: unknown, headers: Record<string, string> = {}): void => {
  res.writeHead(code, { 'content-type': 'application/json', ...headers })
  res.end(JSON.stringify(body))
}
const issuerName = (tenant: string | null): string => (tenant ? tenant : 'common')
const issuerPath = (tenant: string | null): string => (tenant ? `/t/${tenant}` : '/common')
function startFixture(): Promise<Server> {
  const server = createServer((req, res) => {
    let data = ''
    req.on('data', (c) => (data += String(c)))
    req.on('end', () => {
      const path = (req.url ?? '').split('?')[0] ?? ''
      const tenantHeader = req.headers['tenantid']
      const tenant = typeof tenantHeader === 'string' && tenantHeader ? tenantHeader : null
      hits.push({ method: req.method ?? '', path, tenant })
      if (path.startsWith('/.well-known/oauth-protected-resource')) return reply(res, 200, { resource: `${base}/mcp`, authorization_servers: [`${base}${issuerPath(tenant)}`] })
      const wellKnown = /\/\.well-known\/(oauth-authorization-server|openid-configuration)/.exec(path)
      if (wellKnown) {
        // RFC 8414 puts the issuer path after the well-known segment; OIDC discovery puts it before.
        const after = path.slice(wellKnown.index + wellKnown[0].length)
        const before = path.slice(0, wellKnown.index)
        const issuer = after && after !== '/' ? after : before || '/common'
        return reply(res, 200, {
          issuer: `${base}${issuer}`,
          authorization_endpoint: `${base}${issuer}/authorize`,
          token_endpoint: `${base}${issuer}/token`,
          registration_endpoint: `${base}${issuer}/register`,
          response_types_supported: ['code'],
          grant_types_supported: ['authorization_code', 'refresh_token'],
          code_challenge_methods_supported: ['S256'],
          token_endpoint_auth_methods_supported: ['none']
        })
      }
      const endpoint = /^(\/t\/[^/]+|\/common)\/(register|token)$/.exec(path)
      if (endpoint?.[2] === 'register') {
        const body = JSON.parse(data || '{}') as { redirect_uris?: string[] }
        return reply(res, 201, { client_id: 'fx-client', redirect_uris: body.redirect_uris, token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] })
      }
      if (endpoint?.[2] === 'token') {
        const name = (endpoint[1] as string).replace(/^\/t\//, '').replace(/^\/common$/, 'common')
        return reply(res, 200, { access_token: `fx-${name}`, token_type: 'Bearer', expires_in: 3600, refresh_token: `fx-refresh-${name}` })
      }
      if (path === '/mcp') {
        const ok = req.headers.authorization === `Bearer fx-${issuerName(tenant)}`
        if (!ok) return reply(res, 401, { error: 'unauthorized' }, { 'www-authenticate': `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"` })
        if (req.method !== 'POST') {
          res.writeHead(405)
          return void res.end()
        }
        const msg = JSON.parse(data || '{}') as { id?: number; method?: string; params?: { protocolVersion?: string } }
        if (msg.id === undefined) {
          res.writeHead(202)
          return void res.end()
        }
        if (msg.method === 'initialize') return reply(res, 200, { jsonrpc: '2.0', id: msg.id, result: { protocolVersion: msg.params?.protocolVersion ?? '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'fx-tenant', version: '1' } } })
        if (msg.method === 'tools/list') return reply(res, 200, { jsonrpc: '2.0', id: msg.id, result: { tools: [] } })
        return reply(res, 200, { jsonrpc: '2.0', id: msg.id, result: {} })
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
const NAME = 'fx-bc'
const serverConfig = (headers?: Record<string, string>): Record<string, unknown> => ({
  type: 'http',
  url: `${base}/mcp`,
  ...(headers ? { headers } : {}),
  oauth: { clientId: 'fx-client', callbackPort }
})
const HEADERS = { TenantId: 't1', EnvironmentName: 'Sandbox', Company: 'CRONUS', ConfigurationName: 'Default' }
const HEADERS_REORDERED = { Company: 'CRONUS', ConfigurationName: 'Default', EnvironmentName: 'Sandbox', TenantId: 't1' }

let sessionNo = 0
async function mcpState(configDir: string, config: Record<string, unknown>): Promise<string> {
  const file = join(work, `mcp-${++sessionNo}.json`)
  writeFileSync(file, JSON.stringify({ mcpServers: { [NAME]: config } }))
  const cwd = join(work, `session-${sessionNo}`)
  mkdirSync(cwd, { recursive: true })
  const q = query({ prompt: (async function* () { await new Promise(() => {}) })(), options: { cwd, pathToClaudeCodeExecutable: bin, env: sessionEnv(configDir), settingSources: ['project', 'local'], extraArgs: { 'mcp-config': file } } })
  try {
    const timeout = <T>(p: Promise<T>): Promise<T> => Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout after 45 s')), 45_000))])
    await timeout(q.initializationResult())
    let status = 'absent'
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 1000))
      const list = await timeout(q.mcpServerStatus()).then((l) => l.map((m) => ({ name: m.name, status: m.status })), () => [])
      status = list.find((m) => m.name === NAME)?.status ?? 'absent'
      if (i >= 2 && status !== 'pending') break
    }
    return status
  } catch (error) {
    return `error: ${error instanceof Error ? error.message : String(error)}`
  } finally {
    q.close()
  }
}

// ---------- a terminal: zsh -f -i in a pty, the block pasted, the redirect pasted ----------
interface Terminal {
  authUrl: string | null
  issuer: string | null
  finished: boolean
  exit: number | null
  tail: string
}
async function pasteBlock(configDir: string, block: string): Promise<Terminal> {
  const helper = join(root, 'ptyzsh.py')
  writeFileSync(
    helper,
    [
      'import os, pty, sys, select, time, re, signal, json',
      'from urllib.parse import urlparse, parse_qs',
      'cwd, envjson, blockfile, openlog = sys.argv[1:5]',
      'env = json.loads(envjson)',
      'block = open(blockfile).read()',
      'pid, fd = pty.fork()',
      'if pid == 0:',
      '    os.chdir(cwd)',
      "    os.execve('/bin/zsh', ['/bin/zsh', '-f', '-i'], env)",
      "buf = b''",
      "READY = '@@READY@@ '",
      'def text():',
      "    return buf.decode('utf8', 'replace').replace('\\r', '')",
      'def pump(seconds):',
      '    global buf',
      '    end = time.time() + seconds',
      '    while time.time() < end:',
      '        r, _, _ = select.select([fd], [], [], 0.2)',
      '        if r:',
      '            try:',
      '                d = os.read(fd, 4096)',
      '            except OSError:',
      '                return False',
      '            if not d:',
      '                return False',
      '            buf += d',
      '    return True',
      "os.write(fd, ('PROMPT=\"' + READY + '\"\\n').encode())",
      'pump(2)',
      "start = len(buf)",
      "os.write(fd, b'\\x1b[200~' + block.encode() + b'\\x1b[201~')",
      'pump(1)',
      "os.write(fd, b'\\r')",  // a paste of several lines fills the buffer of zsh (bracketed paste); Enter runs it as one command
      'auth = None',
      'sent_at = None',
      'deadline = time.time() + 60',
      'while time.time() < deadline:',
      '    pump(0.5)',
      '    t = text()',
      "    if auth is None:",
      "        m = re.search(r'https?://127\\.0\\.0\\.1:\\d+/[^\\s\\x1b]*authorize\\?[^\\s\\x1b]+', t.replace('\\n', ''))",
      '        if not m and os.path.exists(openlog):',
      "            lines = [l.strip() for l in open(openlog).read().split('\\n') if l.strip()]",
      "            m = re.match(r'(.*)', lines[-1]) if lines else None",
      '        if m:',
      '            auth = m.group(0)',
      '            q = parse_qs(urlparse(auth).query)',
      "            redirect = q['redirect_uri'][0]",
      "            state = q['state'][0]",
      '            time.sleep(2)',
      "            os.write(fd, (redirect + '?code=fx-code&state=' + state + '\\r').encode())",
      '            sent_at = len(buf)',
      '    elif sent_at is not None and READY in buf[sent_at:].decode("utf8", "replace"):',
      '        break',
      "pump(1)",
      "os.write(fd, b'print -r -- @@EXIT:$?@@\\n')",
      'pump(2)',
      "code = None",
      "m = re.search(r'@@EXIT:(\\d+)@@', text()[len(text()) - 400:])",
      'if m: code = int(m.group(1))',
      "os.write(fd, b'exit\\n')",
      'pump(1)',
      'try:',
      '    os.kill(pid, signal.SIGKILL)',
      'except OSError:',
      '    pass',
      "t = re.sub(r'\\x1b\\[[0-9;?]*[A-Za-z]|\\x1b\\][^\\x07\\x1b]*(\\x07|\\x1b\\\\\\\\)?', '', text())",
      "t = re.sub(r'state=[^&\\s]+', 'state=...', t)",
      "print(json.dumps({'auth': auth, 'sent': sent_at is not None, 'code': code, 'tail': t[-900:]}))"
    ].join('\n')
  )
  writeFileSync(openLog, '') // the stub `open` records the URL of this login only
  const blockFile = join(root, 'block.txt')
  writeFileSync(blockFile, block)
  const py = await new Promise<{ stdout: string; error?: string }>((done) => {
    const child = spawn('python3', ['-I', helper, work, JSON.stringify(sessionEnv(configDir)), blockFile, openLog], { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    child.stdout.on('data', (d) => (out += String(d)))
    child.on('error', (e) => done({ stdout: '', error: e.message }))
    child.on('close', () => done({ stdout: out }))
  })
  if (py.error) return { authUrl: null, issuer: null, finished: false, exit: null, tail: `python3 not available (${py.error})` }
  let parsed: { auth?: string | null; sent?: boolean; code?: number | null; tail?: string } | undefined
  try {
    parsed = JSON.parse(py.stdout.trim().split('\n').pop() ?? '') as typeof parsed
  } catch {
    parsed = undefined
  }
  if (!parsed) return { authUrl: null, issuer: null, finished: false, exit: null, tail: 'no result from the pty helper' }
  const authUrl = parsed.auth ?? null
  const issuer = authUrl ? new URL(authUrl).pathname.replace(/\/authorize$/, '') : null
  const tail = scrub(parsed.tail ?? '')
  return { authUrl: authUrl ? authUrl.replace(/state=[^&]+/, 'state=...') : null, issuer, finished: parsed.sent === true && parsed.code === 0 && !/Couldn't complete/.test(tail), exit: parsed.code ?? null, tail }
}

const heredoc = (dir: string, config: Record<string, unknown>): string => loginCommandBlock(dir, NAME, config, 'darwin').text
/** The block of today's hint: `add-json` with only type and url, no headers, then the login. */
const buggyBlock = (dir: string): string => heredoc(dir, { type: 'http', url: `${base}/mcp`, oauth: { clientId: 'fx-client', callbackPort } })

const run = async (): Promise<void> => {
  heading('H-1: the fixture')
  const server = await startFixture()
  try {
    const plain = await fetch(`${base}/.well-known/oauth-protected-resource`).then((r) => r.json() as Promise<{ authorization_servers: string[] }>)
    const tenant = await fetch(`${base}/.well-known/oauth-protected-resource`, { headers: { TenantId: 't1' } }).then((r) => r.json() as Promise<{ authorization_servers: string[] }>)
    observed('authorization server without / with TenantId', { plain: plain.authorization_servers, tenant: tenant.authorization_servers })
    check('H-1 the authorization server follows the TenantId header', plain.authorization_servers[0] === `${base}/common` && tenant.authorization_servers[0] === `${base}/t/t1`)
    const noBearer = await fetch(`${base}/mcp`, { method: 'POST', headers: { TenantId: 't1' }, body: '{}' })
    const wrong = await fetch(`${base}/mcp`, { method: 'POST', headers: { TenantId: 't1', authorization: 'Bearer fx-common' }, body: '{"id":1,"method":"initialize"}' })
    const right = await fetch(`${base}/mcp`, { method: 'POST', headers: { TenantId: 't1', authorization: 'Bearer fx-t1' }, body: '{"id":1,"method":"initialize"}' })
    check('H-1 /mcp takes only the bearer of the request\'s tenant', noBearer.status === 401 && wrong.status === 401 && right.status === 200, `${noBearer.status} ${wrong.status} ${right.status}`)
    hits.length = 0

    // ----- H-2: the bug -----
    heading('H-2: add-json without headers, login, then a session with headers')
    const h2 = await pasteBlock(cfgMain, buggyBlock(cfgMain))
    observed('H-2 login: authorization URL (state hidden)', h2.authUrl ?? 'none')
    observed('H-2 login: issuer of the authorization URL', h2.issuer ?? 'none')
    observed('H-2 login: how it ended', { finished: h2.finished, exit: h2.exit, tail: h2.tail.slice(-300) })
    check('H-2 the login without headers finished against /common', h2.finished && h2.issuer === '/common')
    // The control goes first: a needs-auth answer is cached BY NAME (mcp-needs-auth-cache.json), so a session that answers needs-auth
    // first would make the next session of the same name answer needs-auth without trying.
    const noHeaders = await mcpState(cfgMain, serverConfig())
    observed('H-2 control: a session WITHOUT headers after the same login', noHeaders)
    check('H-2 control: the login applies to the config without headers (connected)', noHeaders === 'connected')
    const bug = await mcpState(cfgMain, serverConfig(HEADERS))
    observed('H-2 session with headers after a login without headers', bug)
    check('H-2 that session is needs-auth (the bug)', bug === 'needs-auth')
    const cacheH2 = readJsonFile(join(cfgMain, 'mcp-needs-auth-cache.json'))
    observed('H-5 mcp-needs-auth-cache.json after the H-2 sessions', cacheH2 === undefined ? 'absent' : cacheH2)

    // ----- H-3: the block -----
    heading('H-3: the block for the config with headers (pasted into zsh in a pty)')
    const block = heredoc(cfgMain, serverConfig(HEADERS))
    observed('H-3 block (the config has no real secret)', block)
    const h3 = await pasteBlock(cfgMain, block)
    observed('H-3 login: authorization URL (state hidden)', h3.authUrl ?? 'none')
    observed('H-3 login: how it ended', { finished: h3.finished, exit: h3.exit, tail: h3.tail.slice(-300) })
    check('H-3 the login with the block finished against /t/t1 (the tenant of the header)', h3.finished && h3.issuer === '/t/t1', `issuer ${h3.issuer ?? 'none'}`)
    const registered = readJsonFile(join(cfgMain, '.claude.json'))
    const stored = isObject(registered) && isObject(registered['mcpServers']) ? registered['mcpServers'][NAME] : undefined
    observed('H-3 registration in .claude.json', stored ?? 'absent')
    check('H-3 the registration is the session\'s config as given (key order included)', JSON.stringify(stored) === JSON.stringify(serverConfig(HEADERS)))
    const cacheAfterLogin = readJsonFile(join(cfgMain, 'mcp-needs-auth-cache.json'))
    observed('H-5 mcp-needs-auth-cache.json right after the H-3 login, before any session', cacheAfterLogin === undefined ? 'absent' : cacheAfterLogin)
    const connected = await mcpState(cfgMain, serverConfig(HEADERS))
    observed('H-3 session with exactly that config after the block (a fresh session, no Reconnect)', connected)
    check('H-3 that session is connected', connected === 'connected')
    observed('H-5 mcp-needs-auth-cache.json after that session', readJsonFile(join(cfgMain, 'mcp-needs-auth-cache.json')) ?? 'absent')

    heading('H-4: the same headers in another key order (after the connected session)')
    const reordered = await mcpState(cfgMain, serverConfig(HEADERS_REORDERED))
    observed('H-4 session with the headers in another key order', reordered)
    observed('H-5 mcp-needs-auth-cache.json after the H-4 session', readJsonFile(join(cfgMain, 'mcp-needs-auth-cache.json')) ?? 'absent')
    const again = await mcpState(cfgMain, serverConfig(HEADERS))
    observed('H-5 the original config again after the H-4 session (does a cached needs-auth of the name block it?)', again)
    observed('H-5 fixture hits of the whole run (method path tenant), first 40', hits.slice(0, 40).map((h) => `${h.method} ${h.path} ${h.tenant ?? '-'}`))
    observed('files in the config dir (top level)', readdirSync(cfgMain).sort())
  } finally {
    server.close()
  }

  // ----- H-6 -----
  heading('H-6: a header value with $ and \' survives the heredoc')
  const nasty = { TenantId: 't1', Note: "a$HOME'b" }
  const quoteBlock = heredoc(cfgQuote, { type: 'http', url: `${base}/mcp`, headers: nasty })
  const firstTwo = quoteBlock.split('\n').slice(0, 4).join('\n') + '\n' // remove, add-json, JSON line, terminator: no login
  await new Promise<void>((done) => {
    const child = spawn('/bin/zsh', ['-f'], { env: sessionEnv(cfgQuote), cwd: work, stdio: ['pipe', 'ignore', 'ignore'] })
    child.on('close', () => done())
    child.stdin.end(firstTwo)
  })
  const quoted = readJsonFile(join(cfgQuote, '.claude.json'))
  const quotedHeaders = isObject(quoted) && isObject(quoted['mcpServers']) && isObject(quoted['mcpServers'][NAME]) ? (quoted['mcpServers'][NAME] as Record<string, unknown>)['headers'] : undefined
  observed('H-6 headers in .claude.json', quotedHeaders ?? 'absent')
  check('H-6 the value arrived literally', isObject(quotedHeaders) && quotedHeaders['Note'] === "a$HOME'b")

  check('~/.claude/settings.json and ~/.claude.json are unchanged', hashReal().every((h, i) => h === realBefore[i]))
  const calls = existsSync(stubLog) ? readFileSync(stubLog, 'utf8').split('\n').filter(Boolean) : []
  observed('stub security sub-commands called', [...new Set(calls)])
  void dirname
}

try {
  await run()
} finally {
  console.log(failed ? '\nRESULT: FAIL' : '\nRESULT: PASS')
}
process.exit(failed ? 1 : 0)

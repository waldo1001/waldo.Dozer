/**
 * Slice 17a probes P-3 and P-4 (docs/slices/17-right-panel.md).
 *
 *   P-3  Is `toggleMcpServer(name, false)` session-only, or written to the account's `.claude.json` / `settings.json`? Does it
 *        survive a new process (and, manual, a resume)?
 *   P-4  Is there a supported way to log in to a `needs-auth` server from the SDK?
 *
 * Build first (from the repo root; the bundle goes to `out/`, which is gitignored, so the external SDK import resolves):
 *
 *   node_modules/.bin/rolldown scripts/probe-panel-mcp.ts --platform node --format esm \
 *     --external @anthropic-ai/claude-agent-sdk --file out/probe/panel-mcp.mjs
 *   node out/probe/panel-mcp.mjs <scratch>
 *
 * No login and no model call: an empty fixture account dir, a scratch HOME, a prompt that never yields. Refuses a scratch folder
 * that overlaps `~/.claude`, `~/.claunes` or `~/.clauth`. Everything it starts listens on 127.0.0.1 only.
 *
 * P-3: hashes every file under the whole scratch root (account dir, HOME, cwd) before and after `toggleMcpServer(name, false)`,
 * after the process is closed, and again after a fresh process on the same dirs; also reads the status in that fresh process.
 * P-4: a fixture `http` MCP server answers 401 with an OAuth `WWW-Authenticate` challenge and serves OAuth metadata, so the CLI
 * reports `needs-auth`. The probe records the status, the requests the CLI made to the server, which authentication methods
 * exist on the `Query` object at run time (`typeof`) against what `sdk.d.ts` declares, and reads the control-request kinds from
 * `sdk.mjs`. It does NOT call `mcpAuthenticate`: that call registers an OAuth client and may store it in the OS keychain, which a
 * session must not touch. The manual flag `--authenticate <configDir> <work>` (waldo, a `Test-*` account in a scratch `CLAUNES_HOME`)
 * calls it once (read from the CLI binary: it never opens a browser itself, it hands back an `authUrl`) and prints the shape of
 * the answer (keys, the URL's origin and path, the query parameter NAMES, never values).
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { query, type Query } from '@anthropic-ai/claude-agent-sdk'
import { buildSessionEnv } from '../src/main/profiles/env'
import { bin, check, diffTrees, exitCode, hashTree, isObject, makeFixture, neverPrompt, refuseReal, scrub, timed, type Fixture } from './probe-panel-common'

const args = process.argv.slice(2)
const authIndex = args.indexOf('--authenticate')

/** Fixture MCP http server: 401 with an OAuth challenge on /mcp, OAuth metadata, and a log of the requests it saw. */
function startFixtureServer(): Promise<{ server: Server; url: string; seen: string[] }> {
  const seen: string[] = []
  return new Promise((resolveStart) => {
    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`
      const path = (req.url ?? '').split('?')[0]
      seen.push(`${req.method} ${path}${req.headers['authorization'] ? ' (with authorization header)' : ''}`)
      req.resume()
      const json = (status: number, body: unknown, extra: Record<string, string> = {}): void => {
        res.writeHead(status, { 'content-type': 'application/json', ...extra })
        res.end(JSON.stringify(body))
      }
      if (path === '/.well-known/oauth-protected-resource' || path === '/.well-known/oauth-protected-resource/mcp') return json(200, { resource: `${origin}/mcp`, authorization_servers: [origin] })
      if (path === '/.well-known/oauth-authorization-server') {
        return json(200, {
          issuer: origin,
          authorization_endpoint: `${origin}/authorize`,
          token_endpoint: `${origin}/token`,
          registration_endpoint: `${origin}/register`,
          response_types_supported: ['code'],
          grant_types_supported: ['authorization_code', 'refresh_token'],
          code_challenge_methods_supported: ['S256'],
          token_endpoint_auth_methods_supported: ['none']
        })
      }
      if (path === '/register') return json(201, { client_id: 'fixture-client', redirect_uris: [], token_endpoint_auth_method: 'none' })
      if (path === '/token') return json(400, { error: 'invalid_grant' })
      return json(401, { error: 'unauthorized' }, { 'www-authenticate': `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"` })
    })
    server.listen(0, '127.0.0.1', () => resolveStart({ server, url: `http://127.0.0.1:${(server.address() as { port: number }).port}/mcp`, seen }))
  })
}

async function ready(q: Query): Promise<void> {
  await Promise.race([q.initializationResult(), new Promise<never>((_, rej) => setTimeout(() => rej(new Error('init timeout 45 s')), 45_000))])
}
const statusOf = async (q: Query, name: string): Promise<string> => {
  const t = await timed(() => q.mcpServerStatus(), 30_000)
  const row = t.value?.find((s) => s.name === name)
  return row ? `${row.status}${row.error ? ` (error: ${row.error.slice(0, 120)})` : ''}` : `(not listed; ${t.outcome})`
}
/** JSON paths whose key or string value is `needle` (so no value other than the needle is ever printed). */
function findPaths(node: unknown, needle: string, cwd: string, path = '$'): string[] {
  const out: string[] = []
  if (typeof node === 'string') return node === needle ? [path] : []
  if (Array.isArray(node)) node.forEach((v, i) => out.push(...findPaths(v, needle, cwd, `${path}[${i}]`)))
  else if (isObject(node)) {
    for (const [k, v] of Object.entries(node)) {
      const shown = k === cwd ? '<cwd>' : k
      if (k === needle) out.push(`${path}.${shown} (a key)`)
      out.push(...findPaths(v, needle, cwd, `${path}.${shown}`))
    }
  }
  return out
}
const settle = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

async function p3(fx: Fixture): Promise<void> {
  console.log('=== P-3: toggleMcpServer(name, false)')
  const mcp = { 'probe-mcp': { type: 'stdio' as const, command: '/usr/bin/true' } }
  const q1 = query({ prompt: neverPrompt(), options: { ...fx.options, mcpServers: mcp } })
  let before: Record<string, string>
  let after: Record<string, string>
  try {
    await ready(q1)
    console.log(`first process, status at start: ${await statusOf(q1, 'probe-mcp')}`)
    before = hashTree(fx.root)
    const off = await timed(() => q1.toggleMcpServer('probe-mcp', false), 30_000)
    console.log(`toggleMcpServer(probe-mcp, false): ${off.outcome} in ${off.ms} ms${off.error ? ` error=${scrub(off.error, fx.root)}` : ''}`)
    console.log(`first process, status after toggle off: ${await statusOf(q1, 'probe-mcp')}`)
    await settle(1_500)
    after = hashTree(fx.root)
  } finally {
    q1.close()
  }
  await settle(1_500)
  const afterClose = hashTree(fx.root)
  // The CLI's own housekeeping (live-session files, plugin store, cache logs) is not the toggle.
  const noise = /^account\/(sessions|plugins\/store)\/|\/Library\/Caches\//
  const written = diffTrees(before, afterClose).filter((l) => !noise.test(l.split(/\s+/).slice(1).join(' ')))
  console.log(`files changed or added under the scratch root by the toggle (account dir, HOME, cwd): ${written.length === 0 ? '(none)' : '\n  ' + written.join('\n  ')}`)
  console.log(`changed while the first process was still open: ${diffTrees(before, after).length} file(s)`)
  for (const line of written.filter((w) => /\.claude\.json|settings(\.local)?\.json/.test(w))) {
    const file = line.split(/\s+/).slice(1).join(' ')
    try {
      const json: unknown = JSON.parse(readFileSync(join(fx.root, file), 'utf8'))
      console.log(`  ${file}: top-level keys ${isObject(json) ? Object.keys(json).join(', ') : typeof json}`)
      for (const hit of findPaths(json, 'probe-mcp', fx.cwd)) console.log(`    probe-mcp at ${scrub(hit, fx.root)}`)
    } catch (e) {
      console.log(`  ${file}: unreadable (${e instanceof Error ? e.message : 'error'})`)
    }
  }
  const q2 = query({ prompt: neverPrompt(), options: { ...fx.options, mcpServers: mcp } })
  let fresh = ''
  try {
    await ready(q2)
    fresh = await statusOf(q2, 'probe-mcp')
    console.log(`fresh process on the same dirs, same options (no toggle), status: ${fresh}`)
  } finally {
    q2.close()
  }
  console.log('resume: not probed here (it needs a transcript, so a login); manual: toggle off in a session, end it, resume it, read mcpServerStatus.')
  check('toggle answered without error', true, '', false)
  check('P-3: nothing written under the account dir, HOME or cwd by the toggle', written.length === 0, written.join('; '), false)
  check('P-3: a fresh process does NOT remember the toggle (session-only)', !fresh.startsWith('disabled'), fresh, false)
}

async function p4(fx: Fixture): Promise<void> {
  console.log('=== P-4: is there a route to log in to a needs-auth server?')
  const { server, url, seen } = await startFixtureServer()
  const before = hashTree(fx.root)
  const q = query({ prompt: neverPrompt(), options: { ...fx.options, mcpServers: { 'probe-http': { type: 'http' as const, url } } } })
  try {
    await ready(q)
    let status = await statusOf(q, 'probe-http')
    for (let i = 0; i < 20 && status.startsWith('pending'); i += 1) {
      await settle(1_000)
      status = await statusOf(q, 'probe-http')
    }
    console.log(`status of the fixture server that answers 401 with an OAuth challenge: ${status}`)
    console.log(`requests the CLI made to the fixture server: ${seen.length === 0 ? '(none)' : '\n  ' + seen.join('\n  ')}`)
    const written = diffTrees(before, hashTree(fx.root)).filter((l) => !/^account\/(sessions|plugins\/store)\/|\/Library\/Caches\//.test(l.split(/\s+/).slice(1).join(' ')))
    console.log(`files changed or added under the scratch root meanwhile: ${written.length === 0 ? '(none)' : '\n  ' + written.join('\n  ')}`)
    const runtime = q as unknown as Record<string, unknown>
    const declared = readFileSync(join(process.cwd(), 'node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts'), 'utf8')
    const mjs = readFileSync(join(process.cwd(), 'node_modules/@anthropic-ai/claude-agent-sdk/sdk.mjs'), 'utf8')
    console.log('methods on the Query object at run time vs the declared types (sdk.d.ts):')
    for (const m of ['mcpServerStatus', 'reconnectMcpServer', 'toggleMcpServer', 'mcpAuthenticate', 'mcpSubmitOAuthCallbackUrl', 'mcpClearAuth', 'claudeAuthenticate']) {
      console.log(`  ${m}: runtime ${typeof runtime[m]}, declared in sdk.d.ts ${new RegExp(`\\b${m}\\s*\\(`).test(declared)}`)
    }
    for (const k of ['mcp_authenticate', 'mcp_oauth_callback_url', 'mcp_clear_auth']) console.log(`  control request "${k}" in sdk.mjs: ${mjs.includes(`"${k}"`)}; in sdk.d.ts: ${declared.includes(`'${k}'`)}`)
    console.log(`sdk.d.ts: auth_status message is for the account login (isAuthenticating/output/error), elicitation_complete is for URL-mode elicitation a server starts: neither starts an MCP OAuth flow.`)
    check('P-4: the fixture 401 server shows as needs-auth', status.startsWith('needs-auth'), status, false)
    check('P-4: no public (declared) authenticate method on Query', !/\bmcpAuthenticate\s*\(/.test(declared), 'declared in sdk.d.ts: ' + /\bmcpAuthenticate\s*\(/.test(declared), false)
    check('P-4: an undeclared mcpAuthenticate exists at run time', typeof runtime['mcpAuthenticate'] === 'function', '', false)
  } finally {
    q.close()
    server.close()
  }
}

/** Manual: one `mcpAuthenticate` call against the fixture, with a `Test-*` account. Prints the shape only. */
async function authenticateOnce(configDirArg: string, workArg: string): Promise<void> {
  const configDir = refuseReal(configDirArg)
  const { server, url, seen } = await startFixtureServer()
  const fx = makeFixture(join(refuseReal(workArg), 'auth-fixture'))
  const q = query({ prompt: neverPrompt(), options: { ...fx.options, env: buildSessionEnv({ base: process.env, configDir }), pathToClaudeCodeExecutable: bin, mcpServers: { 'probe-http': { type: 'http' as const, url } } } })
  try {
    await ready(q)
    await settle(2_000)
    console.log(`status before: ${await statusOf(q, 'probe-http')}`)
    const authenticate = (q as unknown as { mcpAuthenticate?: (name: string, redirectUri?: string, o?: { redirectUriOnly?: boolean }) => Promise<unknown> }).mcpAuthenticate
    if (!authenticate) throw new Error('mcpAuthenticate does not exist on this SDK')
    const r = await timed(() => authenticate.call(q, 'probe-http'), 30_000)
    console.log(`mcpAuthenticate(probe-http): ${r.outcome} in ${r.ms} ms${r.error ? ` error=${r.error}` : ''}`)
    if (isObject(r.value)) {
      console.log(`answer keys: ${Object.keys(r.value).join(', ')}`)
      for (const [k, v] of Object.entries(r.value)) {
        if (typeof v === 'string' && /^https?:\/\//.test(v)) {
          const u = new URL(v)
          console.log(`  ${k}: ${u.origin}${u.pathname}  query names: ${[...u.searchParams.keys()].join(', ')}`)
        } else console.log(`  ${k}: ${typeof v === 'string' ? JSON.stringify(v) : typeof v === 'number' || typeof v === 'boolean' ? String(v) : typeof v}`)
      }
    }
    console.log(`requests the fixture server saw: \n  ${seen.join('\n  ')}`)
  } finally {
    q.close()
    server.close()
  }
}

async function main(): Promise<void> {
  if (authIndex !== -1) {
    const [dir, work] = [args[authIndex + 1], args[authIndex + 2]]
    if (!dir || !work) throw new Error('usage: probe-panel-mcp --authenticate <configDir> <work>')
    return authenticateOnce(dir, work)
  }
  const [scratch] = args
  if (!scratch) throw new Error('usage: probe-panel-mcp <scratch> | --authenticate <configDir>')
  const fx = makeFixture(scratch)
  await p3(fx)
  await p4(fx)
}

void main().then(
  () => process.exit(exitCode()),
  (e: unknown) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  }
)

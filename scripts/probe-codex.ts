/**
 * Slice 65b probe: what the pinned Codex (`@openai/codex-darwin-arm64`, 0.169.0) really does, run through the real
 * `src/main/codex/{binary,env,startArgs,rpc,process}.ts` (so it also proves those). The facts land in `docs/CODEX-FACTS.md`.
 *
 *   node_modules/.bin/rolldown scripts/probe-codex.ts --platform node --format cjs --file out/probe/codex.cjs
 *   S=$(mktemp -d /tmp/dozer-codex-probe.XXXXXX)      # empty (or made by a probe): the probe wipes and rebuilds it
 *   node out/probe/codex.cjs "$S"                       # DEFAULT MODE: no login, run by the coder; from the repo root
 *   node out/probe/codex.cjs --live "$S"                # LIVE MODE (M1): waldo, once, from a normal Terminal, on his ChatGPT login
 *   node out/probe/codex.cjs --live-sessions "$S"                 # SESSION PROBE (slice 67): waldo, once, from a normal Terminal
 *   node out/probe/codex.cjs --live-sessions --only S-7,S-8 "$S"  # rerun single checks (P3)
 *   node out/probe/codex.cjs --live-setup "$S"                    # SETUP PROBE (slice 71): waldo, once, from a normal Terminal
 *   node out/probe/codex.cjs --live-setup --only X-1,X-10 "$S"    # rerun single checks
 *   node out/probe/codex.cjs --live-tools "$S"                    # TOOL PROBE (slices 213, 214): waldo, once, from a normal Terminal
 *
 * (`--selftest-signout <S>` is a throwaway check of the Ctrl+C sign-out path, no login: it kills a server with SIGINT, then signs out on a fresh one.)
 *
 * Both modes run the app-server on a scratch HOME (`<S>/home`) and a scratch CODEX_HOME (`<S>/codex-home`); neither touches the real
 * `~/.codex`, `~/.claude`, `~/.dozer` or `~/.clauth`, never reads `auth.json` (existence and size only), never prints a token, an
 * e-mail address in full or an answer longer than 40 characters. The default mode never starts a login, so port 1455 is never used.
 * The Dozer log (`rpc.ts` writes to it) goes to `<S>/dozer-home`, not to `~/.dozer`.
 */
import { spawn, execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { createInterface } from 'node:readline'
import { resolveCodexBinary, PINNED_CODEX_VERSION } from '../src/main/codex/binary'
import { buildCodexEnv } from '../src/main/codex/env'
import { startCodexServer, type CodexServer } from '../src/main/codex/process'
import { codexHandshake, createRpcPeer, RpcError, type RpcPeer } from '../src/main/codex/rpc'
import { checkCodexScratch, maskEmail } from './probe-codex-common'
import { threadModeParams } from '../src/main/sessions/codex/threadParams'
import { ONLY_USAGE, parseOnly, runSessionChecks, type SessionCheckId, type SessionContext, type SignOutHandle } from './probe-codex-sessions'
import { runToolChecks } from './probe-codex-tool-call'
import { SETUP_ONLY_USAGE, parseSetupOnly, runSetupChecks, type SetupCheckId, type SetupContext } from './probe-codex-setup'
import { FIXTURE_MARKER, check, diffTrees, exitCode, hashTree, isObject, realResolve, refuseInSession, scrub } from './probe-panel-common'

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (isObject(v) ? v : {})
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const num = (v: unknown): number | undefined => (typeof v === 'number' ? v : undefined)
const short = (text: string, max = 40): string => (text.length > max ? text.slice(0, max) + '...' : text)
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const REQUEST_MS = 20_000

const args = process.argv.slice(2)
const live = args.includes('--live')
const liveSetup = args.includes('--live-setup')
// --live-setup wins over --live and --live-sessions (slice 71, B1.5; as P-f of slice 67).
const liveSessions = args.includes('--live-sessions') && !liveSetup
// Slices 213 and 214: the tool probe; the other live modes win over it.
const liveTools = args.includes('--live-tools') && !liveSetup && !liveSessions && !args.includes('--live')
const onlyAt = args.indexOf('--only')
const scratchArg = args.find((a, i) => !a.startsWith('--') && !(onlyAt >= 0 && i === onlyAt + 1))

// The argument check of `--only` runs before the refusal and before anything is created (slice 67, B1.3; slice 71, B1.2).
let only: SessionCheckId[] | null = null
let setupOnly: SetupCheckId[] | null = null
if (onlyAt >= 0) {
  const usage = liveSetup ? SETUP_ONLY_USAGE : ONLY_USAGE
  try {
    if (!liveSessions && !liveSetup) throw new Error(usage)
    const value = args[onlyAt + 1]
    const list = value === undefined || value.startsWith('--') ? '' : value
    if (liveSetup) setupOnly = parseSetupOnly(list)
    else only = parseOnly(list)
  } catch {
    console.error(usage)
    process.exit(2)
  }
}
if (!scratchArg) {
  console.error('usage: node out/probe/codex.cjs [--live | --live-sessions [--only S-1,...] | --live-setup [--only X-1,...] | --live-tools] <scratch folder under /tmp>')
  process.exit(2)
}

// Live modes first: nothing is wiped, set or redirected before a session is refused (they need a normal Terminal, by waldo).
if (live || liveSessions || liveSetup || liveTools) {
  try {
    refuseInSession()
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e))
    process.exit(1)
  }
}

// ---------------------------------------------------------------- scratch

const root = checkCodexScratch(scratchArg)
if (existsSync(root) && readdirSync(root).includes(FIXTURE_MARKER)) {
  for (const name of readdirSync(root)) rmSync(join(root, name), { recursive: true, force: true })
}
const home = join(root, 'home')
const codexHome = join(root, 'codex-home')
const work = join(root, 'work')
const fx = join(root, 'fx')
for (const dir of [root, home, codexHome, work, fx, join(root, 'dozer-home')]) mkdirSync(dir, { recursive: true })
writeFileSync(join(root, FIXTURE_MARKER), 'made by scripts/probe-codex.ts\n')
// rpc.ts logs through paths.logs(): keep that out of ~/.dozer.
process.env['DOZER_HOME'] = join(root, 'dozer-home')

const binary = resolveCodexBinary((request) => join(process.cwd(), 'node_modules', request))
const sc = (text: string): string => scrub(text, root)
const env = (): Record<string, string> => buildCodexEnv({ base: { ...process.env, HOME: home }, codexHome })

if (live || liveSessions || liveSetup || liveTools) {
  const liveFile = join(root, liveTools ? 'probe-codex-tools.txt' : liveSetup ? 'probe-codex-setup.txt' : liveSessions ? 'probe-codex-sessions.txt' : 'probe-codex-live.txt')
  const original = console.log.bind(console)
  console.log = (...parts: unknown[]): void => {
    original(...parts)
    appendFileSync(liveFile, parts.map(String).join(' ') + '\n')
  }
}

// ---------------------------------------------------------------- a started app-server

interface Started {
  server: CodexServer
  peer: RpcPeer
  notes: Array<{ method: string; params: unknown; at: number }>
  serverRequests: Array<{ method: string; params: unknown }>
  stderr: string[]
  closedReason: () => string | undefined
  /** `initialize` and `initialized`; with the experimental API when the server was started with `experimentalApi` (slice 67). */
  handshake(): Promise<unknown>
  /** Waits for the next matching notification (already received ones count when `since` is given). */
  waitFor(method: string, predicate: (params: Obj) => boolean, ms: number, since?: number): Promise<Obj | undefined>
}

function start(onServerRequest?: (method: string, params: Obj) => Promise<unknown>, experimentalApi = false): Started {
  const server = startCodexServer({ binary, env: env(), cwd: work })
  const peer = createRpcPeer(server.transport, { defaultTimeoutMs: REQUEST_MS })
  const started: Started = {
    server,
    peer,
    notes: [],
    serverRequests: [],
    stderr: [],
    closedReason: () => undefined,
    handshake: () => codexHandshake(peer, { version: '0.0.0-probe', experimentalApi }),
    async waitFor(method, predicate, ms, since = 0) {
      const deadline = Date.now() + ms
      for (;;) {
        const hit = started.notes.slice(since).find((n) => n.method === method && predicate(obj(n.params)))
        if (hit) return obj(hit.params)
        if (Date.now() > deadline) return undefined
        await sleep(100)
      }
    }
  }
  let reason: string | undefined
  void peer.closed.then((r) => (reason = r))
  started.closedReason = () => reason
  server.onStderr((text) => started.stderr.push(text))
  peer.onNotification((method, params) => started.notes.push({ method, params, at: Date.now() }))
  peer.onRequest(async (method, params) => {
    started.serverRequests.push({ method, params })
    if (onServerRequest) return onServerRequest(method, obj(params))
    throw new Error(`the probe answers no ${method}`)
  })
  return started
}

const errText = (e: unknown): string => (e instanceof RpcError ? `code ${e.code}: ${short(e.message, 120)}` : e instanceof Error ? short(e.message, 120) : String(e))

// ---------------------------------------------------------------- sign-out on a fresh server

/**
 * A Terminal Ctrl+C sends SIGINT to the whole process group, so the app-server dies together with the probe and cannot answer
 * `account/logout` any more. This starts a FRESH app-server on the same scratch HOME and CODEX_HOME, asks it to sign out and stops it.
 * `answered` is true when the server replied to `account/logout` (a result, or an error reply: logged out already is fine).
 */
async function signOutOnFreshServer(): Promise<{ answered: boolean; detail: string; pid: number | undefined }> {
  const fresh = start()
  try {
    await codexHandshake(fresh.peer, { version: '0.0.0-probe' })
    try {
      await fresh.peer.request('account/logout', {})
      return { answered: true, detail: 'account/logout answered', pid: fresh.server.pid }
    } catch (e) {
      return { answered: e instanceof RpcError, detail: `account/logout ${errText(e)}`, pid: fresh.server.pid }
    }
  } catch (e) {
    return { answered: false, detail: errText(e), pid: fresh.server.pid }
  } finally {
    await fresh.server.stop().catch(() => undefined)
  }
}

/** `--selftest-signout`: no login. Kill a server with SIGINT (as Ctrl+C does), prove it no longer answers, then sign out on a fresh one. */
async function selftestSignout(): Promise<void> {
  const first = start()
  await codexHandshake(first.peer, { version: '0.0.0-probe' })
  const firstPid = first.server.pid
  process.kill(firstPid as number, 'SIGINT')
  const reason = await Promise.race([first.peer.closed, sleep(5000).then(() => 'still running')])
  let afterwards = 'answered'
  try {
    await first.peer.request('account/read', { refreshToken: false }, { timeoutMs: 2000 })
  } catch (e) {
    afterwards = errText(e)
  }
  check('S-1  the first server died on SIGINT and no longer answers', reason.startsWith('signal') || reason.startsWith('exit'), `closed with "${reason}"; a request afterwards: ${afterwards}`, true)
  const result = await signOutOnFreshServer()
  check('S-2  a fresh server answers account/logout and stops', result.answered && result.pid !== firstPid, `${result.detail}; fresh pid differs ${result.pid !== firstPid}`, true)
  check('S-3  no auth.json afterwards', !existsSync(join(codexHome, 'auth.json')), '', true)
}

// ---------------------------------------------------------------- default mode

async function defaultMode(): Promise<void> {
  const homeBefore = hashTree(home)
  const sandboxes: Started[] = []
  let main: Started | undefined
  try {
    // D-1
    let versionText = ''
    try {
      versionText = execFileSync(binary, ['--version'], { env: env(), timeout: 20_000 }).toString().trim()
    } catch (e) {
      versionText = `error: ${errText(e)}`
    }
    check('D-1  codex --version', versionText.includes(PINNED_CODEX_VERSION), sc(versionText), true)

    // D-2
    main = start()
    sandboxes.push(main)
    let init: Awaited<ReturnType<typeof codexHandshake>> | undefined
    try {
      init = await codexHandshake(main.peer, { version: '0.0.0-probe' })
    } catch (e) {
      check('D-2  initialize, then initialized', false, errText(e), true)
    }
    if (!init) {
      console.log(`stderr: ${sc(main.stderr.join('').slice(0, 400))}`)
      return
    }
    check('D-2  initialize, then initialized', realResolve(init.codexHome) === realResolve(codexHome), `codexHome ${sc(init.codexHome)}; ${init.userAgent}; ${init.platformFamily}/${init.platformOs}`, true)
    const peer = main.peer

    // D-3
    try {
      const account = obj(await peer.request('account/read', { refreshToken: false }))
      check('D-3  account/read (logged out)', account['account'] === null && account['requiresOpenaiAuth'] === true, `account ${JSON.stringify(account['account'])}, requiresOpenaiAuth ${account['requiresOpenaiAuth']}`, true)
    } catch (e) {
      check('D-3  account/read (logged out)', false, errText(e), true)
    }

    // D-4
    try {
      const models = arr(obj(await peer.request('model/list', { limit: 100 }))['data']).map(obj)
      const lines = models.map(
        (m) =>
          `${str(m['id'])} effort=${str(m['defaultReasoningEffort'])} supported=[${arr(m['supportedReasoningEfforts'])
            .map((s) => str(obj(s)['reasoningEffort']) || str(s))
            .join(',')}] default=${m['isDefault']} inputs=[${arr(m['inputModalities']).join(',')}]`
      )
      check('D-4  model/list', true, `${models.length} models`, false)
      for (const l of lines) console.log(`      ${l}`)
    } catch (e) {
      check('D-4  model/list', false, errText(e), false)
    }

    // D-5
    try {
      const config = obj(obj(await peer.request('config/read', { includeLayers: false }))['config'])
      const analytics = obj(config['analytics'])['enabled']
      const feedback = obj(config['feedback'])['enabled']
      const update = config['check_for_update_on_startup']
      const cliStore = config['cli_auth_credentials_store']
      const mcpStore = config['mcp_oauth_credentials_store']
      check(
        'D-5  config/read (the five -c settings)',
        analytics === false && feedback === false && update === false && cliStore === 'file' && mcpStore === 'file',
        `analytics.enabled=${analytics} feedback.enabled=${feedback} check_for_update_on_startup=${update} cli_auth_credentials_store=${cliStore} mcp_oauth_credentials_store=${mcpStore}`,
        true
      )
    } catch (e) {
      check('D-5  config/read (the five -c settings)', false, errText(e), true)
    }

    // D-6
    const secret = randomBytes(16).toString('hex')
    const fixtureServer = join(process.cwd(), 'scripts', 'probe-codex-mcp-fixture.mjs')
    try {
      const started = obj(
        await peer.request('thread/start', {
          cwd: work,
          sandbox: 'read-only',
          approvalPolicy: 'on-request',
          config: { mcp_servers: { fx: { command: process.execPath, args: [fixtureServer, fx], env: { FX_SECRET: secret } } } }
        })
      )
      const threadId = str(obj(started['thread'])['id'])
      let listed = false
      let listedWithoutThread = false
      let tool = false
      let lastError = ''
      for (let waited = 0; waited <= 20_000 && !(listed && tool); waited += 500) {
        try {
          // The servers of a thread's config are listed for that thread only: `{}` asks about the global config.
          if (!listedWithoutThread) listedWithoutThread = arr(obj(await peer.request('mcpServerStatus/list', {}))['data']).some((x) => str(obj(x)['name']) === 'fx')
          const servers = arr(obj(await peer.request('mcpServerStatus/list', { threadId }))['data']).map(obj)
          const found = servers.find((s) => str(s['name']) === 'fx')
          listed = found !== undefined
          const tools = obj(found?.['tools'])
          tool = Object.keys(tools).includes('fx_echo') || arr(found?.['tools']).some((t) => str(obj(t)['name']) === 'fx_echo')
        } catch (e) {
          lastError = errText(e)
        }
        if (!(listed && tool)) await sleep(500)
      }
      const startedFile = join(fx, 'fx-started.json')
      let hashOk = false
      try {
        const expected = (await import('node:crypto')).createHash('sha256').update(secret).digest('hex')
        hashOk = obj(JSON.parse(readFileSync(startedFile, 'utf8')))['secretSha256'] === expected
      } catch {
        hashOk = false
      }
      const configToml = join(codexHome, 'config.toml')
      const tomlClean = !existsSync(configToml) || !['fx_echo', 'FX_SECRET', secret].some((needle) => readFileSync(configToml, 'utf8').includes(needle))
      let argvClean = false
      try {
        const argv = execFileSync('ps', ['-o', 'args=', '-p', String(main.server.pid)]).toString()
        argvClean = argv.length > 0 && !argv.includes(secret)
      } catch {
        argvClean = false
      }
      check(
        'D-6  thread/start with an MCP server in config',
        listed && tool && hashOk && tomlClean && argvClean,
        `listed with threadId ${listed} (without threadId ${listedWithoutThread}), tool fx_echo ${tool}, secret arrived ${hashOk}, config.toml clean ${tomlClean}, secret not in argv ${argvClean}${lastError ? `, last error ${lastError}` : ''}`,
        true
      )
    } catch (e) {
      check('D-6  thread/start with an MCP server in config', false, errText(e), true)
    }

    // D-7
    try {
      const skills = join(fx, 'skills')
      mkdirSync(join(skills, 'fx-skill'), { recursive: true })
      mkdirSync(join(skills, 'fx-claude'), { recursive: true })
      writeFileSync(join(skills, 'fx-skill', 'SKILL.md'), '---\nname: fx-skill\ndescription: probe\n---\nA probe skill.\n')
      writeFileSync(join(skills, 'fx-claude', 'SKILL.md'), '---\nname: fx-claude\ndescription: probe\nallowed-tools: Read, Grep\n---\nA probe skill with a Claude field.\n')
      await peer.request('skills/extraRoots/set', { extraRoots: [skills] })
      const list = arr(obj(await peer.request('skills/list', { cwds: [work] }))['data']).map(obj)
      const names = list.flatMap((entry) => arr(entry['skills']).map((s) => str(obj(s)['name'])))
      const errors = list.flatMap((entry) => arr(entry['errors']).map((e) => short(JSON.stringify(e), 160)))
      check('D-7  skills/extraRoots/set, skills/list', names.includes('fx-skill'), `fx-skill listed ${names.includes('fx-skill')}; fx-claude listed ${names.includes('fx-claude')}; ${names.length} skills in all; errors ${errors.length ? sc(errors.join(' | ')) : 'none'}`, false)
    } catch (e) {
      check('D-7  skills/extraRoots/set, skills/list', false, errText(e), false)
    }

    // D-8
    try {
      writeFileSync(join(work, 'CLAUDE.md'), 'Probe instructions in a CLAUDE.md.\n')
      const second = obj(
        await peer.request('thread/start', {
          cwd: work,
          sandbox: 'read-only',
          approvalPolicy: 'on-request',
          developerInstructions: 'probe',
          config: { project_doc_fallback_filenames: ['CLAUDE.md'] }
        })
      )
      const sources = arr(second['instructionSources']).map(String)
      const named = sources.some((s) => s.endsWith('CLAUDE.md'))
      check('D-8  thread/start with developerInstructions and project_doc_fallback_filenames', true, `no error; instructionSources ${sources.length}; names CLAUDE.md ${named}${named ? '' : ` (${sc(sources.join(', '))})`}`, false)
    } catch (e) {
      check('D-8  thread/start with developerInstructions and project_doc_fallback_filenames', false, errText(e), false)
    }

    // D-9, D-10
    const experimental = start()
    sandboxes.push(experimental)
    try {
      await codexHandshake(experimental.peer, { version: '0.0.0-probe', experimentalApi: true })
      try {
        const modes = arr(obj(await experimental.peer.request('collaborationMode/list', {}))['data']).map(obj)
        const names = modes.map((m) => str(m['mode']) || str(m['name']))
        check('D-9  collaborationMode/list (experimentalApi)', modes.some((m) => m['mode'] === 'plan'), `modes [${names.join(', ')}]`, false)
      } catch (e) {
        check('D-9  collaborationMode/list (experimentalApi)', false, errText(e), false)
      }
      try {
        const answer = obj(
          await experimental.peer.request('thread/start', {
            cwd: work,
            sandbox: 'read-only',
            approvalPolicy: 'on-request',
            dynamicTools: [{ type: 'function', name: 'fx_dynamic', description: 'probe', inputSchema: { type: 'object', properties: {} } }]
          })
        )
        check('D-10 thread/start with dynamicTools (experimentalApi)', true, `accepted; thread ${str(obj(answer['thread'])['id']) ? 'created' : 'no id'}`, false)
      } catch (e) {
        check('D-10 thread/start with dynamicTools (experimentalApi)', false, errText(e), false)
      }
    } catch (e) {
      check('D-9  collaborationMode/list (experimentalApi)', false, `second server: ${errText(e)}`, false)
    }

    // D-11
    try {
      const threads = arr(obj(await peer.request('thread/list', {}))['data']).length
      const sessions = join(codexHome, 'sessions')
      const files = existsSync(sessions) ? countFiles(sessions) : 0
      check('D-11 thread/list and files under sessions/ (threads, no turn)', true, `thread/list ${threads} threads; ${files} files under codex-home/sessions`, false)
    } catch (e) {
      check('D-11 thread/list and files under sessions/ (threads, no turn)', false, errText(e), false)
    }

    // D-16 (slice 233): Dozer's Workspace params keep the approvals with the user; D-17 prints Codex's own default for the same thread.
    const d16 = "D-16 thread/start with Dozer's Workspace params keeps approvals with the user"
    try {
      const reviewer = str(obj(await peer.request('thread/start', { cwd: work, ...threadModeParams('workspace') }))['approvalsReviewer'])
      check(d16, reviewer === 'user', `approvalsReviewer ${reviewer || '(none)'}`, true)
    } catch (e) {
      check(d16, false, errText(e), true)
    }
    const d17 = "D-17 Codex's own reviewer default for workspace-write (info)"
    try {
      const reviewer = str(obj(await peer.request('thread/start', { cwd: work, sandbox: 'workspace-write', approvalPolicy: 'on-request' }))['approvalsReviewer'])
      check(d17, true, `approvalsReviewer ${reviewer || '(none)'}`, false)
    } catch (e) {
      check(d17, false, errText(e), false)
    }

    // D-14 (stopped before the folders are compared, so the shutdown writes count too)
    const stopped = { reason: undefined as string | undefined, ms: 0 }
    for (const s of sandboxes.slice(1)) await s.server.stop()
    const t0 = Date.now()
    await main.server.stop()
    stopped.reason = await Promise.race([main.peer.closed, sleep(5000).then(() => 'still running after 5 s')])
    stopped.ms = Date.now() - t0
    check('D-14 stop(): exit 0 within 5 s, no signal', stopped.reason === 'exit 0' && stopped.ms <= 5000, `${stopped.reason} after ${stopped.ms} ms`, true)

    // D-12, D-13
    const names = listTop(codexHome)
    const homeAfter = hashTree(home)
    const homeDiff = diffTrees(homeBefore, homeAfter)
    const authExists = existsSync(join(codexHome, 'auth.json'))
    check('D-12 files under codex-home; scratch home unchanged; no auth.json', homeDiff.length === 0 && !authExists, `home diff ${homeDiff.length ? homeDiff.join(', ') : 'none'}; auth.json ${authExists ? 'EXISTS' : 'absent'}`, true)
    for (const line of names) console.log(`      ${line}`)
    const tmpNames = existsSync(join(codexHome, '.tmp')) ? readdirSync(join(codexHome, '.tmp')).sort() : []
    const clone = tmpNames.some((n) => n.startsWith('plugins-clone-'))
    check('D-13 .tmp/plugins-clone-* appeared (the app-server\'s own fetch)', true, `${clone ? 'yes' : 'no'}; .tmp holds [${tmpNames.join(', ')}]`, false)

    // D-15
    await schemaCheck()
  } finally {
    for (const s of sandboxes) await s.server.stop().catch(() => undefined)
  }
}

function countFiles(dir: string): number {
  let n = 0
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    n += statSync(p).isDirectory() ? countFiles(p) : 1
  }
  return n
}

/** Names (never content) at the top two levels below `dir`; `.tmp/` collapsed to one line. */
function listTop(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name)
    if (name === '.tmp') {
      out.push(`.tmp/  (${statSync(p).isDirectory() ? countFiles(p) : 1} files, collapsed)`)
    } else if (statSync(p).isDirectory()) {
      const inner = readdirSync(p).sort()
      out.push(`${name}/  ${inner.length ? inner.slice(0, 8).join(' ') + (inner.length > 8 ? ` ... (${inner.length})` : '') : '(empty)'}`)
    } else {
      out.push(`${name}  ${statSync(p).size} bytes`)
    }
  }
  return out
}

const METHODS = [
  'thread/start', 'thread/resume', 'thread/fork', 'thread/read', 'thread/list', 'thread/turns/list', 'thread/items/list', 'thread/name/set',
  'turn/start', 'turn/steer', 'turn/interrupt', 'model/list', 'skills/list', 'skills/extraRoots/set', 'mcpServerStatus/list',
  'config/mcpServer/reload', 'account/read', 'account/login/start', 'account/login/cancel', 'account/logout', 'account/rateLimits/read',
  'item/commandExecution/requestApproval', 'item/fileChange/requestApproval', 'item/permissions/requestApproval', 'item/tool/requestUserInput',
  'item/tool/call', 'mcpServer/elicitation/request', 'account/login/completed', 'account/updated', 'account/rateLimits/updated',
  'thread/name/updated', 'thread/tokenUsage/updated', 'thread/status/changed', 'turn/started', 'turn/completed', 'turn/plan/updated',
  'item/started', 'item/completed', 'item/agentMessage/delta', 'item/reasoning/summaryTextDelta', 'item/commandExecution/outputDelta',
  'item/plan/delta', 'serverRequest/resolved', 'mcpServer/startupStatus/updated', 'error'
]

function runCodex(extra: string[], timeoutMs = 120_000): { ok: boolean; text: string } {
  try {
    const out = execFileSync(binary, extra, { env: env(), timeout: timeoutMs, stdio: ['ignore', 'pipe', 'pipe'] })
    return { ok: true, text: out.toString() }
  } catch (e) {
    return { ok: false, text: errText(e) }
  }
}

function readTree(dir: string): string {
  let text = ''
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) text += readTree(p)
    else if (/^(ClientRequest|ServerRequest|ServerNotification)\.ts$/.test(name)) text += readFileSync(p, 'utf8')
  }
  return text
}

async function schemaCheck(): Promise<void> {
  const out = join(root, 'schema')
  const outExperimental = join(root, 'schema-experimental')
  const help = runCodex(['app-server', 'generate-ts', '--help'], 20_000)
  const hasExperimental = help.text.includes('--experimental')
  const normal = runCodex(['app-server', 'generate-ts', '--out', out])
  if (!normal.ok) {
    check('D-15 app-server generate-ts', false, sc(normal.text), false)
    return
  }
  const fileCount = (dir: string): number => (existsSync(dir) ? countFiles(dir) : 0)
  const text = readTree(out)
  const present = (source: string, method: string): boolean => new RegExp(`"method":\\s*"${method.replace(/[/.]/g, '\\$&')}"`).test(source)
  check('D-15 app-server generate-ts', fileCount(out) > 0, `${fileCount(out)} files; flag --experimental ${hasExperimental ? 'exists' : 'does not exist'}`, false)
  const missing = METHODS.filter((m) => !present(text, m))
  console.log(`      without --experimental: ${METHODS.length - missing.length} present, ${missing.length} missing${missing.length ? ` [${missing.join(', ')}]` : ''}`)
  if (hasExperimental) {
    const exp = runCodex(['app-server', 'generate-ts', '--experimental', '--out', outExperimental])
    if (exp.ok) {
      const expText = readTree(outExperimental)
      const missingExp = METHODS.filter((m) => !present(expText, m))
      console.log(`      with --experimental: ${fileCount(outExperimental)} files, ${METHODS.length - missingExp.length} present, ${missingExp.length} missing${missingExp.length ? ` [${missingExp.join(', ')}]` : ''}`)
    } else {
      console.log(`      with --experimental: failed, ${sc(exp.text)}`)
    }
  }
  for (const m of METHODS) console.log(`      ${present(text, m) ? 'present' : 'missing'}  ${m}`)
}

// ---------------------------------------------------------------- shared by the live modes

/** The browser login of `--live` L-1 (slice 67 B1.5: also the login of `--live-sessions`). True when `account/login/completed` said success. */
async function loginChatgpt(s: Started, label: string): Promise<boolean> {
  let ok = false
  try {
    const mark = s.notes.length
    const login = obj(await s.peer.request('account/login/start', { type: 'chatgpt' }))
    const authUrl = str(login['authUrl'])
    console.log(`      Open this address if the browser does not open: ${authUrl}`)
    try {
      spawn('/usr/bin/open', [authUrl], { stdio: 'ignore', detached: true }).unref()
    } catch {
      // the address is printed above
    }
    const done = await s.waitFor('account/login/completed', () => true, 5 * 60_000, mark)
    ok = done?.['success'] === true
    check(label, ok, done ? `success ${done['success']}${done['error'] ? `, error ${short(str(done['error']), 200)}` : ''}` : 'no answer within 5 minutes', true)
  } catch (e) {
    check(label, false, errText(e), true)
  }
  return ok
}

/**
 * The once-only sign-out of a live mode, shared by its `finally` and SIGINT (`finally` does not run on Ctrl+C). `get` returns the
 * server that holds the login now (a mode may replace its server). Armed from the handshake until the mode signs out itself.
 */
function createSignOut(get: () => Started): SignOutHandle & { logout(): Promise<{ account: unknown; auth: boolean }> } {
  let needSignOut = false
  let signingOut: Promise<void> | undefined
  const logout = async (): Promise<{ account: unknown; auth: boolean }> => {
    const s = get()
    await s.peer.request('account/logout', {})
    const account = obj(await s.peer.request('account/read', { refreshToken: false }))['account']
    return { account, auth: existsSync(join(codexHome, 'auth.json')) }
  }
  const signOutOnce = (where: string): Promise<void> => {
    signingOut ??= (async () => {
      if (!needSignOut) return
      needSignOut = false
      let signedOut = false
      // One attempt on this server (if it is still alive), then one on a fresh one: Ctrl+C kills this one with the whole process group.
      if (get().closedReason() === undefined) {
        try {
          await logout()
          signedOut = true
        } catch (e) {
          console.log(`      sign-out on the running server failed in ${where}: ${errText(e)}`)
        }
      }
      if (!signedOut) {
        const fresh = await signOutOnFreshServer()
        signedOut = fresh.answered
        console.log(`      sign-out on a fresh server in ${where}: ${fresh.detail}`)
      }
      if (existsSync(join(codexHome, 'auth.json'))) {
        console.log(`WARNING: the scratch login is still there: ${join(codexHome, 'auth.json')} exists. Sign out of it yourself or remove the scratch folder ${root}.`)
      } else if (signedOut) {
        console.log(`      (signed out in ${where})`)
      }
    })()
    return signingOut
  }
  process.once('SIGINT', () => {
    console.log('\nCtrl+C: signing out, then stopping.')
    void signOutOnce('the Ctrl+C handler')
      .then(() => get().server.stop())
      .catch(() => undefined)
      .finally(() => process.exit(130))
  })
  return {
    arm: () => {
      needSignOut = true
    },
    done: () => {
      needSignOut = false
      signingOut = Promise.resolve()
    },
    signOutOnce,
    logout
  }
}

// ---------------------------------------------------------------- session probe (slice 67, M1, waldo)

async function sessionsMode(): Promise<void> {
  const ctx: SessionContext = {
    start: (onServerRequest, experimentalApi) => start(onServerRequest, experimentalApi),
    work,
    fx,
    fixture: join(process.cwd(), 'scripts', 'probe-codex-mcp-fixture.mjs'),
    only,
    login: (s) => loginChatgpt(s as Started, 'S-0  login'),
    signOutFor: (get) => createSignOut(() => get() as Started),
    scrub: sc
  }
  await runSessionChecks(ctx)
}

// ---------------------------------------------------------------- tool probe (slices 213 and 214, waldo)

async function toolsMode(): Promise<void> {
  const ctx: SessionContext = {
    start: (onServerRequest, experimentalApi) => start(onServerRequest, experimentalApi),
    work,
    fx,
    fixture: join(process.cwd(), 'scripts', 'probe-codex-mcp-fixture.mjs'),
    only: null,
    login: (s) => loginChatgpt(s as Started, 'T-0  login'),
    signOutFor: (get) => createSignOut(() => get() as Started),
    scrub: sc
  }
  await runToolChecks(ctx)
}

// ---------------------------------------------------------------- setup probe (slice 71, M1, waldo)

async function setupMode(): Promise<void> {
  const ctx: SetupContext = {
    start: (onServerRequest, experimentalApi) => start(onServerRequest, experimentalApi),
    work,
    fx,
    fixture: join(process.cwd(), 'scripts', 'probe-codex-mcp-fixture.mjs'),
    only: setupOnly,
    login: (s) => loginChatgpt(s as Started, 'X-0  login'),
    signOutFor: (get) => createSignOut(() => get() as Started),
    scrub: sc
  }
  await runSetupChecks(ctx)
}

// ---------------------------------------------------------------- live mode (M1, waldo)

async function liveMode(): Promise<void> {
  console.log('This signs a scratch Codex home in to your ChatGPT account, runs three short turns (one of them a picture) and signs out again.')
  console.log('Close any sign-in window of the ChatGPT app first: Codex logins share port 1455 and cancel each other.')
  console.log('Press Enter to continue, Ctrl+C to stop.')
  await new Promise<void>((resolve) => {
    const rl = createInterface({ input: process.stdin })
    rl.once('line', () => {
      rl.close()
      resolve()
    })
  })

  const approvals: string[] = []
  const answer = async (method: string, params: Obj): Promise<unknown> => {
    const decisions = arr(params['availableDecisions']).map((d) => (typeof d === 'string' ? d : JSON.stringify(d)))
    approvals.push(`${method} params [${Object.keys(params).join(', ')}] availableDecisions [${decisions.join(', ')}]`)
    if (method === 'item/fileChange/requestApproval' || method === 'item/commandExecution/requestApproval') return { decision: 'accept' }
    return { decision: 'decline' }
  }
  const s = start(answer)
  const signOut = createSignOut(() => s)
  try {
    await codexHandshake(s.peer, { version: '0.0.0-probe' })
    signOut.arm()

    // L-1
    const loginOk = await loginChatgpt(s, 'L-1  account/login/start chatgpt, account/login/completed')
    if (!loginOk) return

    // L-2
    try {
      const account = obj(obj(await s.peer.request('account/read', { refreshToken: false }))['account'])
      check('L-2  account/read', true, `type ${str(account['type'])}, planType ${str(account['planType'])}, email ${maskEmail(str(account['email']))}, workspaceName set ${Boolean(account['workspaceName'])}`, false)
    } catch (e) {
      check('L-2  account/read', false, errText(e), false)
    }

    // L-3
    const percentOf = (limits: unknown): Record<string, number | undefined> => ({
      primary: num(obj(obj(limits)['primary'])['usedPercent']),
      secondary: num(obj(obj(limits)['secondary'])['usedPercent'])
    })
    let firstLimits: Record<string, number | undefined> = {}
    const describeWindow = (w: unknown): string => {
      const o = obj(w)
      return `usedPercent ${o['usedPercent']}, windowDurationMins ${o['windowDurationMins']}, resetsAt ${o['resetsAt']}`
    }
    try {
      const limits = obj(await s.peer.request('account/rateLimits/read'))
      const snapshot = obj(limits['rateLimits'])
      firstLimits = percentOf(snapshot)
      check(
        'L-3  account/rateLimits/read',
        true,
        `primary [${describeWindow(snapshot['primary'])}]; secondary [${describeWindow(snapshot['secondary'])}]; credits hasCredits ${obj(snapshot['credits'])['hasCredits']} unlimited ${obj(snapshot['credits'])['unlimited']}; rateLimitsByLimitId keys [${Object.keys(obj(limits['rateLimitsByLimitId'])).join(', ')}]; rateLimitReachedType ${JSON.stringify(snapshot['rateLimitReachedType'] ?? null)}`,
        false
      )
    } catch (e) {
      check('L-3  account/rateLimits/read', false, errText(e), false)
    }

    // L-4
    try {
      const models = arr(obj(await s.peer.request('model/list', { limit: 100 }))['data']).map(obj)
      check('L-4  model/list', true, `${models.length} models`, false)
      for (const m of models) {
        console.log(`      ${str(m['id'])} effort=${str(m['defaultReasoningEffort'])} supported=[${arr(m['supportedReasoningEfforts']).map((x) => str(obj(x)['reasoningEffort']) || str(x)).join(',')}] default=${m['isDefault']} inputs=[${arr(m['inputModalities']).join(',')}]`)
      }
    } catch (e) {
      check('L-4  model/list', false, errText(e), false)
    }

    const runTurn = async (threadId: string, text: string, ms: number): Promise<{ status: string; error: string; mark: number }> => {
      const mark = s.notes.length
      await s.peer.request('turn/start', { threadId, input: [{ type: 'text', text }] })
      const done = await s.waitFor('turn/completed', (p) => str(obj(p['turn'])['id']) !== '' || true, ms, mark)
      const turn = obj(done?.['turn'])
      return { status: done ? str(turn['status']) : 'no turn/completed in time', error: short(JSON.stringify(turn['error'] ?? null), 200), mark }
    }
    const startThread = async (): Promise<{ id: string; path: string }> => {
      const result = obj(await s.peer.request('thread/start', { cwd: work, sandbox: 'read-only', approvalPolicy: 'on-request' }))
      const thread = obj(result['thread'])
      return { id: str(thread['id']), path: str(thread['path']) }
    }
    const countBy = (from: number): string => {
      const counts: Record<string, number> = {}
      for (const n of s.notes.slice(from)) counts[n.method] = (counts[n.method] ?? 0) + 1
      return Object.entries(counts).map(([m, n]) => `${m}=${n}`).join(' ')
    }

    // L-5
    let threadA: { id: string; path: string } = { id: '', path: '' }
    try {
      threadA = await startThread()
      const turn = await runTurn(threadA.id, 'Reply with the single word OK.', 120_000)
      const slice = s.notes.slice(turn.mark)
      const agentText = slice.filter((n) => n.method === 'item/completed').map((n) => obj(obj(n.params)['item'])).filter((i) => i['type'] === 'agentMessage').map((i) => str(i['text'])).join('')
      const usage = obj(obj(slice.filter((n) => n.method === 'thread/tokenUsage/updated').map((n) => n.params).pop())['tokenUsage'])
      const named = await s.waitFor('thread/name/updated', () => true, 30_000, turn.mark)
      check(
        'L-5  turn: Reply with the single word OK.',
        turn.status === 'completed',
        `status ${turn.status}${turn.error !== 'null' ? `, error ${turn.error}` : ''}; notifications ${countBy(turn.mark)}; agentMessage delta ${slice.some((n) => n.method === 'item/agentMessage/delta')}; text "${short(agentText)}"; tokenUsage total ${JSON.stringify(obj(usage['total']))}, last ${JSON.stringify(obj(usage['last']))}, modelContextWindow ${usage['modelContextWindow']}; thread/name/updated ${named ? `yes, name length ${str(named['threadName'] ?? named['name']).length}` : 'no'}`,
        false
      )
    } catch (e) {
      check('L-5  turn: Reply with the single word OK.', false, errText(e), false)
    }

    // L-6
    try {
      approvals.length = 0
      const turn = await runTurn(threadA.id, 'Create a file named probe.txt that contains the word probe, in the current folder.', 120_000)
      const resolved = s.notes.slice(turn.mark).some((n) => n.method === 'serverRequest/resolved')
      check(
        'L-6  turn: create probe.txt (approval)',
        turn.status === 'completed',
        `status ${turn.status}; server requests ${approvals.length ? approvals.join(' | ') : 'none'}; serverRequest/resolved ${resolved}; work/probe.txt exists ${existsSync(join(work, 'probe.txt'))}${turn.error !== 'null' ? `; error ${turn.error}` : ''}`,
        false
      )
    } catch (e) {
      check('L-6  turn: create probe.txt (approval)', false, errText(e), false)
    }

    // L-7
    try {
      const threadB = await startThread()
      const turn = await runTurn(threadB.id, 'Generate a small picture of a red circle on a white background.', 300_000)
      const images = s.notes.slice(turn.mark).filter((n) => n.method === 'item/completed').map((n) => obj(obj(n.params)['item'])).filter((i) => i['type'] === 'imageGeneration')
      let detail = `turn status ${turn.status}; imageGeneration items ${images.length}`
      for (const image of images) {
        const saved = str(image['savedPath'])
        let file = 'no savedPath'
        if (saved && existsSync(saved)) {
          const bytes = readFileSync(saved)
          const png = bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
          file = `file ${bytes.length} bytes, PNG signature ${png}`
        } else if (saved) {
          file = 'savedPath does not exist'
        }
        detail += `; status ${str(image['status'])}, result length ${str(image['result']).length}, savedPath ${sc(saved)}, ${file}`
      }
      if (images.length === 0 || turn.error !== 'null') detail += `; error ${turn.error}`
      check('L-7  turn: generate a picture', images.some((i) => i['status'] === 'completed' || str(i['result']).length > 0), detail, false)
    } catch (e) {
      check('L-7  turn: generate a picture', false, errText(e), false)
    }

    // L-8
    try {
      const read = obj(obj(await s.peer.request('thread/read', { threadId: threadA.id, includeTurns: true }))['thread'])
      const turns = arr(read['turns']).map(obj)
      const items = turns.reduce((n, t) => n + arr(t['items']).length, 0)
      let listed = 'unavailable'
      try {
        const list = obj(await s.peer.request('thread/turns/list', { threadId: threadA.id }))
        const listTurns = arr(list['data']).map(obj)
        listed = `${listTurns.length} turns, ${listTurns.reduce((n, t) => n + arr(t['items']).length, 0)} items`
      } catch (e) {
        listed = `error ${errText(e)}`
      }
      const rollout = str(read['path']) || threadA.path
      let rolloutText = 'no rollout path'
      if (rollout && existsSync(rollout)) {
        const types: Record<string, number> = {}
        for (const line of readFileSync(rollout, 'utf8').split('\n')) {
          if (!line.trim()) continue
          try {
            const type = str(obj(JSON.parse(line))['type']) || '?'
            types[type] = (types[type] ?? 0) + 1
          } catch {
            types['(unreadable)'] = (types['(unreadable)'] ?? 0) + 1
          }
        }
        rolloutText = `rollout ${relative(codexHome, rollout)} (below codex-home ${!relative(codexHome, rollout).startsWith('..')}), line types ${Object.entries(types).map(([t, n]) => `${t}=${n}`).join(' ')}`
      }
      check('L-8  thread/read and thread/turns/list', true, `thread/read ${turns.length} turns, ${items} items; thread/turns/list ${listed}; ${rolloutText}`, false)
    } catch (e) {
      check('L-8  thread/read and thread/turns/list', false, errText(e), false)
    }

    // L-9
    try {
      const after = percentOf(obj(await s.peer.request('account/rateLimits/read'))['rateLimits'])
      const delta = (k: string): string => (firstLimits[k] !== undefined && after[k] !== undefined ? `${(after[k] as number) - (firstLimits[k] as number)}` : 'n/a')
      check('L-9  account/rateLimits/read again', true, `primary usedPercent change ${delta('primary')}; secondary usedPercent change ${delta('secondary')}`, false)
    } catch (e) {
      check('L-9  account/rateLimits/read again', false, errText(e), false)
    }

    // L-10
    try {
      signOut.done()
      const result = await signOut.logout()
      check('L-10 account/logout, account/read', result.account === null, `account ${JSON.stringify(result.account)}; auth.json ${result.auth ? 'still exists' : 'gone'}`, false)
    } catch (e) {
      check('L-10 account/logout, account/read', false, errText(e), false)
    }
  } finally {
    await signOut.signOutOnce('the finally block')
    await s.server.stop().catch(() => undefined)
    console.log('Paste the lines above into the Dozer session, or send the file.')
  }
}

// ---------------------------------------------------------------- main

async function main(): Promise<void> {
  try {
    if (liveSetup) await setupMode()
    else if (liveTools) await toolsMode()
    else if (liveSessions) await sessionsMode()
    else if (live) await liveMode()
    else if (args.includes('--selftest-signout')) await selftestSignout()
    else await defaultMode()
  } catch (e) {
    console.log(`FAIL  probe crashed  (${sc(errText(e))})`)
    process.exitCode = 1
  }
  process.exit(exitCode() === 0 && !process.exitCode ? 0 : 1)
}
void main()

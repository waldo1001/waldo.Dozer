/**
 * Slice 69b probe: what the pinned GitHub Copilot runtime (`@github/copilot-sdk-darwin-arm64`, 1.0.34, runtime 1.0.112) really does,
 * run through the real `src/main/copilot/{runtime,env,args,client}.ts` (so it also proves those). The facts land in
 * `docs/COPILOT-FACTS.md`.
 *
 *   node_modules/.bin/rolldown scripts/probe-copilot.ts --platform node --format cjs --file out/probe/copilot.cjs --no-codeSplitting
 *   S=$(mktemp -d /tmp/dozer-copilot-probe.XXXXXX)   # empty (or made by a probe): the probe wipes and rebuilds it
 *   node out/probe/copilot.cjs "$S"                    # DEFAULT MODE: no login, no prompt, run by the coder; from the repo root
 *   node out/probe/copilot.cjs --live "$S"             # LIVE MODE (M1): waldo, once, from a normal Terminal, on his GitHub login
 *   node out/probe/copilot.cjs --live-sessions "$S"    # SESSION PROBE (slice 72, M1): waldo, once, from a normal Terminal, sixteen session checks
 *   node out/probe/copilot.cjs --live-sessions --only S-3,S-7 "$S"   # rerun single checks
 *   node out/probe/copilot.cjs --live-setup "$S"       # SETUP PROBE (slice 82a, M1a): waldo, once, from a normal Terminal, eleven setup checks
 *   node out/probe/copilot.cjs --live-setup --only C-1,C-4 "$S"      # rerun single checks
 *   node out/probe/copilot.cjs --live-tools "$S"       # TOOL PROBE (slice 214a, B3): waldo, once, from a normal Terminal, 30 custom tools and a long system message
 *   node out/probe/copilot.cjs --live-handover "$S"    # HANDOVER PROBE (slice 84a, M1): waldo, once, from a normal Terminal, three checks of the carried conversation
 *
 * All modes run the runtime on a scratch HOME (`<S>/home`), a scratch COPILOT_HOME (`<S>/copilot-home`) and a scratch cache
 * (`<S>/cache`); neither touches the real `~/.copilot`, `~/.config/gh`, `~/Library/Caches/copilot`, `~/.claude`, `~/.dozer` or
 * `~/.clauth`, never reads `config.json` (existence and size only), never prints a token, a login in full or an answer longer than 40
 * characters. The default mode never runs `security` (the keychain is read only in live mode, decision 114) and never starts a login.
 */
import { spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { deflateSync } from 'node:zlib'
import { copilotRuntimeArgs } from '../src/main/copilot/args'
import { createCopilotClient, stopCopilotClient, type CopilotClient } from '../src/main/copilot/client'
import { buildCopilotEnv, ensureCopilotGhStub } from '../src/main/copilot/env'
import { PINNED_COPILOT_RUNTIME_VERSION, copilotRuntimePackage } from '../src/main/copilot/runtime'
import { checkCopilotScratch, keychainState, maskLogin, type KeychainRun, type KeychainState } from './probe-copilot-common'
import { HANDOVER_CHECK_IDS, liveModeConflict, runHandoverChecks } from './probe-copilot-handover'
import { IMAGE_CHECK_IDS, runImageChecks } from './probe-copilot-image'
import { runOperatorToolChecks } from './probe-operator-tools'
import { parseSetupOnly, runSetupChecks, type SetupCheckContext, type SetupCheckId } from './probe-copilot-setup'
import { commandLineOf, countsLine, descendantPids, parseOnly, runSessionChecks, runTurn, signOutFailed, treeHolds, type SessionCheckContext, type SessionCheckId } from './probe-copilot-sessions'
import { FIXTURE_MARKER, check, diffTrees, exitCode, hashTree, isObject, refuseInSession, scrub, timed } from './probe-panel-common'

type Obj = Record<string, any>
const obj = (v: unknown): Obj => (isObject(v) ? (v as Obj) : {})
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : [])
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const short = (text: string, max = 40): string => (text.length > max ? text.slice(0, max) + '...' : text)
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
// RPC error messages are not secrets (every printed line still goes through scrub()); 200 characters keep the cause readable.
const errText = (e: unknown): string => short(e instanceof Error ? e.message : String(e), 200)
const CALL_MS = 30_000

const argv = process.argv.slice(2)
const live = argv.includes('--live')
const liveSessions = argv.includes('--live-sessions')
const liveSetup = argv.includes('--live-setup')
const liveHandover = argv.includes('--live-handover')
const liveImage = argv.includes('--live-image')
const liveTools = argv.includes('--live-tools')
const onlyAt = argv.indexOf('--only')
const scratchArg = argv.find((a, i) => !a.startsWith('--') && !(onlyAt >= 0 && i === onlyAt + 1))
const USAGE = 'usage: node out/probe/copilot.cjs [--live | --live-sessions [--only S-1,S-3] | --live-setup [--only C-1,C-3]] <scratch folder under /tmp>'
// Slice 84a: the handover mode has its own line below the first, so the line of the other modes stays as it was.
const USAGE_ALL = `${USAGE}\n       node out/probe/copilot.cjs --live-handover <scratch folder under /tmp>\n       node out/probe/copilot.cjs --live-image <scratch folder under /tmp>\n       node out/probe/copilot.cjs --live-tools <scratch folder under /tmp>`
// The argument checks run before the refusal and before anything is created (slice 72, B1.1).
let only: SessionCheckId[] = parseOnly(undefined) as SessionCheckId[]
let setupOnly: SetupCheckId[] = parseSetupOnly(undefined) as SetupCheckId[]
if (onlyAt >= 0) {
  // `--only` belongs to the mode that has ids: S-n to --live-sessions, C-n to --live-setup; anything else is a usage error.
  const parsed = liveSessions ? parseOnly(argv[onlyAt + 1]) : liveSetup ? parseSetupOnly(argv[onlyAt + 1]) : 'invalid'
  if (parsed === 'invalid' || argv[onlyAt + 1] === undefined || argv[onlyAt + 1]?.startsWith('--')) {
    console.error(USAGE_ALL)
    process.exit(2)
  }
  if (liveSessions) only = parsed as SessionCheckId[]
  else setupOnly = parsed as SetupCheckId[]
}
if (!scratchArg || liveModeConflict(argv)) {
  console.error(USAGE_ALL)
  process.exit(2)
}

// Live modes first: nothing is wiped, set or redirected before a session is refused (they need a normal Terminal, by waldo).
if (live || liveSessions || liveSetup || liveHandover || liveImage || liveTools) {
  try {
    refuseInSession()
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e))
    process.exit(1)
  }
}

// ---------------------------------------------------------------- scratch

const root = checkCopilotScratch(scratchArg)
if (existsSync(root) && readdirSync(root).includes(FIXTURE_MARKER)) {
  for (const name of readdirSync(root)) rmSync(join(root, name), { recursive: true, force: true })
}
const dirs = {
  home: join(root, 'home'),
  copilotHome: join(root, 'copilot-home'),
  cache: join(root, 'cache'),
  work: join(root, 'work'),
  fx: join(root, 'fx')
}
const copilotHomeB = join(root, 'copilot-home-b')
for (const d of Object.values(dirs)) mkdirSync(d, { recursive: true })
if (live) mkdirSync(copilotHomeB, { recursive: true })
writeFileSync(join(root, FIXTURE_MARKER), 'made by scripts/probe-copilot.ts; safe to delete\n')

// Every printed line goes through scrub(); in live mode the same lines go to a file waldo can send.
const liveFile = join(root, liveTools ? 'probe-copilot-tools.txt' : liveImage ? 'probe-copilot-image.txt' : liveHandover ? 'probe-copilot-handover.txt' : liveSetup ? 'probe-copilot-setup.txt' : liveSessions ? 'probe-copilot-sessions.txt' : 'probe-copilot-live.txt')
const realLog = console.log.bind(console)
console.log = (...parts: unknown[]): void => {
  const line = scrub(parts.map(String).join(' '), root)
  realLog(line)
  if (live || liveSessions || liveSetup || liveHandover || liveImage || liveTools) appendFileSync(liveFile, line + '\n')
}
const say = (line: string): void => console.log(line)

// ---------------------------------------------------------------- helpers

const repo = process.cwd()
const runtimePath = join(repo, 'node_modules', copilotRuntimePackage(process.platform, process.arch), 'prebuilds', `darwin-${process.arch}`, 'copilot-runtime')
const fixturePath = join(repo, 'scripts', 'probe-codex-mcp-fixture.mjs')
const httpFixturePath = join(repo, 'scripts', 'probe-codex-mcp-http-fixture.mjs')
const realCacheDir = join(homedir(), 'Library', 'Caches', 'copilot')

function envFor(copilotHome: string): Record<string, string> {
  // Decision 753: the same refusing gh stand-in the app uses, first on the PATH (the runtime asks gh for the user's token after a login).
  const binDir = join(root, 'copilot-bin')
  ensureCopilotGhStub(binDir)
  return buildCopilotEnv({ base: { HOME: dirs.home, PATH: process.env['PATH'], LANG: 'en_US.UTF-8' }, copilotHome, cacheHome: dirs.cache, binDir })
}
const clients: CopilotClient[] = []
function newClient(copilotHome: string): CopilotClient {
  const client = createCopilotClient({ runtimePath, copilotHome, cwd: dirs.work, version: '0.0.0-probe', env: envFor(copilotHome) })
  clients.push(client)
  return client
}

const realRun: KeychainRun = (command, args) => {
  const r = spawnSync(command, args, { encoding: 'utf8' })
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' }
}

/** Child pids of the probe whose command line holds `copilot-runtime`. Prints nothing. */
function runtimePids(): number[] {
  const r = spawnSync('pgrep', ['-P', String(process.pid), '-f', 'copilot-runtime'], { encoding: 'utf8' })
  return r.stdout.split('\n').map((s) => Number(s.trim())).filter((n) => Number.isInteger(n) && n > 0)
}

/** Names of the files under a folder, top two levels (no content). */
function names(dir: string): string[] {
  const out: string[] = []
  if (!existsSync(dir)) return out
  for (const a of readdirSync(dir).sort()) {
    out.push(a)
    const p = join(dir, a)
    if (statSync(p).isDirectory()) for (const b of readdirSync(p).sort()) out.push(`${a}/${b}`)
  }
  return out
}
const sizeOf = (p: string): number | null => (existsSync(p) ? statSync(p).size : null)

// ---------------------------------------------------------------- default mode

async function defaultMode(): Promise<void> {
  const homeBefore = hashTree(dirs.home)
  const realCacheBefore = existsSync(realCacheDir)
  const client = newClient(dirs.copilotHome)

  // D-1
  let started = false
  try {
    await client.start()
    started = true
  } catch (e) {
    check('D-1', false, `start failed: ${errText(e)}`, true)
  }
  if (started) {
    const status = await timed(() => client.getStatus(), CALL_MS)
    const value = obj(status.value)
    const version = str(value['version'])
    check('D-1', status.outcome === 'answered' && version === PINNED_COPILOT_RUNTIME_VERSION && value['protocolVersion'] === 3, `version ${version || status.outcome} protocol ${String(value['protocolVersion'])}`, true)

    // D-2: the argument names after the runtime's path.
    const pids = runtimePids()
    if (pids.length === 0) check('D-2', false, 'no copilot-runtime child found', true)
    else {
      const line = commandLineOf(pids[0] as number)
      const tokens = line.split(/\s+/)
      const at = tokens.findIndex((t) => t.endsWith('copilot-runtime'))
      const after = at >= 0 ? tokens.slice(at + 1) : []
      const flags = after.filter((t) => t.startsWith('--'))
      const want = ['--no-remote-export', '--headless', '--no-auto-update', '--log-level', '--stdio']
      const ok = after.length === 6 && want.every((w) => flags.includes(w)) && flags.length === want.length && after[after.indexOf('--log-level') + 1] === 'error'
      check('D-2', ok, `arguments: ${flags.join(' ')} (${copilotRuntimeArgs().join(' ')} is ours)`, true)
    }

    // D-3
    const auth = await timed(() => client.getAuthStatus(), CALL_MS)
    const a = obj(auth.value)
    check('D-3', auth.outcome === 'answered' && a['isAuthenticated'] === false, a['isAuthenticated'] === false ? 'isAuthenticated false' : `${auth.outcome} authType ${str(a['authType'])} login ${maskLogin(str(a['login']))}`, true)

    // D-4
    const rpc = obj(client.rpc)
    const cur = await timed(() => rpc['account'].getCurrentAuth(), CALL_MS)
    const users = await timed(() => rpc['account'].getAllUsers(), CALL_MS)
    const userList = obj(users.value)
    const count = Array.isArray(users.value) ? users.value.length : arr(userList['users']).length
    check('D-4', true, `getCurrentAuth ${cur.outcome === 'answered' ? 'answered' : cur.outcome + ' ' + short(cur.error ?? '')}; getAllUsers ${users.outcome === 'answered' ? `answered, ${count} user(s)` : users.outcome + ' ' + short(users.error ?? '')}`, false)

    // D-5
    const models = await timed(() => client.listModels(), CALL_MS)
    check('D-5', true, models.outcome === 'answered' ? `listModels answered, ${arr(models.value).length} model(s)` : `listModels ${models.outcome}: ${short(models.error ?? '')}`, false)

    // D-6: a session with a stdio MCP server whose env holds a secret; the secret must be in no file and no command line.
    const secret = randomBytes(16).toString('hex')
    let listed = ''
    let fxStarted = ''
    const created = await timed(
      async () => {
        const session: any = await (client as any).createSession({
          workingDirectory: dirs.work,
          onPermissionRequest: () => ({ kind: 'reject' }),
          mcpServers: { fx: { type: 'stdio', command: process.execPath, args: [fixturePath, dirs.fx], env: { FX_SECRET: secret }, tools: ['*'] } }
        })
        const until = Date.now() + 20_000
        while (Date.now() < until) {
          const list = obj(await session.rpc.mcp.list())
          const fx = arr(list['servers']).find((s) => obj(s)['name'] === 'fx')
          if (fx) listed = `fx ${str(obj(fx)['status'])}`
          if (existsSync(join(dirs.fx, 'fx-started.json'))) break
          await sleep(500)
        }
        try {
          await session.rpc.mcp.listTools({ serverName: 'fx' }).then((t: unknown) => {
            listed += arr(obj(t)['tools']).some((x) => str(obj(x)['name']).includes('fx_echo')) ? ' fx_echo' : ''
          })
        } catch {
          /* listTools is not part of the check */
        }
        return session
      },
      40_000
    )
    if (existsSync(join(dirs.fx, 'fx-started.json'))) fxStarted = String(obj(JSON.parse(readFileSync(join(dirs.fx, 'fx-started.json'), 'utf8')))['secretSha256'])
    const expectedSha = createHash('sha256').update(secret).digest('hex')
    const inFiles = treeHolds(dirs.copilotHome, secret) || treeHolds(dirs.cache, secret)
    const watched = [...runtimePids(), ...descendantPids(runtimePids())]
    const inArgs = watched.some((pid) => commandLineOf(pid).includes(secret))
    check(
      'D-6',
      !inFiles && !inArgs,
      `${created.outcome === 'answered' ? 'created' : `${created.outcome}: ${short(created.error ?? '')}`}; ${listed || 'fx not listed'}; fx-started.json ${fxStarted ? (fxStarted === expectedSha ? 'holds the sha256 of the secret' : 'holds another hash') : 'absent'}; secret in files: ${inFiles ? 'YES' : 'no'}; secret in command lines: ${inArgs ? 'YES' : 'no'}`,
      true
    )
    if (created.outcome === 'answered') {
      try {
        await (created.value as any).disconnect()
      } catch {
        /* the session ends with the client */
      }
    }
  }

  // D-7
  const homeAfter = hashTree(dirs.home)
  const homeDiff = diffTrees(homeBefore, homeAfter)
  const realCacheAfter = existsSync(realCacheDir)
  check(
    'D-7',
    homeDiff.length === 0 && !(realCacheAfter && !realCacheBefore),
    `scratch home changes: ${homeDiff.length}${homeDiff.length ? ` [${homeDiff.map((l) => l.replace(/\s+/g, ' ')).join('; ')}]` : ''}; ~/Library/Caches/copilot before ${realCacheBefore ? 'present' : 'absent'}, after ${realCacheAfter ? 'present' : 'absent'}; copilot-home: [${names(dirs.copilotHome).join(', ')}]; cache: [${names(dirs.cache).join(', ')}]`,
    true
  )

  // D-8: the keychain is read only in live mode (decision 114); `security` is never run here.
  say('SKIP D-8 keychain is read only in live mode')

  // D-9
  const t0 = Date.now()
  const stopped = await Promise.race([stopCopilotClient(client).then(() => true), sleep(10_000).then(() => false)])
  await sleep(300)
  const left = runtimePids()
  check('D-9', stopped && left.length === 0, `stopped ${stopped ? 'in ' + (Date.now() - t0) + ' ms' : 'NOT within 10 s'}; runtime children left: ${left.length}`, true)
}

// ---------------------------------------------------------------- live mode

const pngRed16 = (): Buffer => {
  // A 16x16 solid red PNG, built from scratch.
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc = (b: Buffer): number => {
    let c = 0xffffffff
    for (const x of b) c = (crcTable[(c ^ x) & 0xff] as number) ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const td = Buffer.concat([Buffer.from(type), data])
    const c = Buffer.alloc(4)
    c.writeUInt32BE(crc(td))
    return Buffer.concat([len, td, c])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(16, 0)
  ihdr.writeUInt32BE(16, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: 16 }, () => [255, 0, 0]).flat())])
  const raw = Buffer.concat(Array.from({ length: 16 }, () => row))
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

async function confirm(): Promise<void> {
  say('This signs a scratch Copilot home in to your GitHub account, runs a few short turns (about 5 premium requests) and signs out again.')
  say('Your own ~/.copilot, your gh login and the keychain item copilot-cli are not used.')
  say('Press Enter to continue, Ctrl+C to stop.')
  const rl = createInterface({ input: process.stdin })
  await new Promise<void>((resolve) => rl.once('line', () => resolve()))
  rl.close()
}

// ---------------------------------------------------------------- shared login and sign-out (slice 72, B2)

let loggedIn = false
let loginAttempted = false

/**
 * The browser login of live mode L-1 (also the login of `--live-sessions`): web, then device code, consent `allow`. The flow runs on
 * `loginSession` (a session on `client`; one is made when none is given). `line` is the detail of the L-1 line, also when it failed.
 */
async function signIn(client: CopilotClient, loginSession?: any): Promise<{ ok: boolean; line: string }> {
  const sessionA: any = loginSession ?? (await (client as any).createSession({ workingDirectory: dirs.work, onPermissionRequest: () => ({ kind: 'reject' }), streaming: true }))
  const steps: string[] = []
  let method = ''
  let finalStatus = ''
  let consent = 'none'
  const WEB_BUDGET_MS = 10 * 60_000
  const DEVICE_MIN_MS = 5 * 60_000
  const tryLogin = async (m: 'web' | 'device-code', budgetMs: number): Promise<boolean> => {
    loginAttempted = true
    const deadline = Date.now() + budgetMs
    const left = (): number => Math.max(1000, deadline - Date.now())
    const begun = await timed(() => sessionA.rpc.accounts.login.begin({ kind: 'githubDotCom', method: m }), left())
    if (begun.outcome !== 'answered') {
      steps.push(`${m}: begin ${begun.outcome}${begun.error ? ': ' + short(begun.error, 200) : ''}`)
      return false
    }
    let step = obj(obj(begun.value)['step'])
    const flowId = str(obj(begun.value)['flowId'])
    // A flow that did not finish is cancelled (errors are printed, never thrown), so no port or code stays open.
    const cancel = async (): Promise<void> => {
      const c = await timed(() => sessionA.rpc.accounts.login.cancel({ flowId }), 15_000)
      steps.push(`${m}: cancel ${c.outcome}${c.error ? ': ' + short(c.error, 200) : ''}`)
    }
    while (Date.now() < deadline) {
      const kind = str(step['kind'])
      steps.push(`${m}:${kind}`)
      if (kind === 'open-url') {
        let host = ''
        try {
          host = new URL(str(step['url'])).host
        } catch {
          /* no host */
        }
        say(`L-1 opening the browser for host ${host}`)
        spawnSync('/usr/bin/open', [str(step['url'])])
      } else if (kind === 'device-code') {
        say(`L-1 device code ${str(step['userCode'])} at ${str(step['verificationUri'])}`)
      } else if (kind === 'error') {
        steps.push(`error: ${short(str(step['message']), 80)}`)
        await cancel()
        return false
      } else if (kind === 'completed') {
        let result = obj(step['result'])
        finalStatus = str(result['status'])
        if (finalStatus === 'needs-account-selection') {
          // Printed as a step, never counted as success; only the number of accounts offered, no names.
          steps.push(`needs-account-selection (${arr(result['accounts']).length} account(s) offered)`)
          await cancel()
          return false
        }
        if (finalStatus === 'needs-plaintext-consent') {
          // The runtime's own answer is the literal `allow` (strings of runtime.node, next to needs-plaintext-consent); any other
          // input counts as declined and ends the flow (M1 run 1: `yes` gave completed/declined), so only one input is ever tried.
          for (const input of [process.env.DOZER_PROBE_CONSENT ?? 'allow']) {
            const adv = await timed(() => sessionA.rpc.accounts.login.advance({ flowId, input }), left())
            if (adv.outcome !== 'answered') {
              steps.push(`consent ${input}: ${adv.outcome === 'rejected' ? 'error ' : ''}${short(adv.error ?? adv.outcome, 200)}`)
              continue
            }
            step = obj(adv.value)
            result = obj(step['result'])
            steps.push(`consent ${input}:${str(step['kind'])}${str(result['status']) ? '/' + str(result['status']) : ''}`)
            if (str(step['kind']) === 'completed' && str(result['status']) === 'completed') {
              consent = input
              finalStatus = 'completed'
              break
            }
          }
        }
        if (finalStatus !== 'completed') await cancel()
        return finalStatus === 'completed'
      }
      const adv = await timed(() => sessionA.rpc.accounts.login.advance({ flowId }), left())
      if (adv.outcome !== 'answered') {
        steps.push(`${m}: advance ${adv.outcome}${adv.error ? ': ' + short(adv.error, 200) : ''}`)
        await cancel()
        return false
      }
      step = obj(adv.value)
    }
    steps.push(`${m}: timeout`)
    await cancel()
    return false
  }
  const loginStart = Date.now()
  loggedIn = await tryLogin('web', WEB_BUDGET_MS)
  method = 'web'
  if (!loggedIn) {
    say('L-1 the web flow did not finish; trying the device code')
    loggedIn = await tryLogin('device-code', Math.max(DEVICE_MIN_MS, WEB_BUDGET_MS - (Date.now() - loginStart)))
    method = 'device-code'
  }
  return { ok: loggedIn, line: `steps ${steps.join(' > ')}; method ${loggedIn ? method : 'none'}; final status ${finalStatus || 'none'}; consent input ${consent}` }
}

/**
 * One sign-out, whatever the login said: a half-finished flow may have stored something. Returns the lines it would print (its result
 * or its error). Signs out every user this home holds (by selectionId), else the active one; no user means nothing to sign out.
 */
async function signOut(client: CopilotClient): Promise<string[]> {
  const lines: string[] = []
  let ids: string[] = []
  try {
    ids = arr(await (client.rpc as any).account.getAllUsers()).map((u) => str(obj(u)['selectionId'])).filter((id) => id !== '')
  } catch (e) {
    lines.push(`L-11 getAllUsers: ${errText(e)}`)
  }
  if (ids.length === 0 && !loggedIn) {
    lines.push('L-11 logout: no user stored in this home, nothing to sign out')
    return lines
  }
  for (const selectionId of ids.length > 0 ? ids : ['']) {
    try {
      await (client.rpc as any).account.logout(selectionId ? { selectionId } : {})
      lines.push('L-11 logout answered')
    } catch (e) {
      lines.push(`L-11 logout: ${errText(e)}`)
    }
  }
  return lines
}

const STILL_LOGGED_IN = 'The scratch home still holds your GitHub login: move <S> to the Trash.'
let interrupted = false
/** Set by the sessions mode once its sign-out ran (S-16, the `finally` or Ctrl+C), so no second one starts. */
let signedOut = false

/**
 * A sign-out on a NEW client: Ctrl+C in a Terminal also interrupts the runtime of every client (same process group), so a client that
 * existed before the signal talks to a dead runtime. The fresh runtime starts after the signal and survives.
 */
async function signOutFresh(): Promise<string[]> {
  const fresh = newClient(dirs.copilotHome)
  try {
    await fresh.start()
    return await signOut(fresh)
  } catch (e) {
    return [`L-11 fresh client: ${errText(e)}`]
  } finally {
    await stopCopilotClient(fresh)
  }
}

interface SignOutResult {
  lines: string[]
  /** The sign-out did not succeed, also after the retry on a fresh client. */
  failed: boolean
}
/** The sign-out in progress (or the last one), so Ctrl+C waits for it instead of starting a second one on the same home. */
let pendingSignOut: Promise<SignOutResult> | null = null
function trackSignOut(run: Promise<SignOutResult>): Promise<SignOutResult> {
  const tracked = run.then(
    (result) => {
      signedOut = true
      return result
    },
    (e) => {
      signedOut = true
      return { lines: [`L-11 ${errText(e)}`], failed: true }
    }
  )
  pendingSignOut = tracked
  return tracked
}

/** `signOut` on `client`; when it reports a failure (or the client is dead), once more on a fresh client; a second failure says where the login is. */
async function signOutRetried(client: CopilotClient): Promise<SignOutResult> {
  let lines: string[]
  try {
    lines = await signOut(client)
  } catch (e) {
    lines = [`L-11 ${errText(e)}`]
  }
  if (!signOutFailed(lines)) return { lines, failed: false }
  const again = await signOutFresh()
  lines.push('L-11 retried on a fresh client', ...again)
  const failed = signOutFailed(again)
  if (failed) say(STILL_LOGGED_IN.replace('<S>', root))
  return { lines, failed }
}

/**
 * One Ctrl+C handler for every live mode. A sign-out already running is awaited (never a second one on the same home); a fresh-client
 * sign-out starts only when none ran, or the one that ran reported a failure. Then every client is stopped and the process exits (130).
 */
function installInterrupt(): void {
  process.once('SIGINT', () => {
    interrupted = true
    void (async () => {
      say('Interrupted: signing the scratch home out.')
      let needFresh = loginAttempted && !signedOut
      if (pendingSignOut) needFresh = (await pendingSignOut).failed
      if (needFresh) {
        const lines = await signOutFresh()
        for (const line of lines) say(line)
        if (signOutFailed(lines)) say(STILL_LOGGED_IN.replace('<S>', root))
      }
      for (const c of clients) await stopCopilotClient(c)
      process.exit(130)
    })()
  })
}

async function liveMode(): Promise<void> {
  await confirm()
  installInterrupt()
  const keychain: KeychainState[] = [keychainState(realRun)]
  const client = newClient(dirs.copilotHome)
  let sessionA: any

  try {
    await client.start()
    const reject = (): Obj => ({ kind: 'reject' })
    sessionA = await (client as any).createSession({ workingDirectory: dirs.work, onPermissionRequest: reject, streaming: true })

    // L-1
    const login = await signIn(client, sessionA)
    // Always printed, also when the login failed: the message is the answer we need.
    check('L-1', login.ok, login.line, true)
    if (!login.ok) return

    // L-2
    const auth = obj(await client.getAuthStatus())
    keychain.push(keychainState(realRun))
    const users = await timed(() => (client.rpc as any).account.getAllUsers(), CALL_MS)
    const userCount = Array.isArray(users.value) ? users.value.length : arr(obj(users.value)['users']).length
    const cfg = join(dirs.copilotHome, 'config.json')
    check(
      'L-2',
      true,
      `authType ${str(auth['authType'])}, login ${maskLogin(str(auth['login']))}, host ${str(auth['host'])}; keychain before ${keychain[0]?.exists ? 'exists' : 'absent'}, after ${keychain[1]?.exists ? 'exists' : 'absent'}, mdat ${keychain[0]?.mdat === keychain[1]?.mdat ? 'unchanged' : 'CHANGED'}; config.json ${existsSync(cfg) ? `exists, ${sizeOf(cfg)} bytes` : 'absent'}; users ${userCount}`,
      false
    )

    // L-3
    const models = await timed(() => client.listModels(), CALL_MS)
    if (models.outcome === 'answered') {
      for (const m of arr(models.value)) {
        const mo = obj(m)
        say(`L-3 ${str(mo['id'])} multiplier ${String(obj(mo['billing'])['multiplier'])} efforts [${arr(mo['supportedReasoningEfforts']).join(',')}] default ${str(mo['defaultReasoningEffort'])} vision ${String(obj(obj(mo['capabilities'])['supports'])['vision'])} policy ${str(obj(mo['policy'])['state'])}`)
      }
    } else say(`L-3 listModels ${models.outcome}: ${short(models.error ?? '', 80)}`)

    // L-4
    const quotaLine = (quota: Obj): string[] =>
      Object.entries(obj(quota['quotaSnapshots'])).map(([type, q]) => {
        const o = obj(q)
        return `${type} entitlement ${String(o['entitlementRequests'])} used ${String(o['usedRequests'])} remaining% ${String(o['remainingPercentage'])} unlimited ${String(o['isUnlimitedEntitlement'])} reset ${str(o['resetDate'])}`
      })
    const quota1 = await timed(() => (client.rpc as any).account.getQuota({}), CALL_MS)
    const used1: Record<string, unknown> = {}
    if (quota1.outcome === 'answered') {
      for (const l of quotaLine(obj(quota1.value))) say(`L-4 ${l}`)
      for (const [t, q] of Object.entries(obj(obj(quota1.value)['quotaSnapshots']))) used1[t] = obj(q)['usedRequests']
    } else say(`L-4 getQuota ${quota1.outcome}: ${short(quota1.error ?? '', 80)}`)

    // L-5: home B must not see home A's login.
    const clientB = newClient(copilotHomeB)
    try {
      await clientB.start()
      const authB = obj(await clientB.getAuthStatus())
      check('L-5', authB['isAuthenticated'] === false, `home B isAuthenticated ${String(authB['isAuthenticated'])}`, false)
    } catch (e) {
      check('L-5', false, `home B: ${errText(e)}`, false)
    } finally {
      await stopCopilotClient(clientB)
    }

    // L-6
    const t6 = await runTurn(sessionA, { prompt: 'Reply with the single word OK.' })
    let titleSeen = t6.types.has('session.title_changed')
    if (!titleSeen) {
      // The title arrives after the turn: wait up to 30 s more for it.
      const until = Date.now() + 30_000
      const off = sessionA.on((event: Obj) => {
        if (str(event['type']) === 'session.title_changed') titleSeen = true
      })
      while (!titleSeen && Date.now() < until) await sleep(500)
      if (typeof off === 'function') off()
    }
    say(`L-6 events ${countsLine(t6.counts)}; message_delta ${t6.types.has('assistant.message_delta') ? 'arrived' : 'absent'}; text "${short(t6.text)}"; usage fields [${t6.usageFields.join(',')}]; title_changed ${titleSeen ? 'yes' : 'no within 30 s'}; idle ${t6.idle}`)

    // L-7: a permission handler that prints the request kinds.
    const kinds: string[] = []
    const permSession: any = await (client as any).createSession({
      workingDirectory: dirs.work,
      streaming: true,
      onPermissionRequest: (request: Obj) => {
        kinds.push(`${str(request['kind'])}{${Object.keys(request).sort().join(',')}}`)
        return { kind: ['write', 'shell'].includes(str(request['kind'])) ? 'approve-once' : 'reject' }
      }
    })
    const t7 = await runTurn(permSession, { prompt: 'Create a file named probe.txt that contains the word probe, in the current folder.' })
    say(`L-7 requests [${kinds.join(' ')}]; answers approve-once/reject accepted: ${t7.idle ? 'yes (turn finished)' : 'turn did not finish'}; work/probe.txt ${existsSync(join(dirs.work, 'probe.txt')) ? 'exists' : 'absent'}`)
    await permSession.disconnect?.().catch(() => {})

    // L-8: plan mode.
    const planSeen: string[] = []
    const planBefore = hashTree(dirs.work)
    const planSession: any = await (client as any).createSession({
      workingDirectory: dirs.work,
      streaming: true,
      onPermissionRequest: reject,
      onExitPlanModeRequest: (request: Obj) => {
        planSeen.push(`exit_plan_mode{${Object.keys(request).sort().join(',')}} actions [${arr(request['actions']).join('|')}]`)
        const first = arr(request['actions']).find((x) => x !== request['recommendedAction'])
        return { approved: false, selectedAction: first !== undefined ? first : arr(request['actions'])[0], feedback: 'probe: not now' }
      },
      onUserInputRequest: (request: Obj) => {
        planSeen.push(`user_input{${Object.keys(request).sort().join(',')}}`)
        const choice = arr(request['choices'])[0]
        return { answer: choice !== undefined ? String(choice) : 'probe', wasFreeform: choice === undefined }
      }
    })
    let planMode = 'rpc.mode.set'
    try {
      await planSession.rpc.mode.set({ mode: 'plan' })
    } catch (e) {
      planMode = `rpc.mode.set failed (${errText(e)}); using agentMode`
    }
    const t8 = await runTurn(planSession, { prompt: 'Plan how to add a README to this folder. Do not change anything.', ...(planMode === 'rpc.mode.set' ? {} : { agentMode: 'plan' }) })
    const planAfter = hashTree(dirs.work)
    say(`L-8 via ${planMode}; requests [${planSeen.join(' ; ')}]; events ${countsLine(t8.counts)}; files changed: ${diffTrees(planBefore, planAfter).length}`)
    await planSession.disconnect?.().catch(() => {})

    // L-9: an image attachment on a new session.
    const png = join(dirs.fx, 'red.png')
    writeFileSync(png, pngRed16())
    try {
      const sessionPic: any = await (client as any).createSession({ workingDirectory: dirs.work, streaming: true, onPermissionRequest: reject })
      const t9 = await runTurn(sessionPic, { prompt: 'What colour is this picture? One word.', attachments: [{ type: 'file', path: png }] })
      say(`L-9 answer "${short(t9.text)}"; idle ${t9.idle}`)
      await sessionPic.disconnect?.().catch(() => {})
    } catch (e) {
      say(`L-9 error: ${errText(e)}`)
    }

    // L-10
    const quota2 = await timed(() => (client.rpc as any).account.getQuota({}), CALL_MS)
    if (quota2.outcome === 'answered') {
      for (const [t, q] of Object.entries(obj(obj(quota2.value)['quotaSnapshots']))) {
        const before = Number(used1[t])
        const after = Number(obj(q)['usedRequests'])
        say(`L-10 ${t} usedRequests ${Number.isFinite(before) && Number.isFinite(after) ? `${before} -> ${after} (change ${after - before})` : 'n/a'}`)
      }
    } else say(`L-10 getQuota ${quota2.outcome}: ${short(quota2.error ?? '', 80)}`)
    say(`L-10 session-state: [${names(join(dirs.copilotHome, 'session-state')).join(', ')}]`)
  } finally {
    // L-11: signed out once whenever a login was attempted (also when the run stopped early or the login failed).
    if (loginAttempted && !interrupted) {
      const sizeBefore = sizeOf(join(dirs.copilotHome, 'config.json'))
      for (const line of (await trackSignOut(signOut(client).then((lines) => ({ lines, failed: signOutFailed(lines) })))).lines) say(line)
      let authAfter = 'unknown'
      try {
        authAfter = String(obj(await clients[0]?.getAuthStatus())['isAuthenticated'])
      } catch (e) {
        authAfter = errText(e)
      }
      keychain.push(keychainState(realRun))
      const last = keychain[keychain.length - 1]
      const sizeAfter = sizeOf(join(dirs.copilotHome, 'config.json'))
      say(`L-11 isAuthenticated ${authAfter}; config.json ${sizeBefore ?? 'absent'} -> ${sizeAfter ?? 'absent'} bytes; keychain ${last?.exists ? 'exists' : 'absent'}, mdat ${keychain[0]?.mdat === last?.mdat ? 'unchanged' : 'CHANGED'}`)
    }
    for (const c of clients) await stopCopilotClient(c)
    say('Paste the lines above into the Dozer session, or send the file.')
    say(`File: ${liveFile}`)
  }
}

// ---------------------------------------------------------------- session mode (slice 72)

let sessionsFailed = false

async function confirmSessions(): Promise<void> {
  const all = only.length === parseOnly(undefined).length
  if (all) {
    say('This signs a scratch Copilot home in to your GitHub account, runs sixteen short session checks (about 20-25 premium requests;')
    say('Autopilot may use a few more) and signs out again.')
  } else {
    say(`This signs a scratch Copilot home in to your GitHub account, runs ${only.length} session checks (${only.join(', ')}) and signs out again.`)
  }
  say('Your own ~/.copilot, your gh login and the keychain item copilot-cli are not used.')
  say('Press Enter to continue, Ctrl+C to stop.')
  const rl = createInterface({ input: process.stdin })
  await new Promise<void>((resolve) => rl.once('line', () => resolve()))
  rl.close()
}

async function sessionsMode(): Promise<void> {
  await confirmSessions()
  const first = newClient(dirs.copilotHome)
  /** The once-only sign-out of this mode, shared by S-16 and the `finally` (Ctrl+C has its own handler); retried on a fresh client. */
  const signOutOnce = async (client: CopilotClient): Promise<string[]> => {
    return (await trackSignOut(signOutRetried(client))).lines
  }
  const lastResort = async (): Promise<void> => {
    if (signedOut || interrupted || !loginAttempted) return
    for (const line of await signOutOnce(clients[clients.length - 1] ?? first)) say(`INFO S-0 sign-out ${line}`)
  }
  installInterrupt()
  const ctx: SessionCheckContext = {
    client: first,
    newClient,
    copilotHome: dirs.copilotHome,
    workOf: (id) => {
      const dir = join(dirs.work, id)
      mkdirSync(dir, { recursive: true })
      return dir
    },
    fixturePath,
    runtimePids,
    say,
    signOut: signOutOnce,
    binDir: join(root, 'copilot-bin'),
    cacheHome: dirs.cache
  }
  try {
    await first.start()
    const login = await signIn(first)
    if (!login.ok) {
      say(`FAIL S-0 ${login.line}`)
      sessionsFailed = true
      return
    }
    say(`INFO S-0 sign-in ${login.line}`)
    await runSessionChecks(ctx, only)
  } finally {
    await lastResort()
    for (const c of clients) await stopCopilotClient(c)
    say('Paste the lines above into the Dozer session, or send the file.')
    say(`File: ${liveFile}`)
  }
}

// ---------------------------------------------------------------- setup mode (slice 82a)

async function confirmSetup(): Promise<void> {
  say(`This signs a scratch Copilot home in to your GitHub account, runs ${setupOnly.length} setup checks (${setupOnly.join(', ')}) and signs out again.`)
  say('About 7-10 premium requests in all. Your own ~/.copilot, your gh login and the keychain item copilot-cli are not used.')
  say('Press Enter to continue, Ctrl+C to stop.')
  const rl = createInterface({ input: process.stdin })
  await new Promise<void>((resolve) => rl.once('line', () => resolve()))
  rl.close()
}

async function setupMode(): Promise<void> {
  await confirmSetup()
  const first = newClient(dirs.copilotHome)
  /** The once-only sign-out of this mode (the `finally`; Ctrl+C has its own handler); retried on a fresh client. */
  const signOutOnce = async (client: CopilotClient): Promise<string[]> => (await trackSignOut(signOutRetried(client))).lines
  const lastResort = async (): Promise<void> => {
    if (signedOut || interrupted || !loginAttempted) return
    for (const line of await signOutOnce(clients[clients.length - 1] ?? first)) say(`INFO C-0 sign-out ${line}`)
  }
  installInterrupt()
  const ctx: SetupCheckContext = {
    client: first,
    newClient,
    copilotHome: dirs.copilotHome,
    cacheHome: dirs.cache,
    root,
    workOf: (id) => {
      const dir = join(dirs.work, id)
      mkdirSync(dir, { recursive: true })
      return dir
    },
    fixturePath,
    httpFixturePath,
    runtimePids,
    say
  }
  try {
    await first.start()
    const login = await signIn(first)
    if (!login.ok) {
      say(`FAIL C-0 ${login.line}`)
      sessionsFailed = true
      return
    }
    say(`INFO C-0 sign-in ${login.line}`)
    await runSetupChecks(ctx, setupOnly)
  } finally {
    await lastResort()
    for (const c of clients) await stopCopilotClient(c)
    say('Paste the lines above into the Dozer session, or send the file.')
    say(`File: ${liveFile}`)
  }
}

// ---------------------------------------------------------------- handover mode (slice 84a)

async function confirmHandover(): Promise<void> {
  say(`This signs a scratch Copilot home in to your GitHub account, runs ${HANDOVER_CHECK_IDS.length} handover checks (${HANDOVER_CHECK_IDS.join(', ')}) and signs out again.`)
  say('About 3 premium requests. Your own ~/.copilot, your gh login and the keychain item copilot-cli are not used.')
  say('Press Enter to continue, Ctrl+C to stop.')
  const rl = createInterface({ input: process.stdin })
  await new Promise<void>((resolve) => rl.once('line', () => resolve()))
  rl.close()
}

async function handoverMode(): Promise<void> {
  await confirmHandover()
  const first = newClient(dirs.copilotHome)
  /** The once-only sign-out of this mode (the `finally`; Ctrl+C has its own handler); retried on a fresh client. */
  const signOutOnce = async (client: CopilotClient): Promise<string[]> => (await trackSignOut(signOutRetried(client))).lines
  const lastResort = async (): Promise<void> => {
    if (signedOut || interrupted || !loginAttempted) return
    for (const line of await signOutOnce(clients[clients.length - 1] ?? first)) say(`INFO H-0 sign-out ${line}`)
  }
  installInterrupt()
  const ctx: SessionCheckContext = {
    client: first,
    newClient,
    copilotHome: dirs.copilotHome,
    workOf: (id) => {
      const dir = join(dirs.work, id)
      mkdirSync(dir, { recursive: true })
      return dir
    },
    fixturePath,
    runtimePids,
    say,
    signOut: signOutOnce,
    binDir: join(root, 'copilot-bin'),
    cacheHome: dirs.cache
  }
  try {
    await first.start()
    const login = await signIn(first)
    if (!login.ok) {
      say(`FAIL H-0 ${login.line}`)
      sessionsFailed = true
      return
    }
    say(`INFO H-0 sign-in ${login.line}`)
    await runHandoverChecks(ctx)
  } finally {
    await lastResort()
    for (const c of clients) await stopCopilotClient(c)
    say('Paste the lines above into the Dozer session, or send the file.')
    say(`File: ${liveFile}`)
  }
}

// ---------------------------------------------------------------- image mode (slice 85 M1 follow-up)

async function confirmImage(): Promise<void> {
  say(`This signs a scratch Copilot home in to your GitHub account, runs ${IMAGE_CHECK_IDS.length} image checks (${IMAGE_CHECK_IDS.join(', ')}) and signs out again.`)
  say('About 1-2 premium requests, plus one picture if your account may make one. Your own ~/.copilot, your gh login and the keychain item copilot-cli are not used.')
  say('Press Enter to continue, Ctrl+C to stop.')
  const rl = createInterface({ input: process.stdin })
  await new Promise<void>((resolve) => rl.once('line', () => resolve()))
  rl.close()
}

async function imageMode(): Promise<void> {
  await confirmImage()
  const first = newClient(dirs.copilotHome)
  /** The once-only sign-out of this mode (the `finally`; Ctrl+C has its own handler); retried on a fresh client. */
  const signOutOnce = async (client: CopilotClient): Promise<string[]> => (await trackSignOut(signOutRetried(client))).lines
  const lastResort = async (): Promise<void> => {
    if (signedOut || interrupted || !loginAttempted) return
    for (const line of await signOutOnce(clients[clients.length - 1] ?? first)) say(`INFO I-0 sign-out ${line}`)
  }
  installInterrupt()
  const ctx: SessionCheckContext = {
    client: first,
    newClient,
    copilotHome: dirs.copilotHome,
    workOf: (id) => {
      const dir = join(dirs.work, id)
      mkdirSync(dir, { recursive: true })
      return dir
    },
    fixturePath,
    runtimePids,
    say,
    signOut: signOutOnce,
    binDir: join(root, 'copilot-bin'),
    cacheHome: dirs.cache
  }
  try {
    await first.start()
    const login = await signIn(first)
    if (!login.ok) {
      say(`FAIL I-0 ${login.line}`)
      sessionsFailed = true
      return
    }
    say(`INFO I-0 sign-in ${login.line}`)
    await runImageChecks(ctx)
  } finally {
    await lastResort()
    for (const c of clients) await stopCopilotClient(c)
    say('Paste the lines above into the Dozer session, or send the file.')
    say(`File: ${liveFile}`)
  }
}

// ---------------------------------------------------------------- tool mode (slice 214a, B3)

async function confirmTools(): Promise<void> {
  say('This signs a scratch Copilot home in to your GitHub account, runs one short turn with 30 test tools and a long system message')
  say('(about 1-2 premium requests) and signs out again.')
  say('Your own ~/.copilot, your gh login and the keychain item copilot-cli are not used.')
  say('Press Enter to continue, Ctrl+C to stop.')
  const rl = createInterface({ input: process.stdin })
  await new Promise<void>((resolve) => rl.once('line', () => resolve()))
  rl.close()
}

async function toolsMode(): Promise<void> {
  await confirmTools()
  const first = newClient(dirs.copilotHome)
  /** The once-only sign-out of this mode (the `finally`; Ctrl+C has its own handler); retried on a fresh client. */
  const signOutOnce = async (client: CopilotClient): Promise<string[]> => (await trackSignOut(signOutRetried(client))).lines
  const lastResort = async (): Promise<void> => {
    if (signedOut || interrupted || !loginAttempted) return
    for (const line of await signOutOnce(clients[clients.length - 1] ?? first)) say(`INFO O-0 sign-out ${line}`)
  }
  installInterrupt()
  const ctx: SessionCheckContext = {
    client: first,
    newClient,
    copilotHome: dirs.copilotHome,
    workOf: (id) => {
      const dir = join(dirs.work, id)
      mkdirSync(dir, { recursive: true })
      return dir
    },
    fixturePath,
    runtimePids,
    say,
    signOut: signOutOnce,
    binDir: join(root, 'copilot-bin'),
    cacheHome: dirs.cache
  }
  try {
    await first.start()
    const login = await signIn(first)
    if (!login.ok) {
      say(`FAIL O-0 ${login.line}`)
      sessionsFailed = true
      return
    }
    say(`INFO O-0 sign-in ${login.line}`)
    if (!(await runOperatorToolChecks(ctx))) sessionsFailed = true
  } finally {
    await lastResort()
    for (const c of clients) await stopCopilotClient(c)
    say('Paste the lines above into the Dozer session, or send the file.')
    say(`File: ${liveFile}`)
  }
}

// ---------------------------------------------------------------- run

async function main(): Promise<void> {
  try {
    if (liveTools) await toolsMode()
    else if (liveImage) await imageMode()
    else if (liveHandover) await handoverMode()
    else if (liveSetup) await setupMode()
    else if (liveSessions) await sessionsMode()
    else if (live) await liveMode()
    else await defaultMode()
  } catch (e) {
    check('probe', false, `unexpected error: ${errText(e)}`, true)
  } finally {
    for (const c of clients) await stopCopilotClient(c)
  }
  process.exit(sessionsFailed ? 1 : exitCode())
}
void main()

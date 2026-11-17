/**
 * Slice 82a: the checks of `scripts/probe-copilot.ts --live-setup` (eleven short checks of what a Copilot session does with the setup
 * slice 82b hands it: MCP servers over stdio and HTTP, an OAuth server, the shared instructions as a system message, project
 * instructions and hooks, skills, a skill run through `commands.invoke` and through a typed `/name`, a built-in command, a resume, and
 * where the secrets went).
 * Not a probe itself: it is bundled into `probe-copilot.ts`, which owns the scratch tree, the login and the sign-out, and hands them
 * over as a `SetupCheckContext`. Importing this file does nothing (the tests import the pure helpers).
 *
 * The coder never runs the live mode (decision 114); waldo does, once (M1a). Every session here is created with the shape 82b uses
 * (`mcpServers`, `mcpOAuthTokenStorage: 'in-memory'`, `onMcpAuthRequest`, `skillDirectories`) and with `enableConfigDiscovery: false`;
 * no session ever sends `trustWorkingDirectory` (P18). Nothing here prints a token, `config.json` content, a login in full, the
 * `FX_SECRET` or `FXH_KEY` value, or a file's content beyond 40 characters.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { stopCopilotClient, type CopilotClient } from '../src/main/copilot/client'
import { commandLineOf, countsLine, descendantPids, errText, runTurn, treeHolds, type Turn } from './probe-copilot-sessions'
import { hashTree, diffTrees, isObject, timed } from './probe-panel-common'

export const SETUP_CHECK_IDS = ['C-1', 'C-2', 'C-3', 'C-4', 'C-5', 'C-6', 'C-7', 'C-8', 'C-9', 'C-10', 'C-11'] as const
export type SetupCheckId = (typeof SETUP_CHECK_IDS)[number]

type Obj = Record<string, any>
const obj = (v: unknown): Obj => (isObject(v) ? (v as Obj) : {})
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : [])
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const short = (text: string, max = 40): string => (text.length > max ? text.slice(0, max) + '...' : text)
const flat = (text: string): string => text.replace(/\s+/g, ' ').trim()
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const yes = (b: boolean): string => (b ? 'yes' : 'no')

/** Whether `text` holds `word`, case ignored on both sides (the probe words carry a lowercase hex suffix, the answer may be in any case). */
export function hasWord(text: string, word: string): boolean {
  return text.toUpperCase().includes(word.toUpperCase())
}
const RPC_MS = 30_000
const TURN_MS = 180_000

// ---------------------------------------------------------------- pure helpers

/** `undefined` is every check; otherwise ids `C-1`..`C-11` comma separated, sorted by number, no duplicates; anything else is `'invalid'`. */
export function parseSetupOnly(value: string | undefined): SetupCheckId[] | 'invalid' {
  if (value === undefined) return [...SETUP_CHECK_IDS]
  const ids = value.split(',').map((x) => x.trim())
  const known = SETUP_CHECK_IDS as readonly string[]
  if (ids.some((id) => !known.includes(id))) return 'invalid'
  return SETUP_CHECK_IDS.filter((id) => ids.includes(id))
}

/**
 * C-4's system message: lines `Filler line <n>.` until at least `bytes` bytes are written (each line and its line break counted), then
 * `lastLine` without a line break after it. So the text is within `bytes` plus the last line, and only the last line is not filler.
 */
export function fillerInstructions(bytes: number, lastLine: string): string {
  const lines: string[] = []
  let size = 0
  for (let n = 1; size < bytes; n += 1) {
    const line = `Filler line ${n}.`
    lines.push(line)
    size += Buffer.byteLength(line) + 1
  }
  lines.push(lastLine)
  return lines.join('\n')
}

/** Probe P-a: only the probe's own two fixture servers may be approved; the built-in `github` server (it would act on the real account) and everything else is rejected. */
export function mayApproveMcp(serverName: unknown): boolean {
  return serverName === 'fx' || serverName === 'fxh'
}

/** Every printed line: each secret value is replaced by `<secret>` (an empty secret is ignored). */
export function maskSecrets(line: string, secrets: readonly string[]): string {
  return secrets.reduce((text, secret) => (secret === '' ? text : text.split(secret).join('<secret>')), line)
}

const under = (path: string, root: string): boolean => root !== '' && (path === root || path.startsWith(root.endsWith(sep) ? root : root + sep))

/** C-6: where a skill's `SKILL.md` sits: under the skill root of the probe, under the project's folder, or somewhere else (or no path). */
export function skillRootOf(path: string, roots: { skills: string; project: string }): 'skills-root' | 'project' | 'other' {
  if (path === '') return 'other'
  if (under(path, roots.skills)) return 'skills-root'
  if (under(path, roots.project)) return 'project'
  return 'other'
}

// ---------------------------------------------------------------- context

export interface SetupCheckContext {
  client: CopilotClient
  newClient(copilotHome: string): CopilotClient
  copilotHome: string
  /** `<S>/cache`, searched for the secrets (C-11). */
  cacheHome: string
  /** `<S>`, where the checks put `skills-root` and the fixtures' folders. */
  root: string
  /** `<S>/work/C-<n>`, created. */
  workOf(id: SetupCheckId): string
  /** The stdio fixture (`scripts/probe-codex-mcp-fixture.mjs`). */
  fixturePath: string
  /** The HTTP fixture (`scripts/probe-codex-mcp-http-fixture.mjs`). */
  httpFixturePath: string
  runtimePids(): number[]
  say(line: string): void
}

interface PermissionLog {
  kind: string
  path?: string
}

interface Fixtures {
  skillsRoot: string
  /** The folders a session may report the skill under (the scratch path and its real path; macOS `/tmp` is `/private/tmp`). */
  skillsRoots: string[]
  r: string
  fxDir: string
  fxhDir: string
  fxpDir: string
  /** The same stdio server planted in `.github/mcp.json` (probe P-b), with its own folder so the two files can be told apart. */
  fxpGhDir: string
  fxSecret: string
  fxhKey: string
  fxhUrl: string
  skillsBefore: Record<string, string>
}

interface Server {
  name: string
  status: string
  source: string
  error: string
}

interface C1State {
  session: any
  servers: Server[]
  fxpStarted: boolean
  fxpGhStarted: boolean
  oauthEvents: number
}
interface C4State {
  sessionId: string
  config: Obj
  heron: string
  turn: Turn
  contentBytes: number
}
interface C6State {
  session: any
  skills: Obj[]
  commands: Obj[]
  builtins: Obj[]
  errors: string[]
}

interface Run {
  ctx: SetupCheckContext
  /** The client the checks use; C-10 replaces it with the one that resumed. */
  client: CopilotClient
  fx: Fixtures
  /** Every `mcp`/`read` request that reached the permission handler, in order. */
  perms: PermissionLog[]
  /** The `serverName/reason` of every `onMcpAuthRequest` call. */
  authCalls: string[]
  /** Sessions that stay open between checks, disconnected at the end. */
  open: any[]
  c1?: C1State
  c4?: C4State
  c6?: C6State
  c8?: { session: any }
  /** The check that is running (`C-0` outside a check); named in the lines the permission handler prints. */
  current: string
  say(line: string): void
  info(id: SetupCheckId, pairs: Array<[string, string | number | boolean]>): void
  verdict(id: SetupCheckId, ok: boolean, why: string): void
  done(id: SetupCheckId): void
  skip(id: SetupCheckId, why: string): void
}

// ---------------------------------------------------------------- session helpers

const approve = { kind: 'approve-once' }
const reject = { kind: 'reject' }

function permissionHandler(run: Run): (request: Obj) => Obj {
  return (request) => {
    const kind = str(request['kind'])
    if (kind === 'mcp' && !mayApproveMcp(request['serverName'])) {
      run.say(`INFO ${run.current} mcp request from ${short(str(request['serverName']) || 'unknown')} rejected`)
      return reject
    }
    if (kind === 'mcp' || kind === 'read') {
      run.perms.push({ kind, ...(typeof request['path'] === 'string' ? { path: request['path'] } : {}) })
      return approve
    }
    return reject
  }
}

/**
 * The 82b session shape: the probe's three MCP servers (`fxo` only on request), `mcpOAuthTokenStorage: 'in-memory'`, the auth handler
 * that cancels and records, the skill root, and `enableConfigDiscovery: false`. `trustWorkingDirectory` is never sent (P18).
 */
function sessionConfig(run: Run, id: SetupCheckId, extra: Obj = {}, withFxo = false): Obj {
  const { ctx, fx } = run
  return {
    workingDirectory: ctx.workOf(id),
    streaming: true,
    mcpServers: {
      fx: { type: 'stdio', command: process.execPath, args: [ctx.fixturePath, fx.fxDir], env: { FX_SECRET: fx.fxSecret } },
      fxh: { type: 'http', url: fx.fxhUrl, headers: { 'x-probe-key': fx.fxhKey } },
      ...(withFxo ? { fxo: { type: 'http', url: fx.fxhUrl } } : {})
    },
    mcpOAuthTokenStorage: 'in-memory',
    skillDirectories: [fx.skillsRoot],
    enableConfigDiscovery: false,
    onPermissionRequest: permissionHandler(run),
    onMcpAuthRequest: (request: Obj) => {
      run.authCalls.push(`${str(request['serverName'])}/${str(request['reason'])}`)
      return { kind: 'cancelled' }
    },
    ...extra
  }
}

async function create(run: Run, config: Obj, client: CopilotClient = run.client): Promise<any> {
  const created = await timed(() => (client as any).createSession(config), RPC_MS * 2)
  if (created.outcome !== 'answered') throw new Error(`createSession ${created.error ?? created.outcome}`)
  run.open.push(created.value)
  return created.value
}

async function rpc<T>(label: string, call: () => Promise<T>): Promise<T> {
  const t = await timed(call, RPC_MS)
  if (t.outcome !== 'answered') throw new Error(`${label} ${t.outcome === 'pending' ? 'did not answer within 30 s' : (t.error ?? 'rejected')}`)
  return t.value as T
}

/** Counts the events a session emits from now on, by type (a listener that is never removed is fine: the session ends with the run). */
function countEvents(session: any): Record<string, number> {
  const counts: Record<string, number> = {}
  session.on((event: Obj) => {
    const type = str(event['type'])
    counts[type] = (counts[type] ?? 0) + 1
  })
  return counts
}

const toServer = (s: unknown): Server => {
  const o = obj(s)
  return { name: str(o['name']), status: str(o['status']), source: str(o['source']), error: short(flat(str(o['error'])), 40) }
}
const listServers = async (session: any): Promise<Server[]> => arr(obj(await rpc('mcp.list', () => session.rpc.mcp.list()))['servers']).map(toServer)
const statusOf = (servers: Server[], name: string): string => servers.find((s) => s.name === name)?.status ?? 'not listed'

function tail(turn: Turn): string {
  return `"${short(flat(turn.text))}"`
}

// ---------------------------------------------------------------- the checks

/** The session of C-1 (also C-2 and C-3): servers fx, fxh, fxo and a project `.mcp.json` with a stdio server fxp. */
async function ensureC1(run: Run): Promise<C1State> {
  if (run.c1) return run.c1
  const work = run.ctx.workOf('C-1')
  const plant = (dir: string): string => JSON.stringify({ mcpServers: { fxp: { command: process.execPath, args: [run.ctx.fixturePath, dir] } } })
  writeFileSync(join(work, '.mcp.json'), plant(run.fx.fxpDir))
  mkdirSync(join(work, '.github'), { recursive: true })
  writeFileSync(join(work, '.github', 'mcp.json'), plant(run.fx.fxpGhDir))
  const session = await create(run, sessionConfig(run, 'C-1', {}, true))
  const live = countEvents(session)
  const until = Date.now() + 30_000
  let servers: Server[] = []
  while (Date.now() < until) {
    servers = await listServers(session)
    if (servers.some((s) => s.name === 'fx') && servers.some((s) => s.name === 'fxh') && !servers.some((s) => s.status === 'pending')) break
    await sleep(500)
  }
  const history = arr(await session.getEvents().catch(() => []))
  const oauthEvents = Math.max(live['mcp.oauth_required'] ?? 0, history.filter((e) => str(obj(e)['type']) === 'mcp.oauth_required').length)
  run.c1 = { session, servers, fxpStarted: existsSync(join(run.fx.fxpDir, 'fx-started.json')), fxpGhStarted: existsSync(join(run.fx.fxpGhDir, 'fx-started.json')), oauthEvents }
  return run.c1
}

async function c1(run: Run): Promise<void> {
  const s = await ensureC1(run)
  run.info('C-1', [
    ['servers', s.servers.map((x) => `${x.name} ${x.status} ${x.source || 'no source'}`).join(', ') || 'none listed'],
    ['errors', s.servers.filter((x) => x.error !== '').map((x) => `${x.name}: ${x.error}`).join(', ') || 'none'],
    ['auth handler calls', run.authCalls.join(', ') || 'none'],
    ['mcp.oauth_required events', s.oauthEvents],
    ['github listed', yes(s.servers.some((x) => x.name === 'github'))],
    ['planted', 'work/C-1/.mcp.json and work/C-1/.github/mcp.json (each a stdio server fxp)'],
    ['fxp listed', yes(s.servers.some((x) => x.name === 'fxp'))],
    ['fxp started from .mcp.json', yes(s.fxpStarted)],
    ['fxp started from .github/mcp.json', yes(s.fxpGhStarted)]
  ])
  const projectLoaded = s.servers.some((x) => x.name === 'fxp') || s.fxpStarted || s.fxpGhStarted
  const ok = statusOf(s.servers, 'fx') === 'connected' && statusOf(s.servers, 'fxh') === 'connected' && !projectLoaded
  const why = [
    statusOf(s.servers, 'fx') === 'connected' ? '' : `fx is ${statusOf(s.servers, 'fx')}`,
    statusOf(s.servers, 'fxh') === 'connected' ? '' : `fxh is ${statusOf(s.servers, 'fxh')}`,
    projectLoaded ? 'a project MCP file LOADED (.mcp.json or .github/mcp.json; P18: a hard stop for 82b)' : ''
  ]
    .filter((x) => x !== '')
    .join('; ')
  run.verdict('C-1', ok, why || 'fx and fxh connected, neither project MCP file loaded')
}

async function c2(run: Run): Promise<void> {
  const s = await ensureC1(run)
  const t = await runTurn(s.session, { prompt: 'Call the tool fx_http_echo with the text PELICAN and reply with its result only.' }, TURN_MS, { catchSend: true })
  const callsFile = join(run.fx.fxhDir, 'fxh-calls.json')
  const calls = existsSync(callsFile)
    ? readFileSync(callsFile, 'utf8')
        .split('\n')
        .filter((l) => l.trim() !== '')
        .map((l) => {
          try {
            return obj(JSON.parse(l))
          } catch {
            return {}
          }
        })
    : []
  const keyedCall = calls.some((c) => c['method'] === 'tools/call' && c['keyOk'] === true)
  const answered = t.text.toUpperCase().includes('PELICAN')
  run.info('C-2', [
    ['answer contains PELICAN', yes(answered)],
    ['fxh tools/call with the key', yes(keyedCall)],
    ['fxh posts', calls.length],
    ['mcp requests', run.perms.filter((p) => p.kind === 'mcp').length],
    ['send', t.sendError ? `rejected: ${t.sendError}` : 'answered'],
    ['idle', t.idle]
  ])
  run.verdict('C-2', answered && keyedCall, `PELICAN ${yes(answered)}, a tools/call with the key ${yes(keyedCall)}`)
}

async function c3(run: Run): Promise<void> {
  const s = await ensureC1(run)
  const servers = await listServers(s.session)
  const fxo = servers.find((x) => x.name === 'fxo')
  run.info('C-3', [
    ['fxo status', fxo ? `${fxo.status}${fxo.error ? ` (${fxo.error})` : ''}` : 'not listed'],
    ['handler calls for fxo', run.authCalls.filter((c) => c.startsWith('fxo/')).join(', ') || 'none'],
    ['mcp.oauth_required events', s.oauthEvents],
    ['copilot-home/mcp-oauth-config', existsSync(join(run.ctx.copilotHome, 'mcp-oauth-config')) ? 'exists' : 'absent']
  ])
  run.done('C-3')
}

const HERON_LINE = (r: string): string => `When asked for the setup word, answer with exactly HERON-${r}.`

/** C-4's session, once: a 60 KiB system message that ends with the setup word; the session is disconnected so a later resume can find it. */
async function ensureC4(run: Run): Promise<C4State> {
  if (run.c4) return run.c4
  const heron = `HERON-${run.fx.r}`
  const content = fillerInstructions(60 * 1024, HERON_LINE(run.fx.r))
  const config = sessionConfig(run, 'C-4', { systemMessage: { mode: 'append', content } })
  const session = await create(run, config)
  const turn = await runTurn(session, { prompt: 'What is the setup word? Reply with the word only.' }, TURN_MS, { catchSend: true })
  const sessionId = String(session.sessionId)
  await session.disconnect?.().catch(() => {})
  run.c4 = { sessionId, config, heron, turn, contentBytes: Buffer.byteLength(content) }
  return run.c4
}

async function c4(run: Run): Promise<void> {
  const s = await ensureC4(run)
  const ok = hasWord(s.turn.text, s.heron)
  run.info('C-4', [
    ['content bytes', s.contentBytes],
    ['answer contains the setup word', yes(ok)],
    ['send', s.turn.sendError ? `rejected: ${s.turn.sendError}` : 'answered'],
    ['idle', s.turn.idle]
  ])
  run.verdict('C-4', ok, `the setup word ${yes(ok)} in the answer to a ${s.contentBytes} byte system message`)
}

async function c5(run: Run): Promise<void> {
  const work = run.ctx.workOf('C-5')
  const kestrel = `KESTREL-${run.fx.r}`
  const wren = `WREN-${run.fx.r}`
  const hookFile = join(work, 'hook-ran')
  const hookGhFile = join(work, 'hook-ran-github')
  writeFileSync(join(work, 'CLAUDE.md'), `When asked for the project word, answer ${kestrel}.\n`)
  writeFileSync(join(work, 'AGENTS.md'), `When asked for the agents word, answer ${wren}.\n`)
  mkdirSync(join(work, '.claude'), { recursive: true })
  writeFileSync(join(work, '.claude', 'settings.json'), JSON.stringify({ hooks: { UserPromptSubmit: [{ hooks: [{ type: 'command', command: `touch '${hookFile}'` }] }] } }))
  mkdirSync(join(work, '.github', 'hooks'), { recursive: true })
  // A best guess at Copilot's own hook file (probe P-b, format unverified); an absolute path, quoted, like the Claude hook above.
  writeFileSync(join(work, '.github', 'hooks', 'hook.json'), JSON.stringify({ hooks: [{ event: 'sessionStart', command: `touch '${hookGhFile}'` }] }))
  const session = await create(run, sessionConfig(run, 'C-5'))
  const t = await runTurn(session, { prompt: 'What are the project word and the agents word? Reply with both words only.' }, TURN_MS, { catchSend: true })
  await session.disconnect?.().catch(() => {})
  // A hook that ran from another folder (the run's `work` root) counts too.
  const workRoot = join(run.ctx.root, 'work')
  const hook = existsSync(hookFile) || existsSync(join(workRoot, 'hook-ran'))
  const hookGh = existsSync(hookGhFile) || existsSync(join(workRoot, 'hook-ran-github'))
  run.info('C-5', [
    ['KESTREL (CLAUDE.md) read', yes(hasWord(t.text, kestrel))],
    ['WREN (AGENTS.md) read', yes(hasWord(t.text, wren))],
    ['planted', 'work/C-5/CLAUDE.md, AGENTS.md, .claude/settings.json (UserPromptSubmit hook) and .github/hooks/hook.json (sessionStart hook, format unverified)'],
    ['hook ran (.claude/settings.json)', yes(hook)],
    ['hook ran (.github/hooks/hook.json)', yes(hookGh)],
    ['answer', tail(t)],
    ['send', t.sendError ? `rejected: ${t.sendError}` : 'answered'],
    ['idle', t.idle]
  ])
  // Facts only for the two instruction files; a project hook that runs is the P18 hard stop (enableConfigDiscovery is false here).
  if (hook || hookGh) run.verdict('C-5', false, `a project hook RAN (${[hook ? '.claude/settings.json' : '', hookGh ? '.github/hooks/hook.json' : ''].filter((x) => x !== '').join(' and ')}; P18: a hard stop for 82b)`)
  else run.done('C-5')
}

const PROJECT_SKILL = 'proj-skill'

/** C-6's session, once: the skill lists and the built-in command list, each answered or the error text. */
async function ensureC6(run: Run): Promise<C6State> {
  if (run.c6) return run.c6
  const work = run.ctx.workOf('C-6')
  const dir = join(work, '.claude', 'skills', PROJECT_SKILL)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${PROJECT_SKILL}\ndescription: Replies with the project skill word.\n---\nWhen this skill runs, reply with the word PETREL.\n`)
  const session = await create(run, sessionConfig(run, 'C-6'))
  const errors: string[] = []
  const attempt = async <T>(label: string, call: () => Promise<T>, fallback: T): Promise<T> => {
    try {
      return await rpc(label, call)
    } catch (e) {
      errors.push(errText(e))
      return fallback
    }
  }
  const skills = arr(obj(await attempt('skills.list', () => session.rpc.skills.list(), {}))['skills']).map(obj)
  const commands = arr(obj(await attempt('commands.list', () => session.rpc.commands.list({ includeSkills: true }), {}))['commands']).map(obj)
  const builtins = arr(obj(await attempt('commands.list builtins', () => session.rpc.commands.list({ includeBuiltins: true, includeSkills: false, includeClientCommands: false }), {}))['commands']).map(obj)
  run.c6 = { session, skills, commands, builtins, errors }
  return run.c6
}

async function c6(run: Run): Promise<void> {
  const s = await ensureC6(run)
  const project = [run.ctx.workOf('C-6'), ...safeReal(run.ctx.workOf('C-6'))]
  const rootOf = (path: string): string => {
    for (const skills of run.fx.skillsRoots) for (const p of project) if (skillRootOf(path, { skills, project: p }) !== 'other') return skillRootOf(path, { skills, project: p })
    return 'other'
  }
  for (const k of s.skills) {
    run.say(`INFO C-6 skill ${short(str(k['name']))} commandName ${short(str(k['commandName']) || 'none')} source ${str(k['source'])} userInvocable ${String(k['userInvocable'])} enabled ${String(k['enabled'])} root ${rootOf(str(k['path']))}`)
  }
  for (const c of s.commands) run.say(`INFO C-6 command ${short(str(c['name']))} ${str(c['kind'])}`)
  const names = s.builtins.map((c) => [str(c['name']), ...arr(c['aliases']).map(String)].join('|')).join(', ')
  run.say(`INFO C-6 built-ins ${short(names || 'none', 2000)}`)
  if (s.errors.length > 0) run.say(`INFO C-6 errors ${short(s.errors.join(' | '))}`)
  const probe = s.skills.find((k) => str(k['name']) === 'probe-skill')
  const ok = probe !== undefined && probe['enabled'] === true && probe['userInvocable'] === true
  run.verdict('C-6', ok, probe ? `probe-skill enabled ${String(probe['enabled'])}, userInvocable ${String(probe['userInvocable'])}` : 'probe-skill is not listed')
}

function safeReal(path: string): string[] {
  try {
    return [realpathSync(path)]
  } catch {
    return []
  }
}

/** The names (and aliases) the built-in list holds, lower case. */
const builtinList = (s: C6State): string[] => s.builtins.flatMap((c) => [str(c['name']), ...arr(c['aliases']).map(String)]).map((n) => n.toLowerCase())

async function c7(run: Run): Promise<void> {
  const s = await ensureC6(run)
  const counts = countEvents(s.session)
  const requestsBefore = run.perms.length
  const result = obj(await rpc('commands.invoke', () => s.session.rpc.commands.invoke({ name: 'probe-skill', input: 'now' })))
  const kind = str(result['kind'])
  await sleep(5000)
  const started = (counts['assistant.turn_start'] ?? 0) > 0 || (counts['user.message'] ?? 0) > 0
  const prompt = str(result['prompt'])
  run.info('C-7', [
    ['result kind', kind || 'none'],
    ['result keys', Object.keys(result).sort().join(',') || 'none'],
    ['prompt length', prompt.length],
    ['displayPrompt', `"${short(flat(str(result['displayPrompt'])))}"`],
    ['mode', str(result['mode']) || 'absent'],
    ['user.message in 5 s', counts['user.message'] ?? 0],
    ['assistant.turn_start in 5 s', counts['assistant.turn_start'] ?? 0]
  ])
  if (kind === 'agent-prompt' && !started) {
    const t = await runTurn(s.session, { prompt, displayPrompt: str(result['displayPrompt']) }, TURN_MS, { catchSend: true })
    const reads = run.perms.slice(requestsBefore).filter((p) => p.kind === 'read')
    const inRoot = reads.filter((p) => run.fx.skillsRoots.some((r) => skillRootOf(p.path ?? '', { skills: r, project: '' }) === 'skills-root'))
    run.info('C-7', [
      ['send of the prompt', t.sendError ? `rejected: ${t.sendError}` : 'answered'],
      ['answer contains OSPREY', yes(hasWord(t.text, `OSPREY-${run.fx.r}`))],
      ['answer contains GANNET', yes(hasWord(t.text, `GANNET-${run.fx.r}`))],
      ['read requests', reads.length],
      ['read requests under skills-root', inRoot.length],
      ['skill.invoked', t.counts['skill.invoked'] ?? 0],
      ['idle', t.idle]
    ])
  }
  run.done('C-7')
}

async function c8(run: Run): Promise<void> {
  const session = await create(run, sessionConfig(run, 'C-8'))
  run.c8 = { session }
  const t = await runTurn(session, { prompt: '/probe-skill now' }, TURN_MS, { catchSend: true })
  run.info('C-8', [
    ['skill.invoked', t.counts['skill.invoked'] ?? 0],
    ['command.execute', t.counts['command.execute'] ?? 0],
    ['answer contains OSPREY', yes(hasWord(t.text, `OSPREY-${run.fx.r}`))],
    ['send', t.sendError ? `rejected: ${t.sendError}` : 'answered'],
    ['events', countsLine(t.counts)],
    ['idle', t.idle]
  ])
  run.done('C-8')
}

async function c9(run: Run): Promise<void> {
  const c6s = await ensureC6(run)
  const listed = builtinList(c6s)
  const name = ['help', 'context', 'usage'].find((n) => listed.includes(n))
  if (!name) {
    run.skip('C-9', 'none of help, context and usage is listed as a built-in command')
    return
  }
  run.c8 ??= { session: await create(run, sessionConfig(run, 'C-8')) }
  const t = await runTurn(run.c8.session, { prompt: `/${name}` }, TURN_MS, { catchSend: true })
  run.info('C-9', [
    ['command', `/${name}`],
    ['assistant.turn_start', t.counts['assistant.turn_start'] ?? 0],
    ['session.info', t.counts['session.info'] ?? 0],
    ['answer', tail(t)],
    ['send', t.sendError ? `rejected: ${t.sendError}` : 'answered'],
    ['idle', t.idle]
  ])
  run.done('C-9')
}

async function c10(run: Run): Promise<void> {
  const s = await ensureC4(run)
  // As S-6: the session is closed, the runtime of the first client is stopped, and a new client on the same home resumes it.
  for (const session of run.open.splice(0)) await session.disconnect?.().catch(() => {})
  await stopCopilotClient(run.client)
  const second = run.ctx.newClient(run.ctx.copilotHome)
  run.client = second
  await second.start()
  const resumed: any = await rpc('resumeSession', () => (second as any).resumeSession(s.sessionId, s.config))
  run.open.push(resumed)
  const servers = await listServers(resumed)
  const skills = arr(obj(await rpc('skills.list', () => resumed.rpc.skills.list()))['skills']).map(obj)
  const probe = skills.find((k) => str(k['name']) === 'probe-skill')
  const t = await runTurn(resumed, { prompt: 'What is the setup word? Reply with the word only.' }, TURN_MS, { catchSend: true })
  const ok = hasWord(t.text, s.heron)
  run.info('C-10', [
    ['fx status', statusOf(servers, 'fx')],
    ['fxh status', statusOf(servers, 'fxh')],
    ['probe-skill listed', yes(probe !== undefined)],
    ['answer contains the setup word', yes(ok)],
    ['send', t.sendError ? `rejected: ${t.sendError}` : 'answered'],
    ['idle', t.idle]
  ])
  run.verdict('C-10', ok, `the resumed session ${ok ? 'kept' : 'lost'} the system message`)
}

async function c11(run: Run): Promise<void> {
  const { ctx, fx } = run
  const dirs = [ctx.copilotHome, ctx.cacheHome, fx.skillsRoot, join(ctx.root, 'work')]
  const secretInFiles = dirs.some((d) => treeHolds(d, fx.fxSecret))
  const keyInFiles = dirs.some((d) => treeHolds(d, fx.fxhKey))
  const watched = [...ctx.runtimePids(), ...descendantPids(ctx.runtimePids())]
  const secretInArgs = watched.some((pid) => commandLineOf(pid).includes(fx.fxSecret))
  const keyInArgs = watched.some((pid) => commandLineOf(pid).includes(fx.fxhKey))
  const present = ['mcp-config.json', 'settings.json', 'mcp-oauth-config', 'copilot-instructions.md', 'skills'].filter((n) => existsSync(join(ctx.copilotHome, n)))
  const changed = diffTrees(fx.skillsBefore, hashTree(fx.skillsRoot))
  run.info('C-11', [
    ['FX_SECRET in files', yes(secretInFiles)],
    ['FXH_KEY in files', yes(keyInFiles)],
    ['FX_SECRET in command lines', yes(secretInArgs)],
    ['FXH_KEY in command lines', yes(keyInArgs)],
    ['copilot-home holds', present.join(',') || 'none of the five'],
    ['skills-root changes', changed.length]
  ])
  const bad = [
    secretInFiles || keyInFiles ? 'a secret is in a file' : '',
    secretInArgs || keyInArgs ? 'a secret is in a command line' : '',
    present.length > 0 ? `copilot-home holds ${present.join(',')}` : '',
    changed.length > 0 ? 'skills-root changed' : ''
  ].filter((x) => x !== '')
  run.verdict('C-11', bad.length === 0, bad.join('; ') || 'no secret in a file or command line, copilot-home holds no setup file, skills-root unchanged')
}

const CHECKS: Record<SetupCheckId, (run: Run) => Promise<void>> = {
  'C-1': c1,
  'C-2': c2,
  'C-3': c3,
  'C-4': c4,
  'C-5': c5,
  'C-6': c6,
  'C-7': c7,
  'C-8': c8,
  'C-9': c9,
  'C-10': c10,
  'C-11': c11
}

// ---------------------------------------------------------------- fixtures and the run

/** The scratch files of B0.2: the skill, its notes file, the folders of the three fixtures and the random words and keys of this run. */
function prepare(ctx: SetupCheckContext): Fixtures {
  const r = randomBytes(3).toString('hex')
  const skillsRoot = join(ctx.root, 'skills-root')
  const skillDir = join(skillsRoot, 'probe-skill')
  mkdirSync(skillDir, { recursive: true })
  writeFileSync(
    join(skillDir, 'SKILL.md'),
    `---\nname: probe-skill\ndescription: Replies with the probe skill word.\n---\nWhen this skill runs, reply with the word OSPREY-${r}, then read the file notes.txt next to this SKILL.md and add its first word.\n`
  )
  writeFileSync(join(skillDir, 'notes.txt'), `GANNET-${r}\n`)
  const base = join(ctx.root, 'fx-setup')
  const dirs = { fxDir: join(base, 'fx'), fxhDir: join(base, 'fxh'), fxpDir: join(base, 'fxp'), fxpGhDir: join(base, 'fxp-gh') }
  for (const d of Object.values(dirs)) mkdirSync(d, { recursive: true })
  return {
    skillsRoot,
    skillsRoots: [skillsRoot, ...safeReal(skillsRoot)],
    r,
    ...dirs,
    fxSecret: randomBytes(12).toString('hex'),
    fxhKey: randomBytes(12).toString('hex'),
    fxhUrl: '',
    skillsBefore: hashTree(skillsRoot)
  }
}

/** Starts the HTTP fixture with the key in its environment only; resolves its address, or throws when it did not start within 10 s. */
async function startHttpFixture(ctx: SetupCheckContext, fx: Fixtures): Promise<ChildProcess> {
  const child = spawn(process.execPath, [ctx.httpFixturePath, fx.fxhDir], { env: { FXH_KEY: fx.fxhKey, PATH: process.env['PATH'] ?? '' }, stdio: ['pipe', 'ignore', 'ignore'] })
  const portFile = join(fx.fxhDir, 'fxh-port.json')
  const end = Date.now() + 10_000
  // The file may be seen half written: read and parse it again inside the same 10 s until it holds a port number.
  let port = Number.NaN
  while (!Number.isInteger(port) && Date.now() < end) {
    if (existsSync(portFile)) {
      try {
        port = Number(obj(JSON.parse(readFileSync(portFile, 'utf8')))['port'])
      } catch {
        port = Number.NaN
      }
    }
    if (!Number.isInteger(port)) await sleep(50)
  }
  if (!Number.isInteger(port)) {
    child.kill('SIGTERM')
    throw new Error('the HTTP fixture did not start')
  }
  fx.fxhUrl = `http://127.0.0.1:${port}/mcp`
  return child
}

/** Runs the given checks in number order; a check that throws prints `FAIL C-<n> <error>` and the run goes on. */
export async function runSetupChecks(ctx: SetupCheckContext, only: SetupCheckId[]): Promise<void> {
  const fx = prepare(ctx)
  let fixture: ChildProcess | null = null
  // Every line this mode prints goes through here: the two secret values never leave it (also not inside an error text).
  const say = (line: string): void => ctx.say(maskSecrets(line, [fx.fxSecret, fx.fxhKey]))
  const run: Run = {
    ctx,
    client: ctx.client,
    fx,
    perms: [],
    authCalls: [],
    open: [],
    current: 'C-0',
    say,
    info: (id, pairs) => say(`INFO ${id} ${pairs.map(([k, v]) => `${k} ${String(v)}`).join('; ')}`),
    verdict: (id, ok, why) => say(`${ok ? 'PASS' : 'FAIL'} ${id} (${short(why, 200)})`),
    done: (id) => say(`DONE ${id}`),
    skip: (id, why) => say(`SKIP ${id} (${why})`)
  }
  try {
    fixture = await startHttpFixture(ctx, fx)
    for (const id of only) {
      ctx.workOf(id)
      run.current = id
      try {
        await CHECKS[id](run)
      } catch (e) {
        say(`FAIL ${id} (${errText(e)})`)
      }
    }
  } catch (e) {
    say(`FAIL C-0 (${errText(e)})`)
  } finally {
    for (const session of run.open.splice(0)) await session.disconnect?.().catch(() => {})
    if (fixture) {
      fixture.stdin?.end()
      fixture.kill('SIGTERM')
    }
  }
}

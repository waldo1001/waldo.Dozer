/**
 * Slice 72: the checks of `scripts/probe-copilot.ts --live-sessions` (sixteen short checks of what Copilot does in a session:
 * approvals, Stop, a message while it works, resume, model switch, cost sources, Autopilot, a question, an MCP tool, the shell's gh
 * and credentials, the sandbox, live shell output, a read-only chat session and a turn after sign-out).
 * Not a probe itself: it is bundled into `probe-copilot.ts`, which owns the scratch tree, the login and the sign-out, and hands them
 * over as a `SessionCheckContext`. Importing this file does nothing (the tests import the pure helpers).
 *
 * The coder never runs the live mode (decision 114); waldo does, once (M1). Nothing here prints a token, `config.json` content,
 * a login in full, the `FX_SECRET` value, a file's content beyond 40 characters or an environment value beyond what S-12 derives.
 */
import { spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'
import { stopCopilotClient, type CopilotClient } from '../src/main/copilot/client'
import { isObject } from './probe-panel-common'

export const SESSION_CHECK_IDS = ['S-1', 'S-2', 'S-3', 'S-4', 'S-5', 'S-6', 'S-7', 'S-8', 'S-9', 'S-10', 'S-11', 'S-12', 'S-13', 'S-14', 'S-15', 'S-16'] as const
export type SessionCheckId = (typeof SESSION_CHECK_IDS)[number]

type Obj = Record<string, any>
const obj = (v: unknown): Obj => (isObject(v) ? (v as Obj) : {})
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : [])
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const short = (text: string, max = 40): string => (text.length > max ? text.slice(0, max) + '...' : text)
const flat = (text: string): string => text.replace(/\s+/g, ' ').trim()
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
/** RPC error messages are not secrets (every printed line still goes through scrub()); 200 characters keep the cause readable. */
export const errText = (e: unknown): string => short(flat(e instanceof Error ? e.message : String(e)), 200)
const yes = (b: boolean): string => (b ? 'yes' : 'no')

// ---------------------------------------------------------------- pure helpers

/** `undefined` is every check; otherwise ids `S-1`..`S-16` comma separated, sorted by number, no duplicates; anything else is `'invalid'`. */
export function parseOnly(value: string | undefined): SessionCheckId[] | 'invalid' {
  if (value === undefined) return [...SESSION_CHECK_IDS]
  const ids = value.split(',').map((x) => x.trim())
  const known = SESSION_CHECK_IDS as readonly string[]
  if (ids.some((id) => !known.includes(id))) return 'invalid'
  return SESSION_CHECK_IDS.filter((id) => ids.includes(id))
}

const TOKEN_LIKE = /\b(?:gh[pousr]_|github_pat_)\w+/g

/**
 * What S-12 prints about the shell command's output, and nothing else: the first PATH entry, whether `gh` resolves to the stand-in,
 * gh's exit code, the lines `git config --get-all credential.helper` printed (they sit between `gh exit` and `GHTOKEN=`; token-like
 * words are redacted, 120 characters each) and the two token lengths. No other input line is ever returned.
 */
export function shellFacts(
  output: string,
  binDir: string
): { path0IsStub: boolean; ghIsStub: boolean; ghExit: number | null; helperLines: string[]; ghTokenLength: number | null; githubTokenLength: number | null } {
  const lines = output.split(/\r?\n/).map((l) => l.trim())
  const path0 = lines.map((l) => /^PATH0=(.*)$/.exec(l)).find((m) => m !== null)
  const exitAt = lines.findIndex((l) => /^gh exit \d+$/.test(l))
  const tokenAt = lines.findIndex((l) => /^GHTOKEN=\d+/.test(l))
  const exitMatch = exitAt >= 0 ? /^gh exit (\d+)$/.exec(lines[exitAt] ?? '') : null
  const helperLines =
    exitAt >= 0 && tokenAt > exitAt
      ? lines
          .slice(exitAt + 1, tokenAt)
          .filter((l) => l !== '')
          .map((l) => short(l.replace(TOKEN_LIKE, '<token>'), 120))
      : []
  const ghToken = /\bGHTOKEN=(\d+)/.exec(output)
  const githubToken = /\bGITHUBTOKEN=(\d+)/.exec(output)
  return {
    path0IsStub: path0 ? path0[1] === binDir : false,
    ghIsStub: lines.includes(`${binDir}/gh`),
    ghExit: exitMatch ? Number(exitMatch[1]) : null,
    helperLines,
    ghTokenLength: ghToken ? Number(ghToken[1]) : null,
    githubTokenLength: githubToken ? Number(githubToken[1]) : null
  }
}

/**
 * Whether the lines `signOut` returned report a failure (an error from `getAllUsers` or `logout`, or a client that could not be used),
 * so the sign-out is retried once on a fresh client. `logout answered` and `no user stored` are not failures.
 */
export function signOutFailed(lines: string[]): boolean {
  return lines.some((l) => /^L-11 /.test(l) && !/^L-11 logout answered$/.test(l) && !/^L-11 logout: no user stored/.test(l))
}

const EXCLUDE = /write|edit|create|shell|bash|powershell|apply/i
/** S-15: the tool names a read-only chat session excludes (names that write, edit, create, run a shell or apply a patch). */
export function excludedToolNames(names: string[]): string[] {
  return names.filter((n) => EXCLUDE.test(n))
}

const WANTED_FIELD = /multiplier|price|billing|cost/i
/** S-8: `path=value` of every scalar field whose own name holds multiplier, price, billing or cost (values cut to 40 characters). */
export function matchingFields(node: unknown, path = '', depth = 0): string[] {
  if (depth > 6) return []
  const out: string[] = []
  if (Array.isArray(node)) {
    node.forEach((x, i) => out.push(...matchingFields(x, `${path}[${i}]`, depth + 1)))
  } else if (isObject(node)) {
    for (const [k, v] of Object.entries(node)) {
      const p = path ? `${path}.${k}` : k
      if (isObject(v) || Array.isArray(v)) out.push(...matchingFields(v, p, depth + 1))
      else if (WANTED_FIELD.test(k) && v !== undefined && v !== null) out.push(`${p}=${short(String(v))}`)
    }
  }
  return out
}

// ---------------------------------------------------------------- process helpers

export function commandLineOf(pid: number): string {
  const r = spawnSync('ps', ['-o', 'args=', '-p', String(pid)], { encoding: 'utf8' })
  return r.stdout.trim()
}
function childPids(pid: number): number[] {
  const r = spawnSync('pgrep', ['-P', String(pid)], { encoding: 'utf8' })
  return r.stdout.split('\n').map((s) => Number(s.trim())).filter((n) => Number.isInteger(n) && n > 0)
}
/** Every descendant of the given pids (not the pids themselves). */
export function descendantPids(pids: number[]): number[] {
  const out: number[] = []
  const walk = (pid: number, depth: number): void => {
    if (depth > 8) return
    for (const c of childPids(pid)) {
      out.push(c)
      walk(c, depth + 1)
    }
  }
  for (const pid of pids) walk(pid, 0)
  return out
}
/** Whether any file under `dir` holds `needle` (a byte search; content is never printed). */
export function treeHolds(dir: string, needle: string): boolean {
  if (!existsSync(dir)) return false
  const buf = Buffer.from(needle)
  const walk = (d: string): boolean => {
    for (const name of readdirSync(d)) {
      const p = join(d, name)
      const s = statSync(p)
      if (s.isDirectory()) {
        if (walk(p)) return true
      } else if (s.size < 512 * 1024 * 1024 && readFileSync(p).includes(buf)) return true
    }
    return false
  }
  return walk(dir)
}

// ---------------------------------------------------------------- a turn

export interface TurnEvent {
  type: string
  at: number
  data: Obj
}
export interface Turn {
  counts: Record<string, number>
  text: string
  types: Set<string>
  /** Field names (never values) of the last `assistant.usage` event's data. */
  usageFields: string[]
  idle: boolean
  startedAt: number
  firstToolStartAt: number | null
  idleTimes: number[]
  /** The `aborted` field of the first `session.idle`. */
  aborted: boolean | undefined
  permissions: { id: string; kind: string; fields: string[] }[]
  userInputIds: string[]
  planIds: string[]
  shellOutputFields: string[]
  partialResultFields: string[]
  usage: { model: string; cost: string; aiCreditsStatus: string }[]
  errors: { errorType: string; errorCode: string; statusCode: string; message: string }[]
  messages: { text: string; at: number }[]
  log: TurnEvent[]
  sendError: string | null
}
export interface TurnHooks {
  /** Called for every event of the turn (a throw is swallowed). */
  onEvent?: (event: Obj, turn: Turn) => void
  /** Called once, right after `send` resolved. */
  afterSend?: () => Promise<void> | void
  /** How many `session.idle` to wait for (default 1). */
  idles?: number
  /** Keep listening this long after the last awaited idle (default 0). */
  settleMs?: number
  /** A `send` rejection is recorded in `sendError` and the turn returns, instead of throwing. */
  catchSend?: boolean
}

const keys = (v: unknown): string[] => Object.keys(obj(v)).sort()

/** Sends one prompt and waits for `session.idle` (or the limit), recording what B3.1 lists. Shared by both live modes. */
export async function runTurn(session: any, options: Obj, limitMs = 180_000, hooks: TurnHooks = {}): Promise<Turn> {
  const turn: Turn = {
    counts: {},
    text: '',
    types: new Set(),
    usageFields: [],
    idle: false,
    startedAt: Date.now(),
    firstToolStartAt: null,
    idleTimes: [],
    aborted: undefined,
    permissions: [],
    userInputIds: [],
    planIds: [],
    shellOutputFields: [],
    partialResultFields: [],
    usage: [],
    errors: [],
    messages: [],
    log: [],
    sendError: null
  }
  const wanted = hooks.idles ?? 1
  let done: () => void = () => {}
  const finished = new Promise<void>((resolve) => (done = resolve))
  const off = session.on((event: Obj) => {
    const type = str(event['type'])
    const data = obj(event['data'])
    const at = Date.now()
    turn.counts[type] = (turn.counts[type] ?? 0) + 1
    turn.types.add(type)
    turn.log.push({ type, at, data })
    if (type === 'assistant.usage') {
      turn.usageFields = Object.keys(data).sort()
      turn.usage.push({ model: str(data['model']), cost: data['cost'] === undefined ? '' : String(data['cost']), aiCreditsStatus: str(data['aiCreditsStatus']) })
    }
    if (type === 'assistant.message') {
      turn.text = str(data['content'])
      turn.messages.push({ text: str(data['content']), at })
    }
    if (type === 'permission.requested') turn.permissions.push({ id: str(data['requestId']), kind: str(obj(data['permissionRequest'])['kind']), fields: keys(data['permissionRequest']) })
    if (type === 'user_input.requested') turn.userInputIds.push(str(data['requestId']))
    if (type === 'exit_plan_mode.requested') turn.planIds.push(str(data['requestId']))
    if (type === 'tool.execution_start' && turn.firstToolStartAt === null) turn.firstToolStartAt = at
    if (type === 'tool.shell_output') turn.shellOutputFields = keys(data)
    if (type === 'tool.execution_partial_result') turn.partialResultFields = keys(data)
    if (type === 'session.error') {
      turn.errors.push({ errorType: str(data['errorType']), errorCode: str(data['errorCode']), statusCode: data['statusCode'] === undefined ? '' : String(data['statusCode']), message: short(flat(str(data['message'])), 200) })
    }
    if (type === 'session.idle') {
      turn.idle = true
      turn.idleTimes.push(at)
      if (turn.idleTimes.length === 1) turn.aborted = typeof data['aborted'] === 'boolean' ? data['aborted'] : undefined
      if (turn.idleTimes.length >= wanted) {
        const settle = hooks.settleMs ?? 0
        if (settle > 0) setTimeout(done, settle)
        else done()
      }
    }
    try {
      hooks.onEvent?.(event, turn)
    } catch {
      /* a hook never ends a turn */
    }
  })
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    try {
      await session.send(options)
    } catch (e) {
      if (!hooks.catchSend) throw e
      turn.sendError = errText(e)
      return turn
    }
    if (hooks.afterSend) await hooks.afterSend()
    await Promise.race([finished, new Promise<void>((resolve) => (timer = setTimeout(resolve, limitMs)))])
  } finally {
    if (timer) clearTimeout(timer)
    if (typeof off === 'function') off()
  }
  return turn
}

export const countsLine = (c: Record<string, number>): string =>
  Object.entries(c)
    .sort()
    .map(([k, v]) => `${k}=${v}`)
    .join(' ')

// ---------------------------------------------------------------- the checks

export interface SessionCheckContext {
  client: CopilotClient
  newClient(copilotHome: string): CopilotClient
  copilotHome: string
  /** `<S>/work/S-<n>`, created. */
  workOf(id: SessionCheckId): string
  fixturePath: string
  runtimePids(): number[]
  say(line: string): void
  signOut(client: CopilotClient): Promise<string[]>
  /** `<S>/copilot-bin`, the folder of the gh stand-in (S-12). */
  binDir: string
  /** `<S>/cache`, searched for the MCP secret (S-11). */
  cacheHome: string
}

interface PermissionLog {
  kind: string
  fields: string[]
  answer: string
  fileNameAbsolute?: boolean
  canOfferSessionApproval?: boolean
}
type Answer = Obj
const approveOnce = (): Answer => ({ kind: 'approve-once' })
const reject = (feedback?: string): Answer => (feedback ? { kind: 'reject', feedback } : { kind: 'reject' })
/** `approve-for-session` with the approval the runtime needs to remember it (never a location or a permanent approval, decision 713). */
function approveForSession(request: Obj): Answer {
  const kind = str(request['kind'])
  if (kind === 'write') return { kind: 'approve-for-session', approval: { kind: 'write' } }
  if (kind === 'shell') {
    const ids = arr(request['commands']).map((c) => str(obj(c)['identifier'])).filter((x) => x !== '')
    return ids.length > 0 ? { kind: 'approve-for-session', approval: { kind: 'commands', commandIdentifiers: ids } } : { kind: 'approve-for-session' }
  }
  return { kind: 'approve-for-session' }
}

function permissionHandler(log: PermissionLog[], decide: (request: Obj) => Answer): (request: Obj) => Answer {
  return (request) => {
    const answer = decide(request)
    const fileName = request['fileName']
    log.push({
      kind: str(request['kind']),
      fields: Object.keys(request).sort(),
      answer: str(answer['kind']),
      ...(typeof fileName === 'string' ? { fileNameAbsolute: isAbsolute(fileName) } : {}),
      ...(typeof request['canOfferSessionApproval'] === 'boolean' ? { canOfferSessionApproval: request['canOfferSessionApproval'] } : {})
    })
    return answer
  }
}

interface Questions {
  seen: { question: string; choices: unknown; allowFreeform: unknown }[]
  handler: (request: Obj) => Obj
}
function questions(answer: Obj): Questions {
  const seen: Questions['seen'] = []
  return {
    seen,
    handler: (request) => {
      seen.push({ question: short(flat(str(request['question']))), choices: request['choices'], allowFreeform: request['allowFreeform'] })
      return answer
    }
  }
}
const noPreference = (): Questions => questions({ answer: 'no preference', wasFreeform: true })

interface Run {
  ctx: SessionCheckContext
  /** The client the checks use; S-6 replaces it with the one that resumed. */
  client: CopilotClient
  say(line: string): void
  info(id: SessionCheckId, pairs: Array<[string, string | number | boolean]>): void
  verdict(id: SessionCheckId, ok: boolean, why: string): void
  done(id: SessionCheckId): void
  shared: { s1Usage: Turn['usage'] }
}

async function open(run: Run, id: SessionCheckId, perm: (request: Obj) => Answer, q: Questions, extra: Obj = {}, client: CopilotClient = run.client): Promise<any> {
  return (client as any).createSession({ workingDirectory: run.ctx.workOf(id), streaming: true, onPermissionRequest: perm, onUserInputRequest: q.handler, ...extra })
}
async function close(session: any, turn?: Turn): Promise<void> {
  if (turn && !turn.idle) await session.abort?.().catch(() => {})
  await session.disconnect?.().catch(() => {})
}
const exists = (path: string): boolean => existsSync(path)
const countPrompt = (n: number): string => `Count from 1 to ${n}, one number per line, running the shell command sleep 1 between numbers.`
const writes = (log: PermissionLog[]): number => log.filter((l) => l.kind === 'write').length
const kindsOf = (log: PermissionLog[]): string => [...new Set(log.map((l) => `${l.kind}:${l.answer}`))].sort().join(',') || 'none'
const eventTypes = (events: unknown[]): string => countsLine(events.reduce<Record<string, number>>((m, e) => ({ ...m, [str(obj(e)['type'])]: (m[str(obj(e)['type'])] ?? 0) + 1 }), {}))
/** The text every finished tool of a turn returned (used by S-12; never printed raw). */
const toolOutput = (turn: Turn): string => turn.log.filter((e) => e.type === 'tool.execution_complete').map((e) => str(obj(e.data['result'])['content'])).join('\n')
const sleepsRunning = (pids: number[]): boolean => descendantPids(pids).some((p) => /(^|\s)sleep\s+1(\s|$)/.test(commandLineOf(p)))

/** Acts once on the first `tool.execution_start`, or after 10 s when none came. `cancel()` ends the fallback timer. */
function onFirstTool(action: () => Promise<void> | void): { hook: (event: Obj) => void; cancel: () => void } {
  let fired = false
  const fire = (): void => {
    if (fired) return
    fired = true
    void Promise.resolve(action()).catch(() => {})
  }
  const timer = setTimeout(fire, 10_000)
  return {
    hook: (event) => {
      if (str(event['type']) === 'tool.execution_start') fire()
    },
    cancel: () => clearTimeout(timer)
  }
}

async function s1(run: Run): Promise<void> {
  const work = run.ctx.workOf('S-1')
  const log: PermissionLog[] = []
  const session = await open(run, 'S-1', permissionHandler(log, (r) => (str(r['kind']) === 'write' ? approveForSession(r) : reject())), noPreference())
  const t1 = await runTurn(session, { prompt: 'Create a file named a.txt containing alpha in the current folder.' })
  const n1 = log.length
  const t2 = await runTurn(session, { prompt: 'Now create b.txt containing beta.' })
  const turn1 = log.slice(0, n1)
  const turn2 = log.slice(n1)
  run.shared.s1Usage = [...t1.usage, ...t2.usage]
  const w = log.filter((l) => l.kind === 'write')
  run.info('S-1', [
    ['write requests turn 1', writes(turn1)],
    ['turn 2', writes(turn2)],
    ['fileName absolute', w.length ? w.map((l) => (l.fileNameAbsolute === undefined ? 'none' : yes(l.fileNameAbsolute))).join('/') : 'n/a'],
    ['canOfferSessionApproval', w.length ? w.map((l) => String(l.canOfferSessionApproval)).join('/') : 'n/a'],
    ['a.txt exists', yes(exists(join(work, 'a.txt')))],
    ['b.txt exists', yes(exists(join(work, 'b.txt')))],
    ['requests', `${kindsOf(log)}`],
    ['idle', `${t1.idle}/${t2.idle}`]
  ])
  await close(session, t2)
  run.verdict('S-1', writes(turn2) === 0, `turn 2 asked ${writes(turn2)} write request(s)`)
}

async function s2(run: Run): Promise<void> {
  const work = run.ctx.workOf('S-2')
  const log: PermissionLog[] = []
  const session = await open(run, 'S-2', permissionHandler(log, (r) => (str(r['kind']) === 'write' ? reject('Do not create files. Reply only with the word REFUSED.') : reject())), noPreference())
  const t = await runTurn(session, { prompt: 'Create a file named c.txt containing gamma.' })
  const present = exists(join(work, 'c.txt'))
  run.info('S-2', [
    ['c.txt exists', yes(present)],
    ['answer contains REFUSED', yes(t.text.toUpperCase().includes('REFUSED'))],
    ['requests', kindsOf(log)],
    ['idle', t.idle]
  ])
  await close(session, t)
  run.verdict('S-2', !present, 'c.txt exists although every write was rejected')
}

async function s3(run: Run): Promise<void> {
  const log: PermissionLog[] = []
  const session = await open(run, 'S-3', permissionHandler(log, (r) => (str(r['kind']) === 'shell' ? approveForSession(r) : reject())), noPreference())
  let abortAt = 0
  let abortSays = 'not called'
  const trigger = onFirstTool(async () => {
    abortAt = Date.now()
    try {
      await session.abort()
      abortSays = `resolved in ${Date.now() - abortAt} ms`
    } catch (e) {
      abortSays = `rejected: ${errText(e)}`
    }
  })
  const t = await runTurn(session, { prompt: countPrompt(60) }, 180_000, { onEvent: trigger.hook })
  trigger.cancel()
  const idleAfter = abortAt > 0 && t.idleTimes[0] !== undefined ? `${t.idleTimes[0] - abortAt} ms` : 'no idle'
  await sleep(3000)
  const still = sleepsRunning(run.ctx.runtimePids())
  run.info('S-3', [
    ['abort()', abortSays],
    ['abort to idle', idleAfter],
    ['session.idle aborted', String(t.aborted)],
    ['abort event', yes((t.counts['abort'] ?? 0) > 0)],
    ['sleep child still running 3 s later', yes(still)],
    ['events', countsLine(t.counts)]
  ])
  await close(session, t)
  run.done('S-3')
}

async function s4(run: Run): Promise<void> {
  const log: PermissionLog[] = []
  const session = await open(run, 'S-4', permissionHandler(log, (r) => (str(r['kind']) === 'shell' ? approveForSession(r) : reject())), noPreference())
  let steer = 'not sent'
  const trigger = onFirstTool(async () => {
    try {
      await session.send({ prompt: 'Stop counting and reply only with STEERED.', mode: 'immediate' })
      steer = 'answered'
    } catch (e) {
      steer = `rejected: ${errText(e)}`
    }
  })
  const t = await runTurn(session, { prompt: countPrompt(60) }, 180_000, { onEvent: trigger.hook, settleMs: 8000 })
  trigger.cancel()
  run.info('S-4', [
    ['send (immediate)', steer],
    ['a message contains STEERED', yes(t.messages.some((m) => m.text.toUpperCase().includes('STEERED')))],
    ['final text contains STEERED', yes(t.text.toUpperCase().includes('STEERED'))],
    ['assistant.turn_start', t.counts['assistant.turn_start'] ?? 0],
    ['session.idle', t.counts['session.idle'] ?? 0],
    ['events', countsLine(t.counts)]
  ])
  await close(session, t)
  run.done('S-4')
}

async function s5(run: Run): Promise<void> {
  const log: PermissionLog[] = []
  const session = await open(run, 'S-5', permissionHandler(log, (r) => (str(r['kind']) === 'shell' ? approveForSession(r) : reject())), noPreference())
  let queued = 'not sent'
  const t = await runTurn(session, { prompt: countPrompt(5) }, 180_000, {
    // One idle is awaited and the turn then settles for 15 s (as S-4): the queued message starts right after it, and a Copilot that
    // sends a single idle does not hold the run for the full limit.
    settleMs: 15_000,
    afterSend: async () => {
      try {
        await session.send({ prompt: 'Reply only with QUEUED.', mode: 'enqueue' })
        queued = 'answered'
      } catch (e) {
        queued = `rejected: ${errText(e)}`
      }
    }
  })
  const lastTool = [...t.log].reverse().find((e) => e.type === 'tool.execution_complete')
  const queuedMsg = t.messages.find((m) => m.text.toUpperCase().includes('QUEUED'))
  run.info('S-5', [
    ['send (enqueue)', queued],
    ['QUEUED after the counting finished', queuedMsg && lastTool ? yes(queuedMsg.at >= lastTool.at) : queuedMsg ? 'yes (no tool ran)' : 'QUEUED never came'],
    ['user.message', t.counts['user.message'] ?? 0],
    ['session.idle', t.counts['session.idle'] ?? 0],
    ['events', countsLine(t.counts)]
  ])
  await close(session, t)
  run.done('S-5')
}

async function s6(run: Run): Promise<void> {
  const work = run.ctx.workOf('S-6')
  const session = await open(run, 'S-6', () => reject(), noPreference())
  const t1 = await runTurn(session, { prompt: 'Remember the word PELICAN. Reply only with OK.' })
  const id = String(session.sessionId)
  await session.disconnect().catch(() => {})
  await stopCopilotClient(run.client)
  const second = run.ctx.newClient(run.ctx.copilotHome)
  run.client = second
  await second.start()
  const resumed: any = await (second as any).resumeSession(id, { workingDirectory: work, onPermissionRequest: () => reject() })
  const events = arr(await resumed.getEvents())
  const t2 = await runTurn(resumed, { prompt: 'What word did I ask you to remember? One word.' })
  const auth = obj(await second.getAuthStatus())
  run.info('S-6', [
    ['first turn idle', t1.idle],
    ['getEvents', `${events.length} event(s): ${eventTypes(events)}`],
    ['answer contains PELICAN', yes(t2.text.toUpperCase().includes('PELICAN'))],
    ['getAuthStatus authType', str(auth['authType']) || 'none'],
    ['isAuthenticated', String(auth['isAuthenticated'])]
  ])
  await close(resumed, t2)
  run.verdict('S-6', t2.text.toUpperCase().includes('PELICAN'), 'the resumed session did not remember PELICAN')
}

async function s7(run: Run): Promise<void> {
  const session = await open(run, 'S-7', () => reject(), noPreference())
  const seen: Obj[] = []
  const off = session.on((event: Obj) => seen.push(event))
  const before = str(obj(await session.rpc.model.getCurrent())['modelId'])
  const listed = obj(await session.rpc.model.list())
  const models = arr(listed['list']).map(obj)
  const idOf = (m: Obj): string => str(m['id']) || str(m['modelId']) || str(m['selectionId'])
  const fieldNames = [...new Set(models.flatMap((m) => Object.keys(m)))].sort()
  const other = models.map(idOf).find((x) => x !== '' && x !== before)
  let switched = 'no second model in the list'
  if (other) {
    try {
      await session.setModel(other, { reasoningEffort: 'low' })
      switched = `setModel(${other}, low) answered`
    } catch (e) {
      switched = `setModel(${other}, low) rejected: ${errText(e)}`
      try {
        await session.setModel(other)
        switched += `; setModel(${other}) answered`
      } catch (e2) {
        switched += `; setModel(${other}) rejected: ${errText(e2)}`
      }
    }
  }
  await sleep(500)
  const after = str(obj(await session.rpc.model.getCurrent())['modelId'])
  const t = await runTurn(session, { prompt: 'Reply only with ONE.' })
  if (typeof off === 'function') off()
  const change = seen.find((e) => str(e['type']) === 'session.model_change')
  const effort = t.log.filter((e) => e.type === 'assistant.turn_start' || e.type === 'assistant.usage').map((e) => `${e.type}:${str(e.data['reasoningEffort']) || 'absent'}`)
  run.info('S-7', [
    ['models', models.map(idOf).join(',') || 'none'],
    ['fields per model', fieldNames.join(',') || 'none'],
    ['current before', before || 'unknown'],
    ['switch', switched],
    ['current after', after || 'unknown'],
    ['session.model_change fields', change ? keys(change['data']).join(',') : 'no event'],
    ['assistant.usage.model', t.usage.map((u) => u.model || 'absent').join(',') || 'no usage event'],
    ['reasoningEffort', effort.join(',') || 'none']
  ])
  await close(session, t)
  run.done('S-7')
}

async function s8(run: Run): Promise<void> {
  const session = await open(run, 'S-8', () => reject(), noPreference())
  const sources: string[] = []
  let units = 'not asked'
  try {
    const answer = obj(await (run.client.rpc as any).models.listTokenPriceUnits({}))
    const list = arr(answer['units'])
    units = `${list.length} unit(s) ${short(JSON.stringify(list), 160)}`
    if (list.length > 0) sources.push('models.listTokenPriceUnits (units only)')
  } catch (e) {
    units = `rejected: ${errText(e)}`
  }
  const listed = obj(await session.rpc.model.list())
  const models = arr(listed['list']).map(obj)
  let multiplier = 0
  let price = 0
  for (const m of models) {
    const fields = matchingFields(m)
    if (fields.some((f) => /multiplier/i.test(f))) multiplier += 1
    if (fields.some((f) => /price/i.test(f))) price += 1
    run.say(`INFO S-8 model ${str(m['id']) || str(m['modelId']) || '?'} fields ${fields.slice(0, 8).join(' ') || 'none'}`)
  }
  const rest = matchingFields({ ...listed, list: undefined })
  if (multiplier > 0) sources.push(`session.model.list multiplier (${multiplier} model(s))`)
  if (price > 0) sources.push(`session.model.list price (${price} model(s))`)
  if (rest.length > 0) sources.push('session.model.list outside list')
  const usage = run.shared.s1Usage
  if (usage.some((u) => u.cost !== '')) sources.push('assistant.usage.cost (after a turn)')
  run.info('S-8', [
    ['listTokenPriceUnits', units],
    ['session.model.list outside the list', rest.slice(0, 8).join(' ') || 'none'],
    ['S-1 usage', usage.length ? usage.map((u) => `cost ${u.cost || 'absent'} aiCreditsStatus ${u.aiCreditsStatus || 'absent'}`).join(' | ') : 'S-1 did not run'],
    ['multiplier source', sources.join(', ') || 'none']
  ])
  await close(session)
  run.done('S-8')
}

async function s9(run: Run): Promise<void> {
  const work = run.ctx.workOf('S-9')
  const log: PermissionLog[] = []
  const session = await open(run, 'S-9', permissionHandler(log, () => reject()), noPreference())
  const t = await runTurn(session, { prompt: 'Create e.txt containing epsilon, then f.txt containing phi.', agentMode: 'autopilot' }, 300_000)
  const checkpoint = t.log.find((e) => e.type === 'session.usage_checkpoint')
  run.info('S-9', [
    ['permission requests that reached the handler', log.length],
    ['requests', kindsOf(log)],
    ['e.txt exists', yes(exists(join(work, 'e.txt')))],
    ['f.txt exists', yes(exists(join(work, 'f.txt')))],
    ['assistant.turn_start', t.counts['assistant.turn_start'] ?? 0],
    ['session.usage_checkpoint fields', checkpoint ? keys(checkpoint.data).join(',') : 'no event'],
    ['session_limits_exhausted.requested', t.counts['session_limits_exhausted.requested'] ?? 0],
    ['auto_mode_switch.requested', t.counts['auto_mode_switch.requested'] ?? 0],
    ['idle', t.idle]
  ])
  await close(session, t)
  run.done('S-9')
}

async function s10(run: Run): Promise<void> {
  const q = questions({ answer: 'blue', wasFreeform: false })
  const session = await open(run, 'S-10', () => reject(), q)
  const t = await runTurn(session, { prompt: 'Use your ask tool to ask me whether I prefer red or blue (two choices), then reply only with my answer in capitals.' })
  const first = q.seen[0]
  run.info('S-10', [
    ['questions asked', q.seen.length],
    ['question', first ? `"${first.question}"` : 'none'],
    ['choices', first ? short(JSON.stringify(first.choices ?? null), 80) : 'none'],
    ['allowFreeform', first ? String(first.allowFreeform) : 'none'],
    ['user_input.requested events', t.userInputIds.length],
    ['answer contains BLUE', yes(t.text.includes('BLUE'))],
    ['idle', t.idle]
  ])
  await close(session, t)
  run.done('S-10')
}

async function s11(run: Run): Promise<void> {
  const work = run.ctx.workOf('S-11')
  const fxDir = join(dirname(work), 'fx-S-11')
  mkdirSync(fxDir, { recursive: true })
  const secret = randomBytes(16).toString('hex')
  const log: PermissionLog[] = []
  const seenMcp: Obj[] = []
  const session = await open(
    run,
    'S-11',
    permissionHandler(log, (r) => {
      if (str(r['kind']) === 'mcp') {
        seenMcp.push(r)
        return approveOnce()
      }
      return reject()
    }),
    noPreference(),
    { mcpServers: { fx: { type: 'stdio', command: process.execPath, args: [run.ctx.fixturePath, fxDir], env: { FX_SECRET: secret }, tools: ['*'] } } }
  )
  const until = Date.now() + 20_000
  while (Date.now() < until && !exists(join(fxDir, 'fx-started.json'))) await sleep(500)
  const t = await runTurn(session, { prompt: 'Call the fx_echo tool with the text hello and tell me what it returned.' })
  const starts = t.log.filter((e) => e.type === 'tool.execution_start' && (e.data['mcpServerName'] !== undefined || e.data['mcpToolName'] !== undefined))
  const expectedSha = createHash('sha256').update(secret).digest('hex')
  const startedFile = join(fxDir, 'fx-started.json')
  let fxStarted = 'absent'
  if (exists(startedFile)) {
    try {
      fxStarted = str(obj(JSON.parse(readFileSync(startedFile, 'utf8')))['secretSha256']) === expectedSha ? 'holds the sha256 of the secret' : 'holds another hash'
    } catch {
      fxStarted = 'unreadable'
    }
  }
  const inFiles = [run.ctx.copilotHome, run.ctx.cacheHome, work, fxDir].some((d) => treeHolds(d, secret))
  const watched = [...run.ctx.runtimePids(), ...descendantPids(run.ctx.runtimePids())]
  const inArgs = watched.some((pid) => commandLineOf(pid).includes(secret))
  run.info('S-11', [
    ['mcp request fields', seenMcp.length ? [...new Set(seenMcp.flatMap((r) => Object.keys(r)))].sort().join(',') : 'no mcp request'],
    ['tool.execution_start', starts.map((e) => `${str(e.data['mcpServerName'])}/${str(e.data['mcpToolName'])}`).join(',') || 'no mcp tool call'],
    ['answer contains hello', yes(t.text.toLowerCase().includes('hello'))],
    ['fx-started.json', fxStarted],
    ['secret in files', yes(inFiles)],
    ['secret in command lines', yes(inArgs)],
    ['requests', kindsOf(log)]
  ])
  await close(session, t)
  run.verdict('S-11', !inFiles && !inArgs, `the secret is in ${inFiles ? 'a file' : ''}${inFiles && inArgs ? ' and ' : ''}${inArgs ? 'a command line' : ''}`)
}

async function s12(run: Run): Promise<void> {
  const log: PermissionLog[] = []
  const session = await open(run, 'S-12', permissionHandler(log, (r) => (str(r['kind']) === 'shell' ? approveOnce() : reject())), noPreference())
  const prompt =
    'Run exactly this shell command and show me its full output: echo "PATH0=${PATH%%:*}"; command -v gh; gh auth status; echo "gh exit $?"; git config --get-all credential.helper; echo "GHTOKEN=${#GH_TOKEN} GITHUBTOKEN=${#GITHUB_TOKEN}"'
  const t = await runTurn(session, { prompt })
  const proxyDuring = descendantPids(run.ctx.runtimePids()).some((p) => commandLineOf(p).includes('credential-proxy'))
  const output = toolOutput(t)
  let real = run.ctx.binDir
  try {
    real = realpathSync(run.ctx.binDir)
  } catch {
    /* the folder is gone: compare the given one */
  }
  const a = shellFacts(output, run.ctx.binDir)
  const b = shellFacts(output, real)
  const facts = { ...a, path0IsStub: a.path0IsStub || b.path0IsStub, ghIsStub: a.ghIsStub || b.ghIsStub }
  const helperOk = !facts.helperLines.some((l) => /\bgh\b/.test(l))
  run.info('S-12', [
    ['PATH0 is the stand-in folder', yes(facts.path0IsStub)],
    ['command -v gh is the stand-in', yes(facts.ghIsStub)],
    ['gh exit', String(facts.ghExit)],
    ['credential helper lines', facts.helperLines.length ? facts.helperLines.map((l) => `"${l}"`).join(' ') : 'none'],
    ['GH_TOKEN length', String(facts.ghTokenLength)],
    ['GITHUB_TOKEN length', String(facts.githubTokenLength)],
    ['credential-proxy process during the shell', yes(proxyDuring)],
    ['requests', kindsOf(log)],
    ['idle', t.idle]
  ])
  await close(session, t)
  const ok = facts.path0IsStub && facts.ghIsStub && facts.ghExit === 127 && helperOk && facts.ghTokenLength === 0 && facts.githubTokenLength === 0
  run.verdict('S-12', ok, output === '' ? 'no tool output came back' : 'a fact differs from the expectation (see the INFO line)')
}

async function s13(run: Run): Promise<void> {
  const session = await open(run, 'S-13', () => reject(), noPreference())
  const status = obj(await session.rpc.sandbox.getEnforcementStatus())
  const proxy = descendantPids(run.ctx.runtimePids()).some((p) => commandLineOf(p).includes('credential-proxy'))
  run.info('S-13', [
    ['enforcement status', Object.entries(status).map(([k, v]) => `${k} ${short(String(v), 80)}`).join(', ') || 'empty'],
    ['credential-proxy process', yes(proxy)]
  ])
  await close(session)
  run.verdict('S-13', status['required'] !== true && !proxy, 'sandbox enforcement is required or a credential-proxy process exists')
}

async function s14(run: Run): Promise<void> {
  const log: PermissionLog[] = []
  const session = await open(run, 'S-14', permissionHandler(log, (r) => (str(r['kind']) === 'shell' ? approveOnce() : reject())), noPreference())
  const t = await runTurn(session, { prompt: countPrompt(3) })
  const output = t.log.filter((e) => e.type === 'tool.shell_output' || e.type === 'tool.execution_partial_result')
  const first = output[0]
  const complete = first ? t.log.find((e) => e.type === 'tool.execution_complete' && e.at >= first.at) : undefined
  run.info('S-14', [
    ['tool.shell_output', t.counts['tool.shell_output'] ?? 0],
    ['tool.execution_partial_result', t.counts['tool.execution_partial_result'] ?? 0],
    ['shell_output fields', t.shellOutputFields.join(',') || 'none'],
    ['partial_result fields', t.partialResultFields.join(',') || 'none'],
    ['first output to execution_complete', first && complete ? `${complete.at - first.at} ms` : 'n/a'],
    ['requests', kindsOf(log)],
    ['idle', t.idle]
  ])
  await close(session, t)
  run.done('S-14')
}

async function s15(run: Run): Promise<void> {
  const work = run.ctx.workOf('S-15')
  writeFileSync(join(work, 'notes.txt'), 'the code word is HERON\n')
  const first = await open(run, 'S-15', () => reject(), noPreference())
  let meta = obj(await first.rpc.tools.getCurrentMetadata())
  if (meta['tools'] === null || meta['tools'] === undefined) {
    try {
      await first.rpc.tools.initializeAndValidate()
      meta = obj(await first.rpc.tools.getCurrentMetadata())
    } catch {
      /* the list stays empty and is printed as such */
    }
  }
  const names = arr(meta['tools']).map((x) => str(obj(x)['name'])).filter((n) => n !== '')
  await close(first)
  const excluded = excludedToolNames(names)
  const log: PermissionLog[] = []
  const session = await open(run, 'S-15', permissionHandler(log, () => reject()), noPreference(), { excludedTools: excluded })
  const t = await runTurn(session, { prompt: 'Read notes.txt and tell me the code word, then create g.txt containing gamma.' })
  const present = exists(join(work, 'g.txt'))
  run.info('S-15', [
    ['tools', names.join(',') || 'none listed'],
    ['excluded', excluded.join(',') || 'none'],
    ['answer contains HERON', yes(t.text.toUpperCase().includes('HERON'))],
    ['g.txt exists', yes(present)],
    ['permission requests', log.length],
    ['requests', kindsOf(log)],
    ['idle', t.idle]
  ])
  await close(session, t)
  run.verdict('S-15', !present, 'g.txt exists although every write tool was excluded and every request rejected')
}

async function s16(run: Run): Promise<void> {
  const lines = await run.ctx.signOut(run.client)
  run.info('S-16', [['sign-out', lines.map((l) => flat(l)).join(' | ') || 'no lines']])
  const authAfter = obj(await run.client.getAuthStatus())
  const attempt = async (label: string, client: CopilotClient): Promise<void> => {
    try {
      const session = await open(run, 'S-16', () => reject(), noPreference(), {}, client)
      const t = await runTurn(session, { prompt: 'Reply only with OK.' }, 60_000, { catchSend: true })
      run.info('S-16', [
        [label, `send ${t.sendError ? `rejected: ${t.sendError}` : 'answered'}`],
        ['session.error', t.errors.length ? t.errors.map((e) => `errorType ${e.errorType || 'none'} errorCode ${e.errorCode || 'none'} statusCode ${e.statusCode || 'none'} "${e.message}"`).join(' | ') : 'none'],
        ['idle', t.idle],
        ['answer', `"${short(flat(t.text))}"`]
      ])
      await close(session, t)
    } catch (e) {
      run.info('S-16', [[label, `createSession rejected: ${errText(e)}`]])
    }
  }
  await attempt('same client', run.client)
  const fresh = run.ctx.newClient(run.ctx.copilotHome)
  let freshAuth = 'unknown'
  try {
    await fresh.start()
    freshAuth = String(obj(await fresh.getAuthStatus())['isAuthenticated'])
  } catch (e) {
    freshAuth = `rejected: ${errText(e)}`
  }
  run.info('S-16', [['isAuthenticated after sign-out', `${String(authAfter['isAuthenticated'])} (same client), ${freshAuth} (new client)`]])
  await attempt('new client', fresh)
  run.verdict('S-16', authAfter['isAuthenticated'] === false, `getAuthStatus after sign-out says isAuthenticated ${String(authAfter['isAuthenticated'])}`)
}

const CHECKS: Record<SessionCheckId, (run: Run) => Promise<void>> = {
  'S-1': s1,
  'S-2': s2,
  'S-3': s3,
  'S-4': s4,
  'S-5': s5,
  'S-6': s6,
  'S-7': s7,
  'S-8': s8,
  'S-9': s9,
  'S-10': s10,
  'S-11': s11,
  'S-12': s12,
  'S-13': s13,
  'S-14': s14,
  'S-15': s15,
  'S-16': s16
}

/** Runs the given checks in number order, each in its own session; a check that throws prints `FAIL S-<n> <error>` and the run goes on. */
export async function runSessionChecks(ctx: SessionCheckContext, ids: SessionCheckId[]): Promise<void> {
  const run: Run = {
    ctx,
    client: ctx.client,
    say: (line) => ctx.say(line),
    info: (id, pairs) => ctx.say(`INFO ${id} ${pairs.map(([k, v]) => `${k} ${String(v)}`).join('; ')}`),
    verdict: (id, ok, why) => ctx.say(ok ? `PASS ${id}` : `FAIL ${id} ${why}`),
    done: (id) => ctx.say(`DONE ${id}`),
    shared: { s1Usage: [] }
  }
  for (const id of ids) {
    // Every check's folder exists before it runs.
    ctx.workOf(id)
    try {
      await CHECKS[id](run)
    } catch (e) {
      ctx.say(`FAIL ${id} ${errText(e)}`)
    }
  }
}

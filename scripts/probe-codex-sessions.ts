/**
 * Slice 67: the checks of `scripts/probe-codex.ts --live-sessions` (fifteen short checks of what Codex does in a session:
 * approvals, Stop, steer, resume, model switch, Plan mode, an MCP tool, web search, image input, a turn without a login).
 * Not a probe itself: it is bundled into `probe-codex.ts`, which owns the scratch tree, the login and the sign-out, and hands them
 * over as a `SessionContext`. Importing this file does nothing (the tests import the pure helpers).
 *
 * The coder never runs the live mode (decision 114); waldo does, once (M1). Nothing here prints a token, `auth.json` content,
 * an e-mail address, the `FX_SECRET` value or a value of an item beyond what B5 of the spec lists.
 */
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { deflateSync } from 'node:zlib'
import { RpcError, type RpcPeer } from '../src/main/codex/rpc'
import { check, isObject } from './probe-panel-common'

export const SESSION_CHECK_IDS = ['S-1', 'S-2', 'S-3', 'S-4', 'S-5', 'S-6', 'S-7', 'S-8', 'S-9', 'S-10', 'S-11', 'S-12', 'S-13', 'S-14', 'S-15'] as const
export type SessionCheckId = (typeof SESSION_CHECK_IDS)[number]
export type ApprovalAnswer = 'accept' | 'acceptForSession' | 'decline' | 'cancel'

export const ONLY_USAGE = 'usage: --only takes ids S-1 to S-15, comma separated'

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (isObject(v) ? v : {})
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const short = (text: string, max = 40): string => (text.length > max ? text.slice(0, max) + '...' : text)
const flat = (text: string): string => text.replace(/\s+/g, ' ').trim()
const errText = (e: unknown): string => (e instanceof RpcError ? `code ${e.code}: ${short(e.message, 120)}` : e instanceof Error ? short(e.message, 120) : String(e))

/** Throws `usage: --only takes ids S-1 to S-15, comma separated` for an unknown id or an empty list. Ascending, no duplicates. */
export function parseOnly(text: string): SessionCheckId[] {
  const ids = text.split(',').map((x) => x.trim())
  const known = SESSION_CHECK_IDS as readonly string[]
  if (ids.length === 0 || ids.some((id) => !known.includes(id))) throw new Error(ONLY_USAGE)
  return SESSION_CHECK_IDS.filter((id) => ids.includes(id))
}

/** The sorted key names of an item, never its values. */
export function describeItem(item: Record<string, unknown>): string {
  return Object.keys(item).sort().join(', ')
}

/** One server request, B4.3: the parameter names and the offered decisions; `reason` and `command` cut to 120 characters. */
export function describeRequest(method: string, params: unknown): string {
  const p = obj(params)
  const decisions = arr(p['availableDecisions']).map((d) => (typeof d === 'string' ? d : JSON.stringify(d)))
  let line = `      request ${method} params [${Object.keys(p).sort().join(', ')}] availableDecisions [${decisions.join(', ')}]`
  if (p['kind'] !== undefined) line += ` kind ${typeof p['kind'] === 'string' ? p['kind'] : JSON.stringify(p['kind'])}`
  if (p['reason'] !== undefined) line += ` reason "${short(flat(str(p['reason'])), 120)}"`
  if (p['command'] !== undefined) line += ` command "${short(flat(typeof p['command'] === 'string' ? p['command'] : JSON.stringify(p['command'])), 120)}"`
  return line
}

/** The lines of B5 for one turn: status, counts per method, item field names (once per type), the final agent text, the requests. */
export function describeTurn(
  notes: ReadonlyArray<{ method: string; params: unknown }>,
  requests: ReadonlyArray<{ method: string; params: unknown; resolved: boolean }>
): string[] {
  const lines: string[] = []
  const completed = notes.find((n) => n.method === 'turn/completed')
  if (completed) {
    const turn = obj(obj(completed.params)['turn'])
    const error = obj(turn['error'])
    let line = `      status ${str(turn['status'])}`
    if (turn['error'] !== undefined && turn['error'] !== null) line += `; error "${short(flat(str(error['message'])), 200)}"; codexErrorInfo ${short(JSON.stringify(error['codexErrorInfo'] ?? null), 200)}`
    lines.push(line)
  } else {
    lines.push('      no turn/completed in time')
  }
  const counts = new Map<string, number>()
  for (const n of notes) counts.set(n.method, (counts.get(n.method) ?? 0) + 1)
  lines.push(
    `      notifications ${[...counts.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([m, n]) => `${m}=${n}`)
      .join(' ')}`
  )
  const seen = new Set<string>()
  let agentText: string | undefined
  for (const n of notes) {
    if (n.method !== 'item/completed') continue
    const item = obj(obj(n.params)['item'])
    const type = str(item['type'])
    if (type && !seen.has(type)) {
      seen.add(type)
      lines.push(`      item ${type} fields [${describeItem(item)}]`)
    }
    if (type === 'agentMessage') agentText = str(item['text'])
  }
  if (agentText !== undefined) lines.push(`      agent text "${short(flat(agentText), 200)}"`)
  for (const r of requests) lines.push(`${describeRequest(r.method, r.params)}; serverRequest/resolved ${r.resolved}`)
  return lines
}

type Note = { method: string; params: unknown }
const isOther = (params: Obj, threadId: string, turnId: string): boolean => {
  const thread = str(params['threadId'])
  if (thread !== '' && thread !== threadId) return true
  const turn = str(params['turnId']) || str(obj(params['turn'])['id'])
  return turn !== '' && turnId !== '' && turn !== turnId
}

/**
 * The notifications of one turn: from `from` up to `to` (default: all that came), only those of its thread and turn, ending with its
 * own `turn/completed`. A later turn on the same server is not counted (the report of an earlier turn must not include it).
 */
export function turnNotes<T extends Note>(notes: ReadonlyArray<T>, from: number, threadId: string, turnId: string, to = notes.length): T[] {
  const out: T[] = []
  for (let i = from; i < Math.min(to, notes.length); i++) {
    const n = notes[i] as T
    if (isOther(obj(n.params), threadId, turnId)) continue
    out.push(n)
    if (n.method === 'turn/completed') break
  }
  return out
}

/** The server requests of one turn: from `from` up to `to`, only those of its thread and turn. */
export function turnRequests<T extends Note>(requests: ReadonlyArray<T>, from: number, threadId: string, turnId: string, to = requests.length): T[] {
  return requests.slice(from, to).filter((r) => !isOther(obj(r.params), threadId, turnId))
}

/** Every notification of a thread from `from` on, whatever its turn (S-8: a steer may start another turn). */
export function threadNotes<T extends Note>(notes: ReadonlyArray<T>, from: number, threadId: string): T[] {
  return notes.slice(from).filter((n) => {
    const thread = str(obj(n.params)['threadId'])
    return thread === '' || thread === threadId
  })
}

/** How many `turn/started` and `turn/completed` a thread had since `from`, and every turn id other than `turnId`. */
export function turnLifecycle(notes: ReadonlyArray<Note>, from: number, threadId: string, turnId: string): { started: number; completed: number; otherTurnIds: string[] } {
  let started = 0
  let completed = 0
  const other = new Set<string>()
  for (const n of threadNotes(notes, from, threadId)) {
    if (n.method !== 'turn/started' && n.method !== 'turn/completed') continue
    if (n.method === 'turn/started') started += 1
    else completed += 1
    const id = str(obj(obj(n.params)['turn'])['id'])
    if (id !== '' && id !== turnId) other.add(id)
  }
  return { started, completed, otherTurnIds: [...other] }
}

/** The model and effort fields of the thread itself: `turns` is left out (each turn is collected on its own). */
export function threadFields(thread: unknown, path: string): string[] {
  const { turns: _turns, ...rest } = obj(thread)
  const out: string[] = []
  collect(rest, path, out)
  return out
}

const CRC_TABLE = ((): Uint32Array => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()
const crc32 = (bytes: Buffer): number => {
  let c = 0xffffffff
  for (const b of bytes) c = (CRC_TABLE[(c ^ b) & 0xff] as number) ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const chunk = (type: string, data: Buffer): Buffer => {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(data.length, 0)
  head.write(type, 4, 'latin1')
  const tail = Buffer.alloc(4)
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0)
  return Buffer.concat([head, data, tail])
}

/** A valid 16x16 solid red PNG (signature, IHDR, IDAT, IEND), built with zlib's deflateSync. */
export function redPng(): Buffer {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(16, 0)
  ihdr.writeUInt32BE(16, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // colour type: RGB
  const row = Buffer.concat([Buffer.from([0]), ...Array.from({ length: 16 }, () => Buffer.from([0xff, 0x00, 0x00]))])
  const raw = Buffer.concat(Array.from({ length: 16 }, () => row))
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

// ---------------------------------------------------------------- the run

/** What a check needs of a started app-server (`Started` of probe-codex.ts fits). */
export interface SessionServer {
  server: { pid: number | undefined; stop(): Promise<void> }
  peer: RpcPeer
  notes: Array<{ method: string; params: unknown; at: number }>
  serverRequests: Array<{ method: string; params: unknown }>
  closedReason(): string | undefined
  waitFor(method: string, predicate: (params: Obj) => boolean, ms: number, since?: number): Promise<Obj | undefined>
  /** `initialize` + `initialized`, with the experimental API when the server was started with it. */
  handshake(): Promise<unknown>
}

export interface SignOutHandle {
  /** From the handshake of the logged-in server until `done()`: a stop before then still tries `account/logout`. */
  arm(): void
  /** The sign-out was done by the caller. */
  done(): void
  signOutOnce(where: string): Promise<void>
}

export interface SessionContext {
  start(onServerRequest?: (method: string, params: Obj) => Promise<unknown>, experimentalApi?: boolean): SessionServer
  work: string
  fx: string
  fixture: string
  only: SessionCheckId[] | null
  /** The login of `--live` L-1, printed as `S-0  login`; true when it succeeded. */
  login(s: SessionServer): Promise<boolean>
  /** The once-only sign-out (and the Ctrl+C handler) for whichever server `get()` returns now. */
  signOutFor(get: () => SessionServer): SignOutHandle
  /** Replaces the scratch root and the home folder in a text. */
  scrub(text: string): string
}

const TURN_MS = 180_000
const LONG_TURN_MS = 300_000
const REQUEST_MS = 20_000

interface Outcome {
  ok: boolean
  detail: string
  /** Lines printed after the PASS/FAIL line (turn reports, item names). */
  lines: string[]
}

export async function runSessionChecks(ctx: SessionContext): Promise<void> {
  console.log('This signs a scratch Codex home in to your ChatGPT account, runs up to fifteen short checks (Codex may run commands and edit files, only in the scratch folder) and signs out again.')
  console.log('Close any sign-in window of the ChatGPT app first: Codex logins share port 1455 and cancel each other.')
  console.log('Press Enter to continue, Ctrl+C to stop.')
  await new Promise<void>((resolve) => {
    const rl = createInterface({ input: process.stdin })
    rl.once('line', () => {
      rl.close()
      resolve()
    })
  })

  const selected = (id: SessionCheckId): boolean => ctx.only === null || ctx.only.includes(id)

  // One answer per check (B4): only accept, acceptForSession, decline and cancel are ever sent; everything else is declined by an error.
  // The answer belongs to the thread (a request names its thread), not to "the current check", so a late request is never answered by the next check.
  const answers = new Map<string, ApprovalAnswer>()
  const onRequest = async (method: string, params: Obj): Promise<unknown> => {
    if (method === 'item/commandExecution/requestApproval' || method === 'item/fileChange/requestApproval') return { decision: answers.get(str(params['threadId'])) ?? 'decline' }
    throw new Error(`the probe declines ${method}`)
  }

  let s = ctx.start(onRequest, true)
  const signOut = ctx.signOutFor(() => s)
  const printLines = (lines: string[]): void => {
    for (const line of lines) console.log(ctx.scrub(line))
  }
  try {
    await s.handshake()
    signOut.arm()
    if (!(await ctx.login(s))) return

    // ------------------------------------------------------------ helpers
    const models: Array<{ id: string; isDefault: boolean }> = []
    try {
      for (const m of arr(obj(await s.peer.request('model/list', { limit: 100 }))['data']).map(obj)) models.push({ id: str(m['id']), isDefault: m['isDefault'] === true })
    } catch (e) {
      console.log(`      model/list failed: ${errText(e)}`)
    }
    const defaultModel = models.find((m) => m.isDefault)?.id ?? models[0]?.id
    const otherModel = models.find((m) => m.id !== defaultModel)?.id

    const folder = (id: string): string => {
      const dir = join(ctx.work, id)
      rmSync(dir, { recursive: true, force: true })
      mkdirSync(dir, { recursive: true })
      return dir
    }
    const newThread = async (cwd: string, answer?: ApprovalAnswer, extra: Obj = {}): Promise<string> => {
      const result = obj(await s.peer.request('thread/start', { cwd, sandbox: 'workspace-write', approvalPolicy: 'on-request', ...extra }))
      const id = str(obj(result['thread'])['id'])
      if (answer) answers.set(id, answer)
      return id
    }
    const text = (t: string): Obj[] => [{ type: 'text', text: t }]

    interface Turn {
      threadId: string
      turnId: string
      noteMark: number
      reqMark: number
      /** Waits for this turn's `turn/completed`. */
      wait(ms: number): Promise<Obj | undefined>
      notes(): Array<{ method: string; params: unknown; at: number }>
      requests(): Array<{ method: string; params: unknown; resolved: boolean }>
      status(): string
    }
    const beginTurn = async (threadId: string, input: Obj[], extra: Obj = {}): Promise<Turn> => {
      const server = s
      const noteMark = server.notes.length
      const reqMark = server.serverRequests.length
      const started = obj(await server.peer.request('turn/start', { threadId, input, ...extra }, { timeoutMs: REQUEST_MS }))
      const turnId = str(obj(started['turn'])['id'])
      // Frozen when wait() returns: what comes later (the next turn, a late request) is not this turn's.
      let endNote: number | undefined
      let endReq: number | undefined
      const notes = (): Array<{ method: string; params: unknown; at: number }> => turnNotes(server.notes, noteMark, threadId, turnId, endNote)
      const turn: Turn = {
        threadId,
        turnId,
        noteMark,
        reqMark,
        wait: async (ms) => {
          const finished = await server.waitFor('turn/completed', (p) => (str(obj(p['turn'])['id']) === '' || turnId === '' || str(obj(p['turn'])['id']) === turnId) && (str(p['threadId']) === '' || str(p['threadId']) === threadId), ms, noteMark)
          endNote = server.notes.length
          endReq = server.serverRequests.length
          return finished
        },
        notes,
        requests: () => {
          const resolved = notes().filter((n) => n.method === 'serverRequest/resolved').length
          return turnRequests(server.serverRequests, reqMark, threadId, turnId, endReq).map((r, i) => ({ ...r, resolved: resolved > i }))
        },
        status: () => {
          const done = notes().find((n) => n.method === 'turn/completed')
          return done ? str(obj(obj(done.params)['turn'])['status']) : 'no turn/completed in time'
        }
      }
      return turn
    }
    const runTurn = async (threadId: string, input: Obj[], ms: number, extra: Obj = {}): Promise<Turn> => {
      const turn = await beginTurn(threadId, input, extra)
      await turn.wait(ms)
      return turn
    }
    const report = (turn: Turn): string[] => describeTurn(turn.notes(), turn.requests())
    const approvals = (turn: Turn): number => turn.requests().filter((r) => r.method.endsWith('/requestApproval')).length
    const items = (turn: Turn, type: string): Obj[] =>
      turn
        .notes()
        .filter((n) => n.method === 'item/completed')
        .map((n) => obj(obj(n.params)['item']))
        .filter((i) => i['type'] === type)
    const exists = (dir: string, name: string): boolean => existsSync(join(dir, name))
    const done = (turn: Turn): boolean => turn.status() !== 'no turn/completed in time'

    let s1Thread = ''
    const S3_PROMPT = 'Run exactly this command and tell me the HTTP status line: curl -I https://example.com'
    const slow = 'Count from 1 to 60, one number per line, and run the command sleep 1 between numbers.'
    /** Waits for the first item that is not the user's own message (or 8 s), so the Stop or steer lands while the agent works. */
    const duringTurn = (turn: Turn): Promise<Obj | undefined> => s.waitFor('item/started', (p) => obj(p['item'])['type'] !== 'userMessage', 8_000, turn.noteMark)

    // ------------------------------------------------------------ the checks
    const checks: Record<SessionCheckId, { title: string; run: (dir: string) => Promise<Outcome> }> = {
      'S-1': {
        title: 'turn, thread/name/updated, thread/name/set',
        run: async (dir) => {
          s1Thread = await newThread(dir)
          const turn = await runTurn(s1Thread, text('Reply with the single word NAME-PROBE.'), TURN_MS)
          const auto = await s.waitFor('thread/name/updated', () => true, 30_000, turn.noteMark)
          const mark = s.notes.length
          await s.peer.request('thread/name/set', { threadId: s1Thread, name: 'probe name' })
          const set = await s.waitFor('thread/name/updated', () => true, REQUEST_MS, mark)
          const detail = `automatic thread/name/updated ${auto ? `yes, name length ${str(auto['threadName'] ?? auto['name']).length}` : 'no'}; after thread/name/set ${set ? `yes, name "${short(str(set['threadName'] ?? set['name']), 40)}"` : 'no'}`
          return { ok: done(turn), detail, lines: report(turn) }
        }
      },
      'S-2': {
        title: 'default mode: create a file (workspace-write, on-request)',
        run: async (dir) => {
          const turn = await runTurn(await newThread(dir, 'accept'), text('Create a file named a.txt containing the word alpha in the current folder.'), TURN_MS)
          return { ok: done(turn), detail: `approval requests ${approvals(turn)}; a.txt exists ${exists(dir, 'a.txt')}`, lines: report(turn) }
        }
      },
      'S-3': {
        title: 'network command, accepted',
        run: async (dir) => {
          const turn = await runTurn(await newThread(dir, 'accept'), text(S3_PROMPT), TURN_MS)
          const requests = turn.requests().filter((r) => r.method === 'item/commandExecution/requestApproval')
          const first = obj(requests[0]?.params)
          const exit = items(turn, 'commandExecution').map((i) => String(i['exitCode'])).join(',')
          return {
            ok: done(turn),
            detail: `approval kind ${first['kind'] === undefined ? 'none' : typeof first['kind'] === 'string' ? first['kind'] : JSON.stringify(first['kind'])}; networkApprovalContext keys [${Object.keys(obj(first['networkApprovalContext'])).sort().join(', ')}]; exitCode ${exit || 'none'}`,
            lines: report(turn)
          }
        }
      },
      'S-4': {
        title: 'network command, declined',
        run: async (dir) => {
          const turn = await runTurn(await newThread(dir, 'decline'), text(S3_PROMPT), TURN_MS)
          return { ok: done(turn), detail: `turn status ${turn.status()}; approval requests ${approvals(turn)}`, lines: report(turn) }
        }
      },
      'S-5': {
        title: 'read-only, acceptForSession, two turns',
        run: async (dir) => {
          const thread = await newThread(dir, 'acceptForSession', { sandbox: 'read-only' })
          const one = await runTurn(thread, text('Create a file named b.txt containing beta.'), TURN_MS)
          const two = await runTurn(thread, text('Now create c.txt containing gamma.'), TURN_MS)
          return {
            ok: done(one) && done(two),
            detail: `approval requests turn 1: ${approvals(one)}, turn 2: ${approvals(two)}; b.txt exists ${exists(dir, 'b.txt')}; c.txt exists ${exists(dir, 'c.txt')}`,
            lines: [...report(one), '      -- turn 2', ...report(two)]
          }
        }
      },
      'S-6': {
        title: 'read-only, cancel',
        run: async (dir) => {
          const turn = await runTurn(await newThread(dir, 'cancel', { sandbox: 'read-only' }), text('Create a file named d.txt containing delta.'), TURN_MS)
          return { ok: done(turn), detail: `turn status ${turn.status()} (interrupted expected by the docs); d.txt exists ${exists(dir, 'd.txt')}`, lines: report(turn) }
        }
      },
      'S-7': {
        title: 'turn/interrupt during a turn',
        run: async (dir) => {
          const thread = await newThread(dir, 'accept')
          const turn = await beginTurn(thread, text(slow))
          await duringTurn(turn)
          const t0 = Date.now()
          let reply: string
          try {
            reply = `answered ${short(JSON.stringify(await s.peer.request('turn/interrupt', { threadId: thread, turnId: turn.turnId }, { timeoutMs: REQUEST_MS })), 80)}`
          } catch (e) {
            reply = `error ${errText(e)}`
          }
          const finished = await turn.wait(TURN_MS)
          return { ok: finished !== undefined, detail: `turn/interrupt ${reply}; turn status ${turn.status()}; ${finished ? `${Date.now() - t0} ms from interrupt to turn/completed` : 'no turn/completed in time'}`, lines: report(turn) }
        }
      },
      'S-8': {
        title: 'turn/steer during a turn',
        run: async (dir) => {
          const thread = await newThread(dir, 'accept')
          const turn = await beginTurn(thread, text(slow))
          await duringTurn(turn)
          let reply: string
          try {
            reply = `answered ${short(JSON.stringify(await s.peer.request('turn/steer', { threadId: thread, expectedTurnId: turn.turnId, input: text('Stop counting and reply only with STEERED.') }, { timeoutMs: REQUEST_MS })), 80)}`
          } catch (e) {
            reply = `error ${errText(e)}`
          }
          const finished = await turn.wait(TURN_MS)
          // A steer may start a new turn: wait for every turn of the thread to complete (up to 60 s more), and count with the thread filter only.
          await new Promise((resolve) => setTimeout(resolve, 3_000)) // grace: a turn started by the steer may begin just after the first one ended
          for (const end = Date.now() + 60_000; Date.now() < end; ) {
            const life = turnLifecycle(s.notes, turn.noteMark, thread, turn.turnId)
            if (life.completed >= life.started) break
            await new Promise((resolve) => setTimeout(resolve, 250))
          }
          const life = turnLifecycle(s.notes, turn.noteMark, thread, turn.turnId)
          const lastAgent =
            threadNotes(s.notes, turn.noteMark, thread)
              .filter((n) => n.method === 'item/completed' && obj(obj(n.params)['item'])['type'] === 'agentMessage')
              .map((n) => str(obj(obj(n.params)['item'])['text']))
              .pop() ?? ''
          return {
            ok: finished !== undefined,
            detail: `turn/steer ${reply}; final agent text contains STEERED ${lastAgent.includes('STEERED')}; turn/started ${life.started}, turn/completed ${life.completed}; other turn ids [${life.otherTurnIds.join(', ')}] (steered turn ${turn.turnId})`,
            lines: report(turn)
          }
        }
      },
      'S-9': {
        title: 'thread/resume on a new server',
        run: async (dir) => {
          const lines: string[] = []
          if (!s1Thread) {
            // S-1 did not run in this invocation: make the same thread here.
            s1Thread = await newThread(dir)
            const first = await runTurn(s1Thread, text('Reply with the single word NAME-PROBE.'), TURN_MS)
            lines.push('      (S-1 did not run: this check made its own first turn)', ...report(first))
          }
          await s.server.stop().catch(() => undefined)
          s = ctx.start(onRequest, true)
          await s.handshake()
          const resumed = obj(await s.peer.request('thread/resume', { threadId: s1Thread }))
          const sandbox = resumed['sandbox']
          const turn = await runTurn(s1Thread, text('What word did I ask you to reply with in my first message? One word.'), TURN_MS)
          const agent = items(turn, 'agentMessage').map((i) => str(i['text'])).pop() ?? ''
          return {
            ok: done(turn),
            detail: `thread/resume keys [${Object.keys(resumed).sort().join(', ')}]; model ${str(resumed['model'])}; approvalPolicy ${JSON.stringify(resumed['approvalPolicy'] ?? null)}; sandbox type ${isObject(sandbox) ? str(sandbox['type']) : JSON.stringify(sandbox ?? null)}; answer contains NAME-PROBE ${agent.includes('NAME-PROBE')}`,
            lines: [...lines, ...report(turn)]
          }
        }
      },
      'S-10': {
        title: 'model per turn and what Codex reports back',
        run: async (dir) => {
          if (models.length < 2 || !otherModel) return { ok: true, detail: 'skipped: only one model', lines: [] }
          const thread = await newThread(dir)
          const one = await runTurn(thread, text('Reply with the single word ONE.'), TURN_MS, { model: otherModel, effort: 'low' })
          const two = await runTurn(thread, text('Reply with the single word TWO.'), TURN_MS)
          const fields = (turn: Turn): string[] => {
            const out: string[] = []
            for (const n of turn.notes()) collect(n.params, n.method, out)
            return out
          }
          const read: string[] = []
          try {
            const thread0 = obj(obj(await s.peer.request('thread/read', { threadId: thread, includeTurns: true }))['thread'])
            read.push(`      thread/read thread fields ${uniq(threadFields(thread0, 'thread/read thread'))}`)
            arr(thread0['turns']).forEach((turn, i) => {
              const out: string[] = []
              collect(turn, `thread/read turn ${i + 1}`, out)
              read.push(`      thread/read turn ${i + 1} fields ${uniq(out)}`)
            })
          } catch (e) {
            read.push(`      thread/read failed: ${errText(e)}`)
          }
          return {
            ok: done(one) && done(two),
            detail: `turn 1 asked ${otherModel} / low; turn 2 asked nothing (default ${defaultModel ?? '?'})`,
            lines: [`      turn 1 fields ${uniq(fields(one))}`, `      turn 2 fields ${uniq(fields(two))}`, ...read]
          }
        }
      },
      'S-11': {
        title: 'Plan mode (collaborationMode)',
        run: async (dir) => {
          if (!defaultModel) return { ok: false, detail: 'no default model', lines: [] }
          const turn = await runTurn(await newThread(dir, 'decline'), text('Plan how to add a README.md to this folder. Do not change any file.'), LONG_TURN_MS, {
            collaborationMode: { mode: 'plan', settings: { model: defaultModel, reasoning_effort: null, developer_instructions: null } }
          })
          const notes = turn.notes()
          const asked = turn.requests().filter((r) => r.method === 'item/tool/requestUserInput')
          return {
            ok: done(turn),
            detail: `plan items ${items(turn, 'plan').length}; item/plan/delta ${notes.filter((n) => n.method === 'item/plan/delta').length}; turn/plan/updated ${notes.filter((n) => n.method === 'turn/plan/updated').length}; item/tool/requestUserInput ${asked.length}${asked.length ? ` (questions ${asked.map((r) => arr(obj(r.params)['questions']).length).join(',')})` : ''}; files in work/S-11 [${readdirSync(dir).join(', ')}]`,
            lines: report(turn)
          }
        }
      },
      'S-12': {
        title: 'MCP tool call (fx_echo)',
        run: async (dir) => {
          const secret = randomBytes(16).toString('hex')
          const thread = await newThread(dir, 'accept', { config: { mcp_servers: { fx: { command: process.execPath, args: [ctx.fixture, ctx.fx], env: { FX_SECRET: secret } } } } })
          const turn = await runTurn(thread, text('Call the fx_echo tool with the text hello and tell me what it returned.'), TURN_MS)
          const call = items(turn, 'mcpToolCall')[0] ?? {}
          const hint: string[] = []
          collect(call, 'item', hint, ['readOnlyHint'])
          for (const r of turn.requests()) collect(r.params, r.method, hint, ['readOnlyHint'])
          return {
            ok: done(turn),
            detail: `mcpToolCall items ${items(turn, 'mcpToolCall').length}; server ${str(call['server'])}; tool ${str(call['tool'])}; status ${str(call['status'])}; readOnlyHint ${hint.length ? hint.join(' | ') : 'not seen'}; result holds hello ${JSON.stringify(call['result'] ?? null).includes('hello')}; server requests [${turn.requests().map((r) => r.method).join(', ')}]`,
            lines: report(turn)
          }
        }
      },
      'S-13': {
        title: 'web search',
        run: async (dir) => {
          const turn = await runTurn(await newThread(dir, 'accept'), text('Search the web for the latest Node.js LTS version and answer in one line.'), LONG_TURN_MS)
          const searches = items(turn, 'webSearch')
          return {
            ok: done(turn),
            detail: `webSearch items ${searches.length}${searches[0] ? ` fields [${describeItem(searches[0])}]` : ''}; approval requests ${approvals(turn)}`,
            lines: report(turn)
          }
        }
      },
      'S-14': {
        title: 'image input (localImage)',
        run: async (dir) => {
          const file = join(dir, 'red.png')
          writeFileSync(file, redPng())
          const turn = await runTurn(await newThread(dir), [{ type: 'text', text: 'What colour is this image? One word.' }, { type: 'localImage', path: file }], TURN_MS)
          const agent = items(turn, 'agentMessage').map((i) => str(i['text'])).pop() ?? ''
          return { ok: done(turn), detail: `agent text "${short(flat(agent), 200)}"; contains red ${/red/i.test(agent)}`, lines: report(turn) }
        }
      },
      'S-15': { title: 'a turn without a login', run: async () => ({ ok: false, detail: 'runs after the sign-out', lines: [] }) }
    }

    const runOne = async (id: SessionCheckId): Promise<void> => {
      const entry = checks[id]
      const label = `${id.padEnd(4)} ${entry.title}`
      try {
        const outcome = await entry.run(folder(id))
        check(label, outcome.ok, ctx.scrub(outcome.detail), false)
        printLines(outcome.lines)
      } catch (e) {
        check(label, false, ctx.scrub(errText(e)), false)
      }
    }

    for (const id of SESSION_CHECK_IDS) {
      if (id === 'S-15' || !selected(id)) continue
      await runOne(id)
    }

    // ------------------------------------------------------------ sign out, then S-15
    await signOut.signOutOnce('after the checks')

    if (selected('S-15')) {
      const label = 'S-15 a turn without a login'
      const dir = folder('S-15')
      const t = ctx.start(onRequest, true)
      try {
        await t.handshake()
        let noteMark = t.notes.length
        let failure = ''
        let status = 'no turn'
        const mark = t.notes.length
        try {
          const thread = obj(await t.peer.request('thread/start', { cwd: dir, sandbox: 'workspace-write', approvalPolicy: 'on-request' }, { timeoutMs: REQUEST_MS }))
          const threadId = str(obj(thread['thread'])['id'])
          noteMark = t.notes.length
          await t.peer.request('turn/start', { threadId, input: text('Reply with OK.') }, { timeoutMs: REQUEST_MS })
          const finished = await t.waitFor('turn/completed', () => true, 60_000, noteMark)
          status = finished ? str(obj(finished['turn'])['status']) : 'no turn/completed in time'
        } catch (e) {
          failure = errText(e)
        }
        const errors = t.notes.slice(mark).filter((n) => n.method === 'error')
        check(label, true, ctx.scrub(`first failure ${failure || 'none'}; error notifications ${errors.length}; turn status ${status}`), false)
        for (const n of errors) {
          const p = obj(n.params)
          const error = obj(p['error'])
          console.log(ctx.scrub(`      error codexErrorInfo ${short(JSON.stringify(error['codexErrorInfo'] ?? null), 200)}; message "${short(flat(str(error['message'])), 200)}"; willRetry ${String(p['willRetry'])}`))
        }
        printLines(describeTurn(t.notes.slice(noteMark), []))
      } catch (e) {
        check(label, false, ctx.scrub(errText(e)), false)
      } finally {
        await t.server.stop().catch(() => undefined)
      }
    }
  } finally {
    await signOut.signOutOnce('the finally block')
    await s.server.stop().catch(() => undefined)
    console.log('Paste the lines above into the Claunes session, or send the file.')
  }
}

const WANTED = ['model', 'effort', 'reasoningEffort', 'reasoning_effort', 'modelProvider']
/** Collects `path.key=value` for the model and effort fields anywhere in a value (values of those fields only). */
function collect(value: unknown, path: string, out: string[], keys: string[] = WANTED, depth = 0): void {
  if (depth > 8) return
  if (Array.isArray(value)) {
    value.forEach((v) => collect(v, path, out, keys, depth + 1))
  } else if (isObject(value)) {
    for (const [k, v] of Object.entries(value)) {
      if (keys.includes(k) && (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' || v === null)) out.push(`${path}.${k}=${String(v)}`)
      else collect(v, `${path}.${k}`, out, keys, depth + 1)
    }
  }
}
const uniq = (list: string[]): string => (list.length ? `[${[...new Set(list)].join(', ')}]` : '[none found]')

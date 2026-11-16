/**
 * Slice 71: the checks of `scripts/probe-codex.ts --live-setup` (ten short checks X-1 to X-10 of what the Codex Setup spec rests on:
 * accepting an MCP elicitation, granular approvals, invoking a skill, instructions, an HTTP MCP server). Like
 * `probe-codex-sessions.ts` it is bundled into `probe-codex.ts`, which owns the scratch tree, the login and the sign-out, and hands them
 * over as a context. Importing this file does nothing (the tests import the pure helpers).
 *
 * The coder never runs the live mode (decision 114); waldo does, once (M1). Nothing here prints a token, `auth.json` content, an e-mail
 * address, the `FX_SECRET` value or the HTTP fixture key. The only things that cross the process boundary are env (the secrets, never argv).
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { RpcError } from '../src/main/codex/rpc'
import { describeTurn, turnNotes, turnRequests, type SessionContext } from './probe-codex-sessions'
import { check, isObject } from './probe-panel-common'

export const SETUP_CHECK_IDS = ['X-1', 'X-2', 'X-3', 'X-4', 'X-5', 'X-6', 'X-7', 'X-8', 'X-9', 'X-10'] as const
export type SetupCheckId = (typeof SETUP_CHECK_IDS)[number]
export const SETUP_ONLY_USAGE = 'usage: --only takes ids X-1 to X-10, comma separated'

/** `SessionContext` of probe-codex-sessions.ts, with the X ids in `only` (that interface is slice 67's and stays as it is). */
export type SetupContext = Omit<SessionContext, 'only'> & { only: SetupCheckId[] | null }

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (isObject(v) ? v : {})
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const short = (text: string, max = 40): string => (text.length > max ? text.slice(0, max) + '...' : text)
const flat = (text: string): string => text.replace(/\s+/g, ' ').trim()
const json = (v: unknown, max: number): string => short(flat(JSON.stringify(v ?? null) ?? 'null'), max)
const errText = (e: unknown): string => (e instanceof RpcError ? `code ${e.code}: ${short(e.message, 200)}` : e instanceof Error ? short(e.message, 200) : String(e))

/** Throws `usage: --only takes ids X-1 to X-10, comma separated` for an unknown id or an empty list. Ascending, no duplicates. */
export function parseSetupOnly(text: string): SetupCheckId[] {
  const ids = text.split(',').map((x) => x.trim())
  const known = SETUP_CHECK_IDS as readonly string[]
  if (ids.length === 0 || ids.some((id) => !known.includes(id))) throw new Error(SETUP_ONLY_USAGE)
  return SETUP_CHECK_IDS.filter((id) => ids.includes(id))
}

/** B5: the skill X-4 to X-6 use. */
export function probeSkillFile(): string {
  return [
    '---',
    'name: probe-skill',
    'description: A probe skill. Use it when asked to use the skill.',
    'allowed-tools: Read',
    '---',
    'When this skill is used, reply with exactly the word SKILLWORD-71 and nothing else.',
    ''
  ].join('\n')
}

/** X-8: 40,960 bytes of filler lines, then the line with the long code word. */
export function longInstructions(): string {
  const line = 'Filler line.\n'
  return line.repeat(Math.ceil(40_960 / line.length)) + 'The long code word is LONGWORD-71.'
}

/** B4.1: what an MCP elicitation is answered with (P3: `content: {}`, `_meta: null`). */
export function elicitationAnswer(accept: boolean): { action: 'accept' | 'decline'; content: Record<string, never> | null; _meta: null } {
  return accept ? { action: 'accept', content: {}, _meta: null } : { action: 'decline', content: null, _meta: null }
}

/** Replaces every secret value in a text with its label (`<key>`), so a printed line can never hold it. */
export function redactSecrets(text: string, secrets: ReadonlyArray<{ value: string; label: string }>): string {
  return secrets.reduce((out, { value, label }) => (value === '' ? out : out.split(value).join(label)), text)
}

/** One elicitation request for the report (X-1): message, mode, requestedSchema, the keys of `_meta` and `serverName`. */
export function describeElicitation(params: unknown): string {
  const p = obj(params)
  const meta = isObject(p['_meta']) ? Object.keys(p['_meta']).sort().join(', ') : p['_meta'] === undefined || p['_meta'] === null ? 'none' : typeof p['_meta']
  return `      elicitation message "${short(flat(str(p['message'])), 200)}" mode ${json(p['mode'], 100)} requestedSchema ${json(p['requestedSchema'], 300)} _meta keys [${meta}] serverName ${json(p['serverName'], 100)}`
}

// ---------------------------------------------------------------- the run

const TURN_MS = 180_000
const REQUEST_MS = 20_000

interface Outcome {
  ok: boolean
  detail: string
  /** Lines printed after the PASS/FAIL line. */
  lines: string[]
}

export async function runSetupChecks(ctx: SetupContext): Promise<void> {
  console.log('This signs a scratch Codex home in to your ChatGPT account, runs up to ten short checks (MCP tools, skills and instructions, only in the scratch folder) and signs out again.')
  console.log('Close any sign-in window of the ChatGPT app first: Codex logins share port 1455 and cancel each other.')
  console.log('Press Enter to continue, Ctrl+C to stop.')
  await new Promise<void>((resolve) => {
    const rl = createInterface({ input: process.stdin })
    rl.once('line', () => {
      rl.close()
      resolve()
    })
  })

  const selected = (id: SetupCheckId): boolean => ctx.only === null || ctx.only.includes(id)

  // B4: the answers belong to the thread (a request names its thread), not to "the current check".
  const acceptElicitation = new Map<string, boolean>()
  const onRequest = async (method: string, params: Obj): Promise<unknown> => {
    if (method === 'mcpServer/elicitation/request') return elicitationAnswer(acceptElicitation.get(str(params['threadId'])) === true)
    if (method === 'item/commandExecution/requestApproval' || method === 'item/fileChange/requestApproval') return { decision: 'accept' }
    throw new Error(`the probe declines ${method}`)
  }

  const s = ctx.start(onRequest, true)
  const signOut = ctx.signOutFor(() => s)
  // Everything printed goes through `out`: the scratch paths and the secrets the probe made (the fixture key, FX_SECRET) never reach the output file.
  const secrets: Array<{ value: string; label: string }> = []
  const out = (text: string): string => redactSecrets(ctx.scrub(text), secrets)
  const printLines = (lines: string[]): void => {
    for (const line of lines) console.log(out(line))
  }
  let httpFixture: ChildProcess | undefined
  const stopFixture = (): void => {
    if (!httpFixture) return
    httpFixture.stdin?.end()
    httpFixture.kill()
    httpFixture = undefined
  }
  process.once('exit', stopFixture)
  try {
    await s.handshake()
    signOut.arm()
    if (!(await ctx.login(s))) return

    // ------------------------------------------------------------ helpers
    const folder = (id: string): string => {
      const dir = join(ctx.work, id)
      rmSync(dir, { recursive: true, force: true })
      mkdirSync(dir, { recursive: true })
      return dir
    }
    const text = (t: string): Obj[] => [{ type: 'text', text: t }]
    const newThread = async (cwd: string, elicit: boolean, extra: Obj = {}): Promise<{ threadId: string; result: Obj }> => {
      const result = obj(await s.peer.request('thread/start', { cwd, sandbox: 'workspace-write', approvalPolicy: 'on-request', ...extra }, { timeoutMs: REQUEST_MS }))
      const threadId = str(obj(result['thread'])['id'])
      acceptElicitation.set(threadId, elicit)
      return { threadId, result }
    }

    interface Turn {
      threadId: string
      noteMark: number
      notes(): Array<{ method: string; params: unknown; at: number }>
      requests(): Array<{ method: string; params: unknown; resolved: boolean }>
      status(): string
    }
    const runTurn = async (threadId: string, input: Obj[], ms = TURN_MS): Promise<Turn> => {
      const noteMark = s.notes.length
      const reqMark = s.serverRequests.length
      const started = obj(await s.peer.request('turn/start', { threadId, input }, { timeoutMs: REQUEST_MS }))
      const turnId = str(obj(started['turn'])['id'])
      await s.waitFor('turn/completed', (p) => (str(obj(p['turn'])['id']) === '' || turnId === '' || str(obj(p['turn'])['id']) === turnId) && (str(p['threadId']) === '' || str(p['threadId']) === threadId), ms, noteMark)
      // Frozen now: what comes later (the next turn, a late request) is not this turn's.
      const endNote = s.notes.length
      const endReq = s.serverRequests.length
      const notes = (): Array<{ method: string; params: unknown; at: number }> => turnNotes(s.notes, noteMark, threadId, turnId, endNote)
      return {
        threadId,
        noteMark,
        notes,
        requests: () => {
          const resolved = notes().filter((n) => n.method === 'serverRequest/resolved').length
          return turnRequests(s.serverRequests, reqMark, threadId, turnId, endReq).map((r, i) => ({ ...r, resolved: resolved > i }))
        },
        status: () => {
          const done = notes().find((n) => n.method === 'turn/completed')
          return done ? str(obj(obj(done.params)['turn'])['status']) : 'no turn/completed in time'
        }
      }
    }
    const report = (turn: Turn): string[] => describeTurn(turn.notes(), turn.requests())
    const done = (turn: Turn): boolean => turn.status() !== 'no turn/completed in time'
    const items = (turn: Turn, type: string): Obj[] =>
      turn
        .notes()
        .filter((n) => n.method === 'item/completed')
        .map((n) => obj(obj(n.params)['item']))
        .filter((i) => i['type'] === type)
    const agentText = (turn: Turn): string => items(turn, 'agentMessage').map((i) => str(i['text'])).pop() ?? ''
    const elicitations = (turn: Turn): Array<{ method: string; params: unknown }> => turn.requests().filter((r) => r.method === 'mcpServer/elicitation/request')
    const elicitationLines = (turn: Turn): string[] => elicitations(turn).map((r) => describeElicitation(r.params))

    const fxSecret = (): string => {
      const value = randomBytes(16).toString('hex')
      secrets.push({ value, label: '<secret>' })
      return value
    }
    const fxConfig = (): Obj => ({ config: { mcp_servers: { fx: { command: process.execPath, args: [ctx.fixture, ctx.fx], env: { FX_SECRET: fxSecret() } } } } })
    /** The facts of the MCP call of a turn: status, whether the result holds a word, the error. */
    const mcpFacts = (turn: Turn, word: string): string => {
      const calls = items(turn, 'mcpToolCall')
      const call = calls[0] ?? {}
      return `elicitations ${elicitations(turn).length}; mcpToolCall items ${calls.length}; server ${str(call['server'])}; tool ${str(call['tool'])}; status ${str(call['status'])}; result holds ${word} ${JSON.stringify(call['result'] ?? null).includes(word)}; error ${json(call['error'], 200)}`
    }
    const notesSince = (mark: number, pattern: RegExp): string[] =>
      s.notes
        .slice(mark)
        .filter((n) => pattern.test(n.method))
        .map((n) => `      ${n.method} "${short(flat(str(obj(n.params)['message']) || str(obj(n.params)['summary']) || JSON.stringify(n.params ?? null)), 200)}"`)

    // X-1's thread, shared by X-2 and X-9; made on demand when those run alone.
    let x1: { threadId: string; turn: Turn } | 'failed' | undefined
    const x1Prompt = 'Call the fx_echo tool with the text hello and tell me what it returned.'
    const ensureX1 = async (): Promise<{ threadId: string; turn: Turn } | undefined> => {
      if (x1 === 'failed') return undefined
      if (x1) return x1
      x1 = 'failed' // stays so unless the turn completed: no second turn on a thread that may still run, no new thread after a failed try
      const { threadId } = await newThread(folder('X-1'), true, fxConfig())
      const turn = await runTurn(threadId, text(x1Prompt))
      if (done(turn)) x1 = { threadId, turn }
      return x1 === 'failed' ? undefined : x1
    }

    // X-4's skill, shared by X-5 and X-6.
    let skill: { dir: string; path: string } | 'failed' | undefined
    const prepareSkill = async (): Promise<{ lines: string[]; ok: boolean; detail: string; skill: { dir: string; path: string } | undefined }> => {
      const dir = folder('X-4')
      mkdirSync(join(dir, 'skills', 'probe-skill'), { recursive: true })
      writeFileSync(join(dir, 'skills', 'probe-skill', 'SKILL.md'), probeSkillFile())
      await s.peer.request('skills/extraRoots/set', { extraRoots: [join(dir, 'skills')] }, { timeoutMs: REQUEST_MS })
      const listed = obj(await s.peer.request('skills/list', { cwds: [dir] }, { timeoutMs: REQUEST_MS }))
      const buckets = arr(listed['data']).map(obj)
      const entries = (buckets.length ? buckets.flatMap((b) => arr(b['skills'])) : arr(listed['skills'])).map(obj)
      const errors = (buckets.length ? buckets.flatMap((b) => arr(b['errors'])) : arr(listed['errors'])) as unknown[]
      const mine = entries.find((e) => str(e['name']) === 'probe-skill')
      const keySets = [...new Set(entries.map((e) => Object.keys(e).sort().join(', ')))]
      const path = str(mine?.['path'])
      return {
        ok: true,
        detail: `${entries.length} skills in all; probe-skill listed ${mine !== undefined}; errors ${errors.length}${errors.length ? ` ${json(errors, 300)}` : ''}`,
        lines: [`      response keys [${Object.keys(listed).sort().join(', ')}]; entry keys ${keySets.map((k) => `[${k}]`).join(' ') || 'none'}`, `      probe-skill entry ${mine ? json(mine, 300) : 'not listed'}`],
        skill: path ? { dir, path } : undefined
      }
    }
    const ensureSkill = async (): Promise<{ dir: string; path: string } | undefined> => {
      if (skill === 'failed') return undefined
      if (skill) return skill
      const prepared = await prepareSkill()
      skill = prepared.skill ?? 'failed'
      return prepared.skill
    }

    /** mcpServerStatus/list for a thread: every entry's keys, and the named server in detail. */
    const statusLines = async (threadId: string, name: string): Promise<{ detail: string; lines: string[] }> => {
      const result = obj(await s.peer.request('mcpServerStatus/list', { threadId }, { timeoutMs: REQUEST_MS }))
      const entries = arr(result['data']).map(obj)
      const mine = entries.find((e) => str(e['name']) === name)
      const tools = mine?.['tools']
      const toolNames = Array.isArray(tools) ? tools.map((t) => str(obj(t)['name']) || String(t)) : Object.keys(obj(tools))
      const scalars = Object.entries(mine ?? {})
        .filter(([k, v]) => k !== 'tools' && (v === null || ['string', 'number', 'boolean'].includes(typeof v)))
        .map(([k, v]) => `${k}=${String(v)}`)
      return {
        detail: `${entries.length} entries; ${name} listed ${mine !== undefined}; tools [${toolNames.join(', ')}]; authStatus ${json(mine?.['authStatus'], 100)}`,
        lines: [
          `      response keys [${Object.keys(result).sort().join(', ')}]; entry names [${entries.map((e) => str(e['name'])).join(', ')}]`,
          ...entries.map((e) => `      entry keys [${Object.keys(e).sort().join(', ')}]`),
          `      ${name} fields [${scalars.join(', ')}]`
        ]
      }
    }

    // ------------------------------------------------------------ the checks
    const checks: Record<SetupCheckId, { title: string; run: () => Promise<Outcome> }> = {
      'X-1': {
        title: 'MCP elicitation, accepted (fx_echo)',
        run: async () => {
          x1 = 'failed'
          const { threadId } = await newThread(folder('X-1'), true, fxConfig())
          const turn = await runTurn(threadId, text(x1Prompt))
          if (done(turn)) x1 = { threadId, turn }
          return { ok: done(turn), detail: mcpFacts(turn, 'hello'), lines: [...elicitationLines(turn), ...report(turn)] }
        }
      },
      'X-2': {
        title: 'a second call on the same thread',
        run: async () => {
          const first = await ensureX1()
          if (!first) return { ok: true, detail: 'skipped: X-1 did not run', lines: [] }
          const turn = await runTurn(first.threadId, text('Call the fx_echo tool again with the text again.'))
          return { ok: done(turn), detail: `${mcpFacts(turn, 'again')}${elicitations(turn).length === 0 ? ' (0 elicitations: an accept covers later calls)' : ''}`, lines: [...elicitationLines(turn), ...report(turn)] }
        }
      },
      'X-3': {
        title: 'granular approvals, mcp_elicitations false',
        run: async () => {
          const mark = s.notes.length
          let threadId: string
          try {
            threadId = (
              await newThread(folder('X-3'), true, {
                ...fxConfig(),
                approvalPolicy: { granular: { sandbox_approval: true, rules: true, skill_approval: true, request_permissions: true, mcp_elicitations: false } }
              })
            ).threadId
          } catch (e) {
            return { ok: true, detail: `thread/start error: ${errText(e)}`, lines: [] }
          }
          const turn = await runTurn(threadId, text(x1Prompt))
          return { ok: done(turn), detail: mcpFacts(turn, 'hello'), lines: [...elicitationLines(turn), ...report(turn), ...notesSince(mark, /warning/i)] }
        }
      },
      'X-4': {
        title: 'skills/extraRoots/set and skills/list',
        run: async () => {
          skill = 'failed'
          const prepared = await prepareSkill()
          if (prepared.skill) skill = prepared.skill
          return { ok: prepared.ok, detail: prepared.detail, lines: prepared.lines }
        }
      },
      'X-5': {
        title: 'invoke the skill as a skill input item',
        run: async () => {
          const found = await ensureSkill()
          if (!found) return { ok: true, detail: 'skipped: X-4 did not run', lines: [] }
          let turn: Turn
          try {
            const { threadId } = await newThread(found.dir, true)
            turn = await runTurn(threadId, [{ type: 'text', text: 'Use the skill.' }, { type: 'skill', name: 'probe-skill', path: found.path }])
          } catch (e) {
            return { ok: true, detail: `error: ${errText(e)}`, lines: [] }
          }
          return { ok: done(turn), detail: `agent text holds SKILLWORD-71 ${agentText(turn).includes('SKILLWORD-71')}`, lines: report(turn) }
        }
      },
      'X-6': {
        title: 'invoke the skill as $probe-skill',
        run: async () => {
          const found = await ensureSkill()
          if (!found) return { ok: true, detail: 'skipped: X-4 did not run', lines: [] }
          const { threadId } = await newThread(found.dir, true)
          const turn = await runTurn(threadId, text('$probe-skill'))
          return { ok: done(turn), detail: `agent text holds SKILLWORD-71 ${agentText(turn).includes('SKILLWORD-71')}`, lines: report(turn) }
        }
      },
      'X-7': {
        title: 'developerInstructions and CLAUDE.md as a project doc',
        run: async () => {
          const dir = folder('X-7')
          writeFileSync(join(dir, 'CLAUDE.md'), 'The project code word is PROJECTWORD-71.\n')
          const { threadId, result } = await newThread(dir, false, { developerInstructions: 'The shared code word is SHAREDWORD-71.', config: { project_doc_fallback_filenames: ['CLAUDE.md'] } })
          const sources = result['instructionSources'] ?? obj(result['thread'])['instructionSources']
          const turn = await runTurn(threadId, text('What are the project code word and the shared code word? Reply with the two words only.'))
          const answer = agentText(turn)
          return {
            ok: done(turn),
            detail: `instructionSources ${json(sources, 300)}; agent text holds PROJECTWORD-71 ${answer.includes('PROJECTWORD-71')}; SHAREDWORD-71 ${answer.includes('SHAREDWORD-71')}`,
            lines: report(turn)
          }
        }
      },
      'X-8': {
        title: 'developerInstructions of 40 KiB',
        run: async () => {
          const mark = s.notes.length
          let threadId: string
          try {
            threadId = (await newThread(folder('X-8'), false, { developerInstructions: longInstructions() })).threadId
          } catch (e) {
            return { ok: true, detail: `thread/start refused: ${errText(e)}`, lines: [] }
          }
          const turn = await runTurn(threadId, text('What is the long code word? Reply with the word only.'))
          const warnings = notesSince(mark, /warning/i)
          return { ok: done(turn), detail: `thread/start accepted; agent text holds LONGWORD-71 ${agentText(turn).includes('LONGWORD-71')}; warnings ${warnings.length}`, lines: [...report(turn), ...warnings] }
        }
      },
      'X-9': {
        title: 'mcpServerStatus/list for the thread',
        run: async () => {
          const first = await ensureX1()
          if (!first) return { ok: true, detail: 'skipped: X-1 did not run', lines: [] }
          const status = await statusLines(first.threadId, 'fx')
          return { ok: true, detail: status.detail, lines: status.lines }
        }
      },
      'X-10': {
        title: 'HTTP MCP server with a header (fxh)',
        run: async () => {
          const dir = join(ctx.fx, 'fxh')
          rmSync(dir, { recursive: true, force: true })
          mkdirSync(dir, { recursive: true })
          const key = randomBytes(16).toString('hex')
          secrets.push({ value: key, label: '<key>' })
          httpFixture = spawn(process.execPath, [join(dirname(ctx.fixture), 'probe-codex-mcp-http-fixture.mjs'), dir], { env: { FXH_KEY: key, PATH: process.env['PATH'] ?? '' }, stdio: ['pipe', 'ignore', 'ignore'] })
          const end = Date.now() + 10_000
          while (!existsSync(join(dir, 'fxh-port.json')) && Date.now() < end) await new Promise((r) => setTimeout(r, 50))
          if (!existsSync(join(dir, 'fxh-port.json'))) return { ok: false, detail: 'the HTTP fixture did not start', lines: [] }
          const port = Number((JSON.parse(readFileSync(join(dir, 'fxh-port.json'), 'utf8')) as { port?: number }).port)
          const { threadId } = await newThread(folder('X-10'), true, { config: { mcp_servers: { fxh: { url: `http://127.0.0.1:${port}/mcp`, http_headers: { 'X-Probe-Key': key } } } } })
          const turn = await runTurn(threadId, text('Call the fx_http_echo tool with the text hi and tell me what it returned.'))
          const calls = existsSync(join(dir, 'fxh-calls.json'))
            ? readFileSync(join(dir, 'fxh-calls.json'), 'utf8')
                .split('\n')
                .filter(Boolean)
                .map((l) => obj(JSON.parse(l)))
            : []
          const withKey = calls.filter((c) => c['keyOk'] === true)
          let status: { detail: string; lines: string[] }
          try {
            status = await statusLines(threadId, 'fxh')
          } catch (e) {
            status = { detail: `mcpServerStatus/list failed: ${errText(e)}`, lines: [] }
          }
          return {
            ok: done(turn),
            detail: `${mcpFacts(turn, 'hi')}; fixture saw ${calls.length} requests, ${withKey.length} with the right header (methods [${withKey.map((c) => str(c['method'])).join(', ')}]); ${status.detail}`,
            lines: [...elicitationLines(turn), ...report(turn), ...status.lines]
          }
        }
      }
    }

    for (const id of SETUP_CHECK_IDS) {
      if (!selected(id)) continue
      const entry = checks[id]
      const label = `${id.padEnd(4)} ${entry.title}`
      try {
        const outcome = await entry.run()
        check(label, outcome.ok, out(outcome.detail), false)
        printLines(outcome.lines)
      } catch (e) {
        check(label, false, out(errText(e)), false)
      } finally {
        if (id === 'X-10') stopFixture()
      }
    }
  } finally {
    stopFixture()
    await signOut.signOutOnce('the finally block')
    await s.server.stop().catch(() => undefined)
    console.log('Paste the lines above into the Claunes session, or send the file.')
  }
}

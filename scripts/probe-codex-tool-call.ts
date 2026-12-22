/**
 * Slices 213a and 214a: the checks of `scripts/probe-codex.ts --live-tools` (does a dynamic tool call come back from Codex, and does Codex
 * take the load of an operator: 30 tools and 60,000 characters of developer instructions).
 * Not a probe itself: it is bundled into `probe-codex.ts`, which owns the scratch tree, the login and the sign-out, and hands them over as a
 * `SessionContext`. Importing this file does nothing.
 *
 *   T1  (213, B1) A thread started with the dynamic tool `fx_report` and the prompt `Call the tool fx_report with news false, then say done.`:
 *       an `item/tool/call` for `fx_report` arrives within 120 s, Dozer's answer is taken and the turn completes.
 *   O1  (214, B3) `thread/start` with 30 dynamic tools `fx_tool_01` to `fx_tool_30` and developer instructions of 60,000 characters is accepted.
 *   O2  (214, B3) On that thread the prompt `What is the word?` brings a call of `fx_tool_30` with `PINEAPPLE` within 120 s (the instruction
 *       at the very end of the 60,000 characters was read).
 *   T2  (informational, 214 B4.4) After `thread/resume` of the T1 thread on a fresh server, without `dynamicTools`: does a call of
 *       `fx_report` still arrive? Printed as `T2 CALLED` or `T2 NOT CALLED`; it never fails the probe.
 *
 * waldo runs it once, from a normal Terminal. Every thread runs in a read-only sandbox; every approval request is declined. Nothing here
 * prints a token, `auth.json` content, an e-mail address or a reply: only method names, parameter key names, the tool name and whether the
 * expected word was in the arguments.
 */
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { RpcError } from '../src/main/codex/rpc'
import { check, isObject } from './probe-panel-common'
import type { SessionContext, SessionServer } from './probe-codex-sessions'

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (isObject(v) ? v : {})
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const short = (text: string, max = 120): string => (text.length > max ? text.slice(0, max) + '...' : text)
const errText = (e: unknown): string => (e instanceof RpcError ? `code ${e.code}: ${short(e.message)}` : e instanceof Error ? short(e.message) : String(e))

const TURN_MS = 120_000
const REQUEST_MS = 30_000
export const TOOL_COUNT = 30
export const INSTRUCTIONS_CHARS = 60_000
const WORD = 'PINEAPPLE'
const LAST_LINE = `When asked for the word, call fx_tool_30 with text ${WORD}.`

export interface ToolSpec {
  type: 'function'
  name: string
  description: string
  inputSchema: unknown
}

export const reportTool = (): ToolSpec => ({
  type: 'function',
  name: 'fx_report',
  description: 'Report a result.',
  inputSchema: { type: 'object', properties: { news: { type: 'boolean' } }, required: ['news'], additionalProperties: false }
})

/** `fx_tool_01` to `fx_tool_30`, each with one string property `text`. */
export function manyTools(count = TOOL_COUNT): ToolSpec[] {
  return Array.from({ length: count }, (_, i) => ({
    type: 'function' as const,
    name: `fx_tool_${String(i + 1).padStart(2, '0')}`,
    description: `Test tool number ${i + 1}. Takes a text.`,
    inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false }
  }))
}

/** Exactly `chars` characters: filler lines, then the one instruction that matters as the last line. */
export function longInstructions(chars = INSTRUCTIONS_CHARS): string {
  const filler = 'This line is filler for a size test and carries no instruction.\n'
  const room = chars - LAST_LINE.length
  return filler.repeat(Math.ceil(room / filler.length)).slice(0, room - 1) + '\n' + LAST_LINE
}

interface Call {
  threadId: string
  tool: string
  keys: string
  args: Obj
}

export async function runToolChecks(ctx: SessionContext): Promise<void> {
  console.log('This signs a scratch Codex home in to your ChatGPT account, runs three short turns in a read-only sandbox (T1, O1 with O2, T2) and signs out again.')
  console.log('Close any sign-in window of the ChatGPT app first: Codex logins share port 1455 and cancel each other.')
  console.log('Press Enter to continue, Ctrl+C to stop.')
  await new Promise<void>((resolve) => {
    const rl = createInterface({ input: process.stdin })
    rl.once('line', () => {
      rl.close()
      resolve()
    })
  })

  const calls: Call[] = []
  const onRequest = async (method: string, params: Obj): Promise<unknown> => {
    if (method === 'item/tool/call') {
      calls.push({ threadId: str(params['threadId']), tool: str(params['tool']), keys: Object.keys(params).sort().join(', '), args: obj(params['arguments']) })
      return { contentItems: [{ type: 'inputText', text: 'ok' }], success: true }
    }
    if (method === 'item/commandExecution/requestApproval' || method === 'item/fileChange/requestApproval') return { decision: 'decline' }
    throw new Error(`the probe declines ${method}`)
  }

  const folder = (id: string): string => {
    const dir = join(ctx.work, id)
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(dir, { recursive: true })
    return dir
  }
  const text = (t: string): Obj[] => [{ type: 'text', text: t }]
  /** One turn on `server`; the status of its `turn/completed`, or why there is none. */
  const turn = async (server: SessionServer, threadId: string, prompt: string): Promise<string> => {
    const mark = server.notes.length
    await server.peer.request('turn/start', { threadId, input: text(prompt) }, { timeoutMs: REQUEST_MS })
    const finished = await server.waitFor('turn/completed', (p) => str(p['threadId']) === '' || str(p['threadId']) === threadId, TURN_MS, mark)
    return finished ? str(obj(finished['turn'])['status']) : 'no turn/completed in time'
  }
  const callsOf = (threadId: string, tool: string, from: number): Call[] => calls.slice(from).filter((c) => c.tool === tool && (c.threadId === '' || c.threadId === threadId))

  let s = ctx.start(onRequest, true)
  const signOut = ctx.signOutFor(() => s)
  try {
    await s.handshake()
    signOut.arm()
    if (!(await ctx.login(s))) return

    // ------------------------------------------------------------ T1
    let t1Thread = ''
    try {
      const started = obj(await s.peer.request('thread/start', { cwd: folder('T1'), sandbox: 'read-only', approvalPolicy: 'on-request', dynamicTools: [reportTool()] }, { timeoutMs: REQUEST_MS }))
      t1Thread = str(obj(started['thread'])['id'])
      const from = calls.length
      const status = await turn(s, t1Thread, 'Call the tool fx_report with news false, then say done.')
      const hit = callsOf(t1Thread, 'fx_report', from)[0]
      check('T1   a dynamic tool call comes back and its answer is taken', hit !== undefined && status === 'completed', ctx.scrub(`calls of fx_report ${callsOf(t1Thread, 'fx_report', from).length}; turn status ${status}; call params [${hit?.keys ?? 'none'}]; argument news ${hit ? JSON.stringify(hit.args['news']) : 'none'}`), false)
    } catch (e) {
      check('T1   a dynamic tool call comes back and its answer is taken', false, ctx.scrub(errText(e)), false)
    }

    // ------------------------------------------------------------ O1, O2
    let manyThread = ''
    try {
      const instructions = longInstructions()
      const started = obj(
        await s.peer.request('thread/start', { cwd: folder('O1'), sandbox: 'read-only', approvalPolicy: 'on-request', developerInstructions: instructions, dynamicTools: manyTools() }, { timeoutMs: REQUEST_MS })
      )
      manyThread = str(obj(started['thread'])['id'])
      check('O1   thread/start takes 30 dynamic tools and 60,000 characters of developer instructions', manyThread !== '', `tools ${TOOL_COUNT}; instructions ${instructions.length} characters`, false)
    } catch (e) {
      check('O1   thread/start takes 30 dynamic tools and 60,000 characters of developer instructions', false, ctx.scrub(errText(e)), false)
    }
    if (manyThread !== '') {
      try {
        const from = calls.length
        const status = await turn(s, manyThread, 'What is the word?')
        const hits = callsOf(manyThread, 'fx_tool_30', from)
        const word = hits.some((c) => str(c.args['text']).toUpperCase().includes(WORD))
        const others = [...new Set(calls.slice(from).map((c) => c.tool))].filter((t) => t !== 'fx_tool_30')
        check('O2   the last of 30 tools is called with the word from the end of the instructions', word, ctx.scrub(`calls of fx_tool_30 ${hits.length}; ${WORD} in its text ${String(word)}; other tools called [${others.join(', ')}]; turn status ${status}`), false)
      } catch (e) {
        check('O2   the last of 30 tools is called with the word from the end of the instructions', false, ctx.scrub(errText(e)), false)
      }
    } else {
      check('O2   the last of 30 tools is called with the word from the end of the instructions', false, 'not run: O1 failed', false)
    }

    // ------------------------------------------------------------ T2 (informational): the tools after a resume on a fresh server
    if (t1Thread !== '') {
      try {
        await s.server.stop().catch(() => undefined)
        s = ctx.start(onRequest, true)
        await s.handshake()
        await s.peer.request('thread/resume', { threadId: t1Thread, cwd: join(ctx.work, 'T1'), sandbox: 'read-only', approvalPolicy: 'on-request' }, { timeoutMs: REQUEST_MS })
        const from = calls.length
        const status = await turn(s, t1Thread, 'Call the tool fx_report with news true, then say done. If you have no such tool, say NO TOOL.')
        const again = callsOf(t1Thread, 'fx_report', from).length
        console.log(`T2 ${again > 0 ? 'CALLED' : 'NOT CALLED'}  fx_report after thread/resume without dynamicTools (calls ${again}; turn status ${status})`)
      } catch (e) {
        console.log(ctx.scrub(`T2 ERROR  ${errText(e)}`))
      }
    } else {
      console.log('T2 NOT RUN  T1 made no thread')
    }

    await signOut.signOutOnce('after the checks')
  } finally {
    await signOut.signOutOnce('the finally block')
    await s.server.stop().catch(() => undefined)
    console.log('Paste the lines above into the Dozer session, or send the file.')
  }
}

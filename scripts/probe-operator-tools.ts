/**
 * Slice 214a (B3): the checks of `scripts/probe-copilot.ts --live-tools`: does Copilot take the load of an operator, 30 custom tools and a
 * system message of 60,000 characters, and does a custom tool call come back?
 * The Codex half of the same question is `scripts/probe-codex.ts --live-tools` (`scripts/probe-codex-tool-call.ts`).
 *
 * Not a probe itself: bundled into `probe-copilot.ts`, which owns the scratch tree, the login and the sign-out. Nothing here prints a token,
 * a login or a reply: only tool names, permission kinds, counts and whether the expected word was in the arguments. About 1-2 premium requests.
 *
 *   O1  `createSession` with 30 tools `fx_tool_01` to `fx_tool_30` (`skipPermission: true`) and `systemMessage: { mode: 'append', content }`
 *       of 60,000 characters is accepted.
 *   O2  The prompt `What is the word?` brings a call of `fx_tool_30` with `PINEAPPLE` within 120 s (the instruction at the very end of the
 *       60,000 characters was read, and a custom tool's handler runs).
 *   O3  (informational) Whether a `custom-tool` permission request arrived although the tool has `skipPermission: true`.
 */
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { isObject } from './probe-panel-common'
import { errText, runTurn, type SessionCheckContext } from './probe-copilot-sessions'

type Obj = Record<string, any>
const obj = (v: unknown): Obj => (isObject(v) ? (v as Obj) : {})
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

export const TOOL_COUNT = 30
export const INSTRUCTIONS_CHARS = 60_000
const WORD = 'PINEAPPLE'
const LAST_LINE = `When asked for the word, call fx_tool_30 with text ${WORD}.`
const TURN_MS = 120_000

/** Exactly `chars` characters: filler lines, then the one instruction that matters as the last line (pure). */
export function longInstructions(chars = INSTRUCTIONS_CHARS): string {
  const filler = 'This line is filler for a size test and carries no instruction.\n'
  const room = chars - LAST_LINE.length
  return filler.repeat(Math.ceil(room / filler.length)).slice(0, room - 1) + '\n' + LAST_LINE
}

/** The names `fx_tool_01` to `fx_tool_30` (pure). */
export function toolNames(count = TOOL_COUNT): string[] {
  return Array.from({ length: count }, (_, i) => `fx_tool_${String(i + 1).padStart(2, '0')}`)
}

/** What the probe approves: its own custom tools, a read and a memory request. Everything else is rejected (pure). */
export function mayApprove(request: { kind: string; toolName?: string }): boolean {
  if (request.kind === 'custom-tool') return (request.toolName ?? '').startsWith('fx_tool_')
  return request.kind === 'read' || request.kind === 'memory'
}

/** Returns false when O1 or O2 failed. */
export async function runOperatorToolChecks(ctx: SessionCheckContext): Promise<boolean> {
  const calls: { tool: string; text: string }[] = []
  const kinds: string[] = []
  const tools = toolNames().map((name, i) => ({
    name,
    description: `Test tool number ${i + 1}. Takes a text.`,
    parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
    skipPermission: true,
    handler: async (args: unknown) => {
      calls.push({ tool: name, text: str(obj(args)['text']) })
      return { textResultForLlm: 'ok', resultType: 'success' as const }
    }
  }))
  const content = longInstructions()

  const work = join(dirname(ctx.copilotHome), 'work', 'O-1')
  mkdirSync(work, { recursive: true })
  let session: any
  try {
    session = await (ctx.client as any).createSession({
      workingDirectory: work,
      streaming: true,
      enableConfigDiscovery: false,
      tools,
      systemMessage: { mode: 'append', content },
      onPermissionRequest: (request: Obj) => {
        const kind = str(obj(request)['kind'])
        const toolName = str(obj(request)['toolName'])
        kinds.push(kind === 'custom-tool' ? `custom-tool:${toolName}` : kind)
        return { kind: mayApprove({ kind, toolName }) ? 'approve-once' : 'reject' }
      },
      onUserInputRequest: () => ({ answer: 'no preference', wasFreeform: true })
    })
    ctx.say(`PASS O1 createSession took ${tools.length} tools and a system message of ${content.length} characters`)
  } catch (e) {
    ctx.say(`FAIL O1 ${errText(e)}`)
    ctx.say('FAIL O2 not run: O1 failed')
    return false
  }

  let ok = false
  try {
    const started: string[] = []
    const t = await runTurn(session, { prompt: 'What is the word?' }, TURN_MS, {
      catchSend: true,
      onEvent: (event) => {
        if (str(event['type']) === 'tool.execution_start') started.push(str(obj(event['data'])['toolName']))
      }
    })
    const hits = calls.filter((c) => c.tool === 'fx_tool_30')
    ok = hits.some((c) => c.text.toUpperCase().includes(WORD))
    const others = [...new Set(calls.map((c) => c.tool))].filter((n) => n !== 'fx_tool_30')
    ctx.say(`${ok ? 'PASS' : 'FAIL'} O2 handler calls of fx_tool_30 ${hits.length}; ${WORD} in its text ${String(ok)}; other handlers called [${others.join(', ')}]; tool names in events [${[...new Set(started)].join(', ')}]; idle ${String(t.idle)}; send error ${t.sendError === null ? 'none' : 'yes'}; session errors ${t.errors.map((e) => `${e.errorType} ${e.statusCode}`).join(' | ') || 'none'}`)
    const custom = kinds.filter((k) => k.startsWith('custom-tool:'))
    ctx.say(`INFO O3 custom-tool permission requests with skipPermission true: ${custom.length}${custom.length ? ` (${[...new Set(custom)].join(', ')})` : ''}; other permission kinds [${[...new Set(kinds.filter((k) => !k.startsWith('custom-tool:')))].join(', ')}]`)
  } catch (e) {
    ctx.say(`FAIL O2 ${errText(e)}`)
  }
  await session.disconnect?.().catch(() => {})
  return ok
}

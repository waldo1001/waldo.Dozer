/**
 * Slice 210a probe (docs/slices/210-operators-core.md, B3.1): can an operator's instructions be appended to Claude Code's own system prompt?
 *
 *   R1  A session with `systemPrompt: { type: 'preset', preset: 'claude_code', append: 'End every reply with the single word PINEAPPLE.' }`
 *       and the prompt `Say hello.`: the reply ends with PINEAPPLE.
 *   R2  The `tools` of that session's init message contain `Bash` (the preset keeps Claude Code's own prompt and tools).
 *   R3  The same session resumed with the append `End every reply with the single word MANGO.` and the prompt `Say hello again.`:
 *       which word the reply ends with (informational; the SDK's comment predicts PINEAPPLE until the next compaction).
 *
 * Build first (from the repo root; the bundle goes to `out/`, which is gitignored, so the external SDK import resolves):
 *
 *   node_modules/.bin/rolldown scripts/probe-operator-prompt.ts --platform node --format esm \
 *     --external @anthropic-ai/claude-agent-sdk --file out/probe/operator-prompt.mjs
 *
 * Run (MANUAL, WALDO ONLY, from a normal Terminal window; one logged-in `Test-*` account in a SCRATCH `DOZER_HOME`):
 *
 *   node out/probe/operator-prompt.mjs --live <scratch>/accounts/<id>/claude <scratch-work> [model]
 *
 * Model `haiku` by default; it costs two tiny turns. Every tool is denied. It prints `R1 PASS|FAIL`, `R2 PASS|FAIL`, `R3 <word>` and exits 0
 * when R1 and R2 pass, else 1. Without `--live` it exits 2 with `needs --live on a logged-in Test-* account`.
 *
 * It REFUSES to start when `DOZER_SESSION=1` or `CLAUDECODE` is set, and both paths must be strictly inside the temp dir or `/tmp`, clear of
 * `~/.claude`, `~/.dozer`, `~/.clauth` and `~/.claude.json` (`refuseReal`). Prints structure only (message types, counts, the three result
 * lines): never a token, an email or the text of a reply; error text only on `is_error`, redacted and cut to 300 characters. No MCP config is
 * passed (decision 80).
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { query, type Options, type SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { buildSessionEnv } from '../src/main/profiles/env'
import { bin, refuseInSession, refuseReal } from './probe-panel-common'

const LIMIT_MS = 120_000
const FIRST_WORD = 'PINEAPPLE'
const SECOND_WORD = 'MANGO'
const appendOf = (word: string): string => `End every reply with the single word ${word}.`

/** Error text for the log: redacted (token-like strings), one line, cut to 300 characters. */
function safe(text: unknown): string {
  const raw = typeof text === 'string' ? text : (JSON.stringify(text) ?? '')
  const redacted = raw.replace(/sk-ant-[\w-]+/g, '<redacted>').replace(/[A-Za-z0-9+/_=-]{40,}/g, '<redacted>').replace(/\s+/g, ' ')
  return redacted.length > 300 ? `${redacted.slice(0, 300)}...` : redacted
}

/** Which of the two words a reply ends with, ignoring case, trailing punctuation, quotes and white space. */
export function endWordOf(reply: string): 'PINEAPPLE' | 'MANGO' | 'NEITHER' {
  const tail = reply.toUpperCase().replace(/[\s.!?"'`*_)\]]+$/g, '')
  if (tail.endsWith(FIRST_WORD)) return 'PINEAPPLE'
  if (tail.endsWith(SECOND_WORD)) return 'MANGO'
  return 'NEITHER'
}

interface Turn {
  sessionId: string | null
  tools: string[]
  reply: string
  errored: boolean
  types: string[]
}

async function turn(base: Options, prompt: string, append: string, resume: string | null, label: string): Promise<Turn> {
  const out: Turn = { sessionId: null, tools: [], reply: '', errored: false, types: [] }
  const options: Options = { ...base, systemPrompt: { type: 'preset', preset: 'claude_code', append }, ...(resume !== null ? { resume } : {}) }
  const q = query({ prompt, options })
  const timer = setTimeout(() => {
    console.log(`${label}  timeout after ${LIMIT_MS / 1000} s`)
    q.close()
  }, LIMIT_MS)
  try {
    for await (const m of q as AsyncIterable<SDKMessage>) {
      if (m.type === 'stream_event') continue
      out.types.push(m.type)
      if (m.type === 'system' && m.subtype === 'init') {
        out.sessionId = m.session_id
        out.tools = [...m.tools]
        console.log(`${label}  init: model=${safe(m.model)} claude_code_version=${safe(m.claude_code_version)} apiKeySource=${safe(m.apiKeySource)} tools=${m.tools.length}`)
      }
      if (m.type === 'assistant' && Array.isArray(m.message.content)) {
        const text = m.message.content.map((b) => (b.type === 'text' ? b.text : '')).join('')
        if (text.trim() !== '') out.reply = text
      }
      if (m.type === 'result') {
        if (m.is_error) {
          out.errored = true
          const r = m as unknown as Record<string, unknown>
          console.log(`${label}  cli error: result=${safe(r['result'] ?? '')} errors=${safe(r['errors'] ?? '')}`)
        }
        console.log(`${label}  result subtype=${m.subtype} is_error=${String(m.is_error)}`)
        break
      }
    }
  } finally {
    clearTimeout(timer)
    q.close()
  }
  console.log(`${label}  message types: ${out.types.join(', ')}`)
  return out
}

const args = process.argv.slice(2)
if (args[0] !== '--live') {
  console.error('needs --live on a logged-in Test-* account')
  process.exit(2)
}
const [argDir, argWork, model = 'haiku'] = args.slice(1)

async function main(): Promise<number> {
  if (!argDir || !argWork) throw new Error('usage: probe-operator-prompt --live <configDir> <work> [model]')
  refuseInSession()
  const configDir = refuseReal(argDir)
  const work = refuseReal(argWork)
  const cwd = join(work, 'cwd')
  mkdirSync(cwd, { recursive: true })

  const base: Options = {
    cwd,
    model,
    pathToClaudeCodeExecutable: bin,
    env: buildSessionEnv({ base: process.env, configDir }),
    settingSources: [],
    permissionMode: 'default',
    maxTurns: 2,
    canUseTool: async (name) => {
      console.log(`denied tool: ${name}`)
      return { behavior: 'deny', message: 'probe: no tool is expected' }
    }
  }

  const first = await turn(base, 'Say hello.', appendOf(FIRST_WORD), null, 'first ')
  const r1 = !first.errored && endWordOf(first.reply) === 'PINEAPPLE'
  const r2 = first.tools.includes('Bash')
  let r3 = 'NOT RUN (no session id from the first turn)'
  if (first.sessionId !== null && !first.errored) {
    const second = await turn(base, 'Say hello again.', appendOf(SECOND_WORD), first.sessionId, 'resume')
    r3 = second.errored ? 'ERROR' : endWordOf(second.reply)
  }
  console.log(`R1 ${r1 ? 'PASS' : 'FAIL'}  the reply ends with ${FIRST_WORD} (ended with: ${endWordOf(first.reply)})`)
  console.log(`R2 ${r2 ? 'PASS' : 'FAIL'}  the init tools contain Bash`)
  console.log(`R3 ${r3}  the word after a resume with another append (informational)`)
  return r1 && r2 ? 0 : 1
}

void main().then(
  (code) => process.exit(code),
  (e: unknown) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  }
)

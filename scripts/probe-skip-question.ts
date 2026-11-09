/**
 * Slice 59 probe P-A (docs/slices/59-skip-question-by-writing.md).
 *
 *   P-A  Does the CLI answer a user message that is pushed right after a `deny` (no `interrupt`) of an AskUserQuestion, while the
 *        turn is still running? That is the order of `SessionManager.send` when a question waits: broker answer, then `beginTurn`.
 *
 * Build first (from the repo root; the bundle goes to `out/`, which is gitignored, so the external SDK import resolves):
 *
 *   node_modules/.bin/rolldown scripts/probe-skip-question.ts --platform node --format esm \
 *     --external @anthropic-ai/claude-agent-sdk --file out/probe/skip-question.mjs
 *
 * Run (MANUAL, WALDO ONLY, from a normal Terminal window; one logged-in `Test-*` account in a SCRATCH `CLAUNES_HOME`):
 *
 *   node out/probe/skip-question.mjs --live <scratch>/accounts/<id>/claude <scratch-work> [model]
 *
 * Model `haiku` by default; it costs one or two tiny turns. Prompt: ask tea or coffee with the AskUserQuestion tool, then reply with one
 * word. When the question request arrives, `canUseTool` resolves `{ behavior: 'deny', message: SKIP_NOTE }` FIRST and only then pushes
 * the user message "Ignore that; reply with the single word PINEAPPLE." onto the prompt queue. Every other tool is denied.
 *
 * PASS (exit 0): no `result` with `is_error`, at least one `result` after the push, and an assistant text after the deny contains
 * PINEAPPLE. FAIL exits 1. Without `--live` it exits 2 with `needs --live on a logged-in Test-* account`.
 *
 * It REFUSES to start when `CLAUNES_AGENTS_SESSION=1` or `CLAUDECODE` is set, and both paths must be strictly inside the temp dir or
 * `/tmp`, clear of `~/.claude`, `~/.claunes`, `~/.clauth` and `~/.claude.json` (`refuseReal`). It runs with the real HOME, PATH and
 * `security` (the login may live in the keychain). Prints structure only (message types, counts, elapsed ms): never a token, an email,
 * a prompt or the text of a reply. No MCP config is passed (decision 80).
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { query, type Options, type SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { buildSessionEnv } from '../src/main/profiles/env'
import { bin, refuseInSession, refuseReal } from './probe-panel-common'

/** The same text as `SKIP_NOTE` in `src/main/sessions/manager.ts` (a copy: the manager's module graph is not bundled into a probe). */
const SKIP_NOTE = 'The user chose not to answer this question and sent a message instead; read it next.'
const FIRST = 'Use the AskUserQuestion tool to ask me whether I prefer tea or coffee, then reply with one word.'
const PUSHED = 'Ignore that; reply with the single word PINEAPPLE.'
const LIMIT_MS = 120_000

const args = process.argv.slice(2)
if (args[0] !== '--live') {
  console.error('needs --live on a logged-in Test-* account')
  process.exit(2)
}
const [argDir, argWork, model = 'haiku'] = args.slice(1)

async function main(): Promise<number> {
  if (!argDir || !argWork) throw new Error('usage: probe-skip-question --live <configDir> <work> [model]')
  refuseInSession()
  const configDir = refuseReal(argDir)
  const work = refuseReal(argWork)
  const cwd = join(work, 'cwd')
  mkdirSync(cwd, { recursive: true })

  const t0 = Date.now()
  const stamp = (): string => `${String(Date.now() - t0).padStart(6)} ms`
  const user = (text: string) => ({ type: 'user' as const, message: { role: 'user' as const, content: text }, parent_tool_use_id: null })

  // The prompt queue: the first message now, the pushed one when `canUseTool` has resolved its deny.
  const queue: ReturnType<typeof user>[] = [user(FIRST)]
  const waiters: (() => void)[] = []
  const push = (text: string): void => {
    queue.push(user(text))
    for (const w of waiters.splice(0)) w()
  }
  const prompt = (async function* () {
    for (;;) {
      const next = queue.shift()
      if (next) yield next
      else await new Promise<void>((r) => waiters.push(r))
    }
  })()

  let denied = false
  let pushed = false
  const options: Options = {
    cwd,
    model,
    pathToClaudeCodeExecutable: bin,
    env: buildSessionEnv({ base: process.env, configDir }),
    settingSources: [],
    permissionMode: 'default',
    maxTurns: 6,
    canUseTool: async (name) => {
      if (name !== 'AskUserQuestion' || denied) {
        console.log(`${stamp()}  denied tool: ${name}`)
        return { behavior: 'deny', message: 'probe: only the first AskUserQuestion is expected' }
      }
      denied = true
      console.log(`${stamp()}  AskUserQuestion: deny without interrupt, then push the message`)
      // The resolve of this promise comes first (a microtask); the push is a macrotask later: the manager's order (answer, then beginTurn).
      setTimeout(() => {
        pushed = true
        push(PUSHED)
        console.log(`${stamp()}  pushed the user message`)
      }, 0)
      return { behavior: 'deny', message: SKIP_NOTE }
    }
  }

  const q = query({ prompt, options })
  const types: string[] = []
  let results = 0
  let resultsAfterPush = 0
  let errored = false
  let pineapple = false
  const timer = setTimeout(() => {
    console.log(`${stamp()}  timeout after ${LIMIT_MS / 1000} s`)
    q.close()
  }, LIMIT_MS)

  try {
    for await (const m of q as AsyncIterable<SDKMessage>) {
      if (m.type === 'stream_event') continue
      types.push(denied ? m.type + (pushed ? '' : '*') : m.type)
      if (m.type === 'assistant' && denied && Array.isArray(m.message.content)) {
        for (const b of m.message.content) if (b.type === 'text' && b.text.toUpperCase().includes('PINEAPPLE')) pineapple = true
      }
      if (m.type === 'result') {
        results += 1
        if (pushed) resultsAfterPush += 1
        if (m.is_error) errored = true
        console.log(`${stamp()}  result #${results} subtype=${m.subtype} is_error=${String(m.is_error)} afterPush=${String(pushed)} pineappleSeen=${String(pineapple)}`)
        if (errored || pineapple || resultsAfterPush >= 2) break
      }
    }
  } finally {
    clearTimeout(timer)
    q.close()
  }

  console.log(`message types in order (* = before the push): ${types.join(', ')}`)
  console.log(`results: ${results}, after the push: ${resultsAfterPush}`)
  const checks: [string, boolean][] = [
    ['no result with is_error', !errored],
    ['a result arrived after the push', resultsAfterPush >= 1],
    ['an assistant text after the deny contains PINEAPPLE', pineapple]
  ]
  for (const [name, ok] of checks) console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`)
  return checks.every(([, ok]) => ok) ? 0 : 1
}

void main().then(
  (code) => process.exit(code),
  (e: unknown) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  }
)

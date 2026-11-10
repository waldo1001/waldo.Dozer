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
 * the user message "Ignore that; reply with the single word PINEAPPLE." onto the prompt queue in the same synchronous tick (the manager's
 * order). Every other tool is denied.
 *
 * PASS (exit 0), strict rule (waldo 2026-11-09, review of 59): no `result` with `is_error`, an assistant text containing PINEAPPLE
 * arrives BEFORE the first `result`, and the run has exactly ONE `result` (after the first it waits 20 s for a second). Two or more
 * results is a FAIL: fallback B9 applies. The result count is printed either way, for SDK-FACTS. FAIL exits 1.
 * Without `--live` it exits 2 with `needs --live on a logged-in Test-* account`.
 *
 * Setup note: `refuseReal` resolves paths, so `/tmp/...` becomes `/private/tmp/...` and the login of an account is stored per path: log the
 * `Test-*` account in with `CLAUDE_CONFIG_DIR=/private/tmp/...` (the "Not logged in" of the first live attempts).
 *
 * It REFUSES to start when `CLAUNES_AGENTS_SESSION=1` or `CLAUDECODE` is set, and both paths must be strictly inside the temp dir or
 * `/tmp`, clear of `~/.claude`, `~/.claunes`, `~/.clauth` and `~/.claude.json` (`refuseReal`). It runs with the real HOME, PATH and
 * `security` (the login may live in the keychain). Prints structure only (message types, counts, elapsed ms): never a token, an email,
 * a prompt or the text of a reply. One exception: error text printed on is_error, waldo 2026-11-09 (the `result` text and `errors` of the
 * result, the `error` and text of the assistant message just before it, cut to 300 characters, with `sk-ant-...` and long base64-like runs
 * redacted), plus the model, `claude_code_version` and `apiKeySource` of the system init message. No MCP config is passed (decision 80).
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { query, type Options, type PermissionResult, type SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { buildSessionEnv } from '../src/main/profiles/env'
import { bin, refuseInSession, refuseReal } from './probe-panel-common'

/** The same text as `SKIP_NOTE` in `src/main/sessions/manager.ts` (a copy: the manager's module graph is not bundled into a probe). */
const SKIP_NOTE = 'The user chose not to answer this question and sent a message instead; read it next.'
const FIRST = 'Use the AskUserQuestion tool to ask me whether I prefer tea or coffee, then reply with one word.'
const PUSHED = 'Ignore that; reply with the single word PINEAPPLE.'
const LIMIT_MS = 120_000
/** After the first `result`, how long the probe keeps reading to see whether a second `result` follows (the input stays open, so the CLI never ends by itself). */
const GRACE_MS = 20_000

/** Error text for the log: redacted (token-like strings), one line, cut to 300 characters. */
function safe(text: unknown): string {
  const raw = typeof text === 'string' ? text : JSON.stringify(text) ?? ''
  const redacted = raw.replace(/sk-ant-[\w-]+/g, '<redacted>').replace(/[A-Za-z0-9+/_=-]{40,}/g, '<redacted>').replace(/\s+/g, ' ')
  return redacted.length > 300 ? `${redacted.slice(0, 300)}...` : redacted
}

/** The text blocks of an assistant message, joined (only used for the one right before an `is_error` result). */
function assistantText(m: SDKMessage): string {
  if (m.type !== 'assistant' || !Array.isArray(m.message.content)) return ''
  return m.message.content.map((b) => (b.type === 'text' ? b.text : '')).join(' ')
}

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
      console.log(`${stamp()}  AskUserQuestion: deny without interrupt, then push the message (same tick)`)
      // The manager's order (B4): `broker.answer` resolves the SDK's promise through a deferred, and `beginTurn` pushes the message in the
      // same synchronous tick. No timer in between.
      let resolveDeny: (r: PermissionResult) => void = () => {}
      const decision = new Promise<PermissionResult>((r) => (resolveDeny = r))
      resolveDeny({ behavior: 'deny', message: SKIP_NOTE })
      pushed = true
      push(PUSHED)
      console.log(`${stamp()}  pushed the user message`)
      return decision
    }
  }

  const q = query({ prompt, options })
  const types: string[] = []
  let results = 0
  let errored = false
  let pineapple = false
  let pineappleInFirstResult = false
  let lastAssistant: SDKMessage | null = null
  let graceTimer: ReturnType<typeof setTimeout> | undefined
  const timer = setTimeout(() => {
    console.log(`${stamp()}  timeout after ${LIMIT_MS / 1000} s`)
    q.close()
  }, LIMIT_MS)

  try {
    for await (const m of q as AsyncIterable<SDKMessage>) {
      if (m.type === 'stream_event') continue
      if (m.type === 'system' && m.subtype === 'init') {
        console.log(`${stamp()}  init: model=${safe(m.model)} claude_code_version=${safe(m.claude_code_version)} apiKeySource=${safe(m.apiKeySource)}`)
      }
      if (m.type === 'assistant') lastAssistant = m
      types.push(denied ? m.type + (pushed ? '' : '*') : m.type)
      if (m.type === 'assistant' && denied && Array.isArray(m.message.content)) {
        for (const b of m.message.content) if (b.type === 'text' && b.text.toUpperCase().includes('PINEAPPLE')) pineapple = true
      }
      if (m.type === 'result') {
        results += 1
        if (results === 1) pineappleInFirstResult = pineapple
        if (m.is_error) {
          errored = true
          const r = m as unknown as Record<string, unknown>
          console.log(`${stamp()}  cli error: result=${safe(r['result'] ?? '')} errors=${safe(r['errors'] ?? '')}`)
          if (lastAssistant) {
            const a = lastAssistant as unknown as Record<string, unknown>
            console.log(`${stamp()}  cli error: assistant error=${safe(a['error'] ?? 'none')} text=${safe(assistantText(lastAssistant))}`)
          }
        }
        console.log(`${stamp()}  result #${results} subtype=${m.subtype} is_error=${String(m.is_error)} pineappleSeenSoFar=${String(pineapple)}`)
        if (errored || results >= 2) break
        // Strict rule (waldo 2026-11-09): exactly one result. Wait a grace period for a second one, then close.
        graceTimer = setTimeout(() => {
          console.log(`${stamp()}  no second result within ${GRACE_MS / 1000} s`)
          q.close()
        }, GRACE_MS)
      }
    }
  } finally {
    clearTimeout(timer)
    if (graceTimer) clearTimeout(graceTimer)
    q.close()
  }

  console.log(`message types in order (* = before the push): ${types.join(', ')}`)
  console.log(`results: ${results}`)
  const checks: [string, boolean][] = [
    ['no result with is_error', !errored],
    ['an assistant text before the first result contains PINEAPPLE', pineappleInFirstResult],
    ['exactly one result (two or more: the first one idles the session in Claunes, fallback B9 applies)', results === 1]
  ]
  for (const [name, ok] of checks) console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`)
  console.log(checks.every(([, ok]) => ok) ? 'P-A PASS: keep the turn (B4)' : `P-A FAIL: build fallback B9 (results: ${results})`)
  return checks.every(([, ok]) => ok) ? 0 : 1
}

void main().then(
  (code) => process.exit(code),
  (e: unknown) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  }
)

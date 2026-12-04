/**
 * Slice 150a probe (rule 12, decision 1664): does the SDK send a `prompt_suggestion` message with `promptSuggestions: true`, after which
 * turn, how long after the `result`, and in which session state? Settles the live half of docs/SDK-FACTS.md "Prompt suggestions".
 *
 * MANUAL, WALDO ONLY (M1): needs one logged-in TEST account in a SCRATCH Claunes home (never `~/.claude`, never the real `~/.claunes`):
 * pass its config dir (`<scratch>/accounts/<id>/claude`) and a scratch work dir. Costs two tiny turns on model `haiku` by default and up
 * to a 20 second wait. It runs with the REAL HOME, PATH and `security` (that account's login may live in the keychain), so it REFUSES
 * to start when `CLAUNES_AGENTS_SESSION=1` or `CLAUDECODE` is set (see `refuseInSession`): run it from a normal Terminal window, not
 * from a Claunes tab or a Claude Code session. Both paths are checked by `refuseReal` (clear of `~/.claude`, `~/.claunes`, `~/.clauth`).
 *
 *   node_modules/.bin/rolldown scripts/probe-prompt-suggestions.ts --platform node --format esm \
 *     --external @anthropic-ai/claude-agent-sdk --file out/probe/prompt-suggestions.mjs
 *   node out/probe/prompt-suggestions.mjs <configDir> <work> [model]      (run from the repo root; `out/` is gitignored; model default: haiku)
 *
 * One `query()` with `promptSuggestions: true` and `includePartialMessages: true`; the input stream stays open. It sends
 * `Reply with the single word: one`, waits for the first `result`, sends `Reply with the single word: two`, then reads until 20 s after
 * the second `result` or 120 s in total, then closes.
 *
 * Output (stdout only, never any text content): one line per frame `#<index> <type> <subtype>`; for `prompt_suggestion` also
 * `length=<n> lines=<n> uuid=<present|absent>`. It ends with three answers, one line each:
 *   (a) suggestion after turn 1: yes|no
 *   (b) suggestion after turn 2: yes|no, <ms> ms after result, frames between: <n>
 *   (c) status when it arrived: <last system/session_state_changed state seen, or none>
 * Paste the output into a session; it is recorded under "Prompt suggestions (slice 150)" in docs/SDK-FACTS.md. If (b) is `no`, the feature
 * shows nothing in the real app: report it, a follow-up slice decides.
 */
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { query, type Options, type SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { buildSessionEnv } from '../src/main/profiles/env'
import { bin, refuseInSession, refuseReal } from './probe-panel-common'

const [argDir, argWork, model = 'haiku'] = process.argv.slice(2)
if (!argDir || !argWork) throw new Error('usage: probe-prompt-suggestions <configDir> <work> [model]')
refuseInSession() // before any path work and before any SDK call: the real HOME and the real keychain are in play
const configDir = refuseReal(argDir)
const work = refuseReal(argWork)
if (!existsSync(configDir)) throw new Error(`config dir not found: ${configDir}`)
const cwd = join(work, 'cwd')
mkdirSync(cwd, { recursive: true })

const FIRST = 'Reply with the single word: one'
const SECOND = 'Reply with the single word: two'
const LIMIT_MS = 120_000
const AFTER_SECOND_MS = 20_000

const user = (text: string) => ({ type: 'user' as const, message: { role: 'user' as const, content: text }, parent_tool_use_id: null })

// The first message goes at once, the second when the first `result` has been read; the stream then stays open.
let releaseSecond: () => void = () => {}
const secondReady = new Promise<void>((resolve) => {
  releaseSecond = resolve
})
const prompt = (async function* () {
  yield user(FIRST)
  await secondReady
  yield user(SECOND)
  await new Promise(() => {})
})()

const options: Options = {
  cwd,
  model,
  pathToClaudeCodeExecutable: bin,
  env: buildSessionEnv({ base: process.env, configDir }),
  settingSources: [],
  permissionMode: 'default',
  includePartialMessages: true,
  promptSuggestions: true,
  canUseTool: async (name) => {
    console.log(`denied tool: ${name}`)
    return { behavior: 'deny', message: 'probe: no tools' }
  }
}

function detail(m: SDKMessage): string {
  if (m.type === 'prompt_suggestion') {
    const text = typeof m.suggestion === 'string' ? m.suggestion : ''
    return ` length=${text.length} lines=${text === '' ? 0 : text.split('\n').length} uuid=${typeof m.uuid === 'string' && m.uuid !== '' ? 'present' : 'absent'}`
  }
  if (m.type === 'result') return ` is_error=${String(m.is_error)}`
  if (m.type === 'system' && m.subtype === 'session_state_changed') return ` state=${m.state}`
  return ''
}

async function main(): Promise<void> {
  const q = query({ prompt, options })
  const total = setTimeout(() => {
    console.log(`--- ${LIMIT_MS / 1000} s reached: closing`)
    q.close()
  }, LIMIT_MS)
  let after: ReturnType<typeof setTimeout> | undefined
  let index = 0
  let results = 0
  let resultAt = 0
  let resultIndex = 0
  let state = 'none'
  const suggestions: { turn: number; ms: number; between: number; state: string }[] = []
  for await (const m of q as AsyncIterable<SDKMessage>) {
    index += 1
    const subtype = 'subtype' in m && typeof m.subtype === 'string' ? m.subtype : '-'
    console.log(`#${String(index).padStart(3, '0')} ${m.type} ${subtype}${detail(m)}`)
    if (m.type === 'system' && m.subtype === 'session_state_changed') state = m.state
    if (m.type === 'prompt_suggestion') suggestions.push({ turn: results, ms: Date.now() - resultAt, between: index - resultIndex - 1, state })
    if (m.type === 'result') {
      if (m.is_error) {
        console.log('--- a turn failed (not logged in?): stopping, nothing to record')
        break
      }
      results += 1
      resultAt = Date.now()
      resultIndex = index
      if (results === 1) releaseSecond()
      else after = setTimeout(() => q.close(), AFTER_SECOND_MS)
    }
  }
  clearTimeout(total)
  if (after) clearTimeout(after)
  q.close()
  const one = suggestions.find((s) => s.turn === 1)
  const two = suggestions.find((s) => s.turn === 2)
  console.log('--- answers (paste this output into the report; waldo records it under "Prompt suggestions (slice 150)" in docs/SDK-FACTS.md)')
  console.log(`(a) suggestion after turn 1: ${one ? 'yes' : 'no'}`)
  console.log(`(b) suggestion after turn 2: ${two ? `yes, ${two.ms} ms after result, frames between: ${two.between}` : 'no'}`)
  console.log(`(c) status when it arrived: ${two?.state ?? one?.state ?? 'none'}`)
}

void main().then(
  () => process.exit(0),
  (e: unknown) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  }
)

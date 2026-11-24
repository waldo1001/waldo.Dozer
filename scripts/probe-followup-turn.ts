/**
 * Slice 98a probe P-A (docs/slices/98-running-tasks-keep-session-green.md, B5): does the SDK run a turn of its own when a background
 * subagent ends, and what is the first top-level frame of that turn? Decides the rule `isFollowUpFrame` in `SessionManager`.
 *
 * MANUAL, WALDO ONLY (M1): needs one logged-in TEST account in a SCRATCH Claunes home (never `~/.claude`, never the real `~/.claunes`):
 * pass its config dir (`<scratch>/accounts/<id>/claude`) and a scratch work dir. Costs about two small turns on model `haiku` by default
 * and a 20 second wait. It runs with the REAL HOME, PATH and `security` (that account's login may live in the keychain), so it REFUSES
 * to start when `CLAUNES_AGENTS_SESSION=1` or `CLAUDECODE` is set (see `refuseInSession`): run it from a normal Terminal window, not
 * from a Claunes tab or a Claude Code session. Both paths are checked by `refuseReal` (clear of `~/.claude`, `~/.claunes`, `~/.clauth`).
 *
 *   node_modules/.bin/rolldown scripts/probe-followup-turn.ts --platform node --format esm \
 *     --external @anthropic-ai/claude-agent-sdk --file out/probe/followup-turn.mjs
 *   node out/probe/followup-turn.mjs <configDir> <work> [model]      (run from the repo root; `out/` is gitignored; model default: haiku)
 *
 * One `query()` with `includePartialMessages: true`; the input stream stays open after the first message so a follow-up turn can run.
 * It reads frames until the second top-level `result` or 120 s, then closes. `canUseTool` allows only `Agent` and a Bash command that
 * starts with `sleep `, and denies everything else (the denied tool names are printed).
 *
 * Output (stdout only): one line per frame, `#<index> <type> <subtype> parent=<null|set|absent>` plus, for `assistant`, the content
 * block types, for `stream_event` the `event.type`, for `result` `is_error`. Never `prompt`, never text content. It ends with the answer
 * to three questions, one line each:
 *   (a) after the first `result`, the first frame with parent_tool_use_id null (or absent) that is `assistant` or `stream_event`, by index;
 *   (b) whether any such frame arrives between the first `result` and the `task_notification` of the subagent;
 *   (c) whether a second `result` follows.
 * Stop condition (spec B5.5): (a) missing, (b) yes, or (c) no means the follow-up rule is wrong; report the output, do not land.
 */
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { query, type Options, type SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { buildSessionEnv } from '../src/main/profiles/env'
import { bin, refuseInSession, refuseReal } from './probe-panel-common'

const [argDir, argWork, model = 'haiku'] = process.argv.slice(2)
if (!argDir || !argWork) throw new Error('usage: probe-followup-turn <configDir> <work> [model]')
refuseInSession() // before any path work and before any SDK call: the real HOME and the real keychain are in play
const configDir = refuseReal(argDir)
const work = refuseReal(argWork)
if (!existsSync(configDir)) throw new Error(`config dir not found: ${configDir}`)
const cwd = join(work, 'cwd')
mkdirSync(cwd, { recursive: true })

const PROMPT =
  'Start one background subagent (Agent tool, run_in_background) that runs the Bash command "sleep 20" and then replies "done". Do not wait for it. Reply "started" and end your turn.'
const LIMIT_MS = 120_000

// One user message, then the stream stays open: the follow-up turn needs the process alive.
const prompt = (async function* () {
  yield { type: 'user' as const, message: { role: 'user' as const, content: PROMPT }, parent_tool_use_id: null }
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
  canUseTool: async (name, input) => {
    const cmd = typeof input['command'] === 'string' ? input['command'] : ''
    if (name === 'Agent' || (name === 'Bash' && cmd.startsWith('sleep '))) return { behavior: 'allow', updatedInput: input }
    console.log(`denied tool: ${name}`)
    return { behavior: 'deny', message: 'probe: only Agent and `sleep` are allowed' }
  }
}

const parentOf = (m: SDKMessage): 'null' | 'set' | 'absent' => {
  const p = (m as unknown as { parent_tool_use_id?: unknown }).parent_tool_use_id
  return p === undefined ? 'absent' : p === null ? 'null' : 'set'
}
const isTopLevelOutput = (m: SDKMessage): boolean => (m.type === 'assistant' || m.type === 'stream_event') && parentOf(m) !== 'set'

function detail(m: SDKMessage): string {
  if (m.type === 'assistant') {
    const content = m.message.content
    return ` blocks=${Array.isArray(content) ? content.map((b) => b.type).join(',') : 'none'}`
  }
  if (m.type === 'stream_event') return ` event=${String((m.event as { type?: unknown }).type)}`
  if (m.type === 'result') return ` is_error=${String(m.is_error)}`
  return ''
}

async function main(): Promise<void> {
  const q = query({ prompt, options })
  const timer = setTimeout(() => {
    console.log(`--- ${LIMIT_MS / 1000} s reached: closing`)
    q.close()
  }, LIMIT_MS)
  let index = 0
  let firstResult = -1
  let secondResult = -1
  let notification = -1
  let firstTopAfterResult = -1
  let topBeforeNotification = false
  for await (const m of q as AsyncIterable<SDKMessage>) {
    index += 1
    const subtype = 'subtype' in m && typeof m.subtype === 'string' ? m.subtype : '-'
    console.log(`#${String(index).padStart(3, '0')} ${m.type} ${subtype} parent=${parentOf(m)}${detail(m)}`)
    if (m.type === 'result') {
      if (m.is_error) {
        console.log('--- a turn failed (not logged in?): stopping, nothing to record')
        break
      }
      if (firstResult < 0) firstResult = index
      else {
        secondResult = index
        break
      }
    }
    if (m.type === 'system' && m.subtype === 'task_notification' && notification < 0) notification = index
    if (firstResult >= 0 && index > firstResult && isTopLevelOutput(m)) {
      if (firstTopAfterResult < 0) firstTopAfterResult = index
      if (notification < 0) topBeforeNotification = true
    }
  }
  clearTimeout(timer)
  q.close()
  console.log('--- answers (paste this output into the report; the coder records it under "P-A slice 98" in docs/SDK-FACTS.md)')
  console.log(`(a) first top-level assistant/stream_event after the first result: ${firstTopAfterResult < 0 ? 'MISSING' : `#${String(firstTopAfterResult).padStart(3, '0')}`}`)
  console.log(`(b) such a frame between the first result and the subagent's task_notification: ${firstResult < 0 ? 'no first result' : notification < 0 ? `no task_notification seen (${topBeforeNotification ? 'yes' : 'no'} frame before the end)` : topBeforeNotification ? 'YES' : 'no'}`)
  console.log(`(c) a second result follows: ${secondResult < 0 ? 'NO' : `yes (#${String(secondResult).padStart(3, '0')})`}`)
}

void main().then(
  () => process.exit(0),
  (e: unknown) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  }
)

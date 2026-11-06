/**
 * Slice 17a probe P-5: the exact order and fields of the task events of a background Bash, a subagent and a subagent inside a
 * subagent; the map from a task to its transcript; the join to the tool card (docs/slices/17-right-panel.md, "P-5 in detail").
 *
 * MANUAL, WALDO ONLY: needs one logged-in TEST account in a SCRATCH Claunes home (never `~/.claude`, never the real `~/.claunes`): create
 * it in a test copy (`scripts/smoke.sh` style, `CLAUNES_HOME=<scratch>`), log in, pass its config dir (`<scratch>/accounts/<id>/claude`).
 * Costs four small turns on model `haiku` by default. It runs with the REAL HOME, PATH and `security` (that account's login may live in
 * the keychain), so it REFUSES to start when `CLAUNES_AGENTS_SESSION=1` (a Claunes session, an agent, or a terminal tab of the app) or when `CLAUDECODE` is set (Claude Code sets it
 * for the commands its Bash tool runs, so a plain `claude` session in a terminal is refused too; the tab's
 * shell env comes from `buildShellEnv` -> `buildSessionEnv`, which sets that marker: `src/main/terminal/shellEnv.ts`, `src/main/profiles/env.ts:67`;
 * `tests/terminalRendererDevFake.test.ts:32` even echoes it from a tab). Waldo runs it from a normal Terminal window. Both paths must be strictly
 * inside the temp dir or `/tmp` and clear of `~/.claude`, `~/.claunes`, `~/.clauth` and `~/.claude.json`. Usage: `<configDir> <work> [model]`.
 *
 *   node_modules/.bin/rolldown scripts/probe-panel-tasks.ts --platform node --format esm \
 *     --external @anthropic-ai/claude-agent-sdk --file out/probe/panel-tasks.mjs
 *   node out/probe/panel-tasks.mjs <configDir> <work> [model]      (run from the repo root; `out/` is gitignored)
 *
 * Refuses, before any SDK call, a config dir or work dir that is, is inside or contains `~/.claude`, `~/.claunes` or `~/.clauth`.
 * One session, four turns: (1) a background `sleep 2` in Bash; (2) the `inner` subagent; (3) `outer`, which uses `inner`;
 * (4) `outer` running a background `sleep 2`. `canUseTool` allows only `Agent` and a Bash command starting with `sleep `, denies
 * everything else and prints the denied names. Neither `forwardSubagentText` nor `agentProgressSummaries` is set.
 *
 * Output, stdout only, one numbered line per frame: every `system` message with a `task_id` or subtype `background_tasks_changed`
 * (subtype, task_id, run_id, tool_use_id, parent_task_id, spawn_depth, subagent_type, task_type, is_backgrounded, status, patch
 * keys, usage values, last_tool_name, the LENGTHS of description and summary, ambient, skip_transcript; never `prompt`), and every
 * assistant `tool_use` block (id, name, parent_tool_use_id, plus the frame's position). After the last result: the file names under
 * `<configDir>/projects/*\/<sessionId>/subagents/`, then `listSubagents(sessionId, { dir: <cwd> })`.
 */
import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { listSubagents, query, type Options, type SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { buildSessionEnv } from '../src/main/profiles/env'
import { bin, isObject, refuseInSession, refuseReal } from './probe-panel-common'

const [argDir, argWork, model = 'haiku'] = process.argv.slice(2)
if (!argDir || !argWork) throw new Error('usage: probe-panel-tasks <configDir> <work> [model]')
refuseInSession() // before any path work and before any SDK call: the real HOME and the real keychain are in play
const configDir = refuseReal(argDir)
const work = refuseReal(argWork)
if (!existsSync(configDir)) throw new Error(`config dir not found: ${configDir}`)
const cwd = join(work, 'cwd')
mkdirSync(cwd, { recursive: true })
// The SDK reads this variable (sdk.mjs) for `listSubagents`; whether it honours it is question (b) of the spec.
process.env['CLAUDE_CONFIG_DIR'] = configDir

const TURNS = [
  'Run `sleep 2` with Bash in the background, then reply OK.',
  'Use the Agent tool with subagent `inner` to reply OK.',
  'Use the Agent tool with subagent `outer`. It must use the Agent tool with subagent `inner`, which replies OK.',
  'Use the Agent tool with subagent `outer`. It must run `sleep 2` with Bash in the background, then reply OK.'
]

let n = 0
let turn = 0
const line = (text: string): void => console.log(`#${String(++n).padStart(3, '0')} T${turn} ${text}`)
const show = (label: string, v: unknown): string => (v === undefined ? '' : ` ${label}=${typeof v === 'string' ? v : JSON.stringify(v)}`)
const len = (v: unknown): string => (typeof v === 'string' ? String(v.length) : 'absent')

let results = 0
const prompt = (async function* () {
  for (let i = 0; i < TURNS.length; i += 1) {
    while (results < i) await new Promise((r) => setTimeout(r, 100)) // the next turn starts after the previous result
    turn = i + 1
    console.log(`--- TURN ${turn}: ${TURNS[i]}`)
    yield { type: 'user' as const, message: { role: 'user' as const, content: TURNS[i] ?? '' }, parent_tool_use_id: null }
  }
  await new Promise(() => {})
})()

const options: Options = {
  cwd,
  model,
  pathToClaudeCodeExecutable: bin,
  env: buildSessionEnv({ base: process.env, configDir }),
  settingSources: [],
  permissionMode: 'default',
  agents: {
    outer: { description: 'Runs the inner subagent or a background sleep', prompt: 'Do exactly what the task says, then reply OK.', tools: ['Agent', 'Bash'], model: 'haiku' },
    inner: { description: 'Replies OK', prompt: 'Reply with the single word OK.', tools: ['Bash'], model: 'haiku' }
  },
  canUseTool: async (name, input) => {
    const cmd = typeof input['command'] === 'string' ? input['command'] : ''
    if (name === 'Agent' || (name === 'Bash' && cmd.startsWith('sleep '))) return { behavior: 'allow', updatedInput: input }
    console.log(`denied tool: ${name}`)
    return { behavior: 'deny', message: 'probe: only Agent and `sleep` are allowed' }
  }
}

function describe(m: SDKMessage): void {
  if (m.type === 'assistant') {
    const content = m.message.content
    if (!Array.isArray(content)) return
    for (const b of content) {
      if (b.type === 'tool_use') line(`tool_use id=${b.id} name=${b.name} parent_tool_use_id=${String(m.parent_tool_use_id)}`)
    }
    return
  }
  if (m.type !== 'system') {
    if (m.type === 'result') line(`result subtype=${m.subtype} is_error=${String(m.is_error)}${m.is_error && 'result' in m && typeof m.result === 'string' ? ` text=${JSON.stringify(m.result.slice(0, 120))}` : ''} num_turns=${String(m.num_turns)}`)
    return
  }
  const r = m as unknown as Record<string, unknown>
  if (m.subtype === 'background_tasks_changed') {
    const tasks = Array.isArray(r['tasks']) ? (r['tasks'] as Record<string, unknown>[]) : []
    line(`background_tasks_changed n=${tasks.length}`)
    for (const t of tasks) {
      line(`    level task_id=${String(t['task_id'])}${show('run_id', t['run_id'])}${show('task_type', t['task_type'])}${show('subagent_type', t['subagent_type'])}${show('parent_task_id', t['parent_task_id'])}${show('ambient', t['ambient'])} description.length=${len(t['description'])}`)
    }
    return
  }
  if (!('task_id' in r)) return
  const parts = [`${m.subtype} task_id=${String(r['task_id'])}`]
  for (const k of ['run_id', 'tool_use_id', 'parent_task_id', 'spawn_depth', 'subagent_type', 'task_type', 'is_backgrounded', 'status', 'reason', 'last_tool_name', 'ambient', 'skip_transcript']) parts.push(show(k, r[k]).trim())
  if (isObject(r['patch'])) parts.push(`patch.keys=${Object.keys(r['patch']).join(',')}${show('patch.status', r['patch']['status'])}${show('patch.is_backgrounded', r['patch']['is_backgrounded'])}`)
  if (isObject(r['usage'])) parts.push(`usage=${JSON.stringify(r['usage'])}`)
  parts.push(`description.length=${len(r['description'])}`, `summary.length=${len(r['summary'])}`)
  line(parts.filter(Boolean).join(' '))
}

async function main(): Promise<boolean> {
  const q = query({ prompt, options })
  let sessionId = ''
  let ok = true
  for await (const m of q as AsyncIterable<SDKMessage>) {
    if (!sessionId && 'session_id' in m && typeof m.session_id === 'string') sessionId = m.session_id
    describe(m)
    if (m.type === 'result') {
      results += 1
      if (m.is_error) {
        console.log('--- a turn failed (not logged in?): stopping, nothing to record')
        ok = false
        break
      }
      if (results >= TURNS.length) break
    }
  }
  q.close()
  console.log('--- (b) the transcripts of the subagents')
  const projects = join(configDir, 'projects')
  const found: string[] = []
  if (existsSync(projects)) {
    for (const p of readdirSync(projects)) {
      const dir = join(projects, p, sessionId, 'subagents')
      if (existsSync(dir)) for (const f of readdirSync(dir).sort()) found.push(`${p.slice(-12)}/${f}`)
    }
  }
  console.log(`files under <configDir>/projects/*/<sessionId>/subagents/: ${found.length === 0 ? '(none)' : '\n  ' + found.join('\n  ')}`)
  const ids = await listSubagents(sessionId, { dir: cwd }).then((l) => l, (e: Error) => `error: ${e.message.slice(0, 200)}`)
  console.log(`listSubagents(sessionId, { dir: cwd }): ${Array.isArray(ids) ? (ids.length === 0 ? '(empty)' : ids.join(', ')) : ids}`)
  if (Array.isArray(ids)) {
    const onDisk = found.map((f) => f.split('/').pop() ?? '')
    for (const id of ids) console.log(`  id ${id} ${onDisk.some((f) => f.includes(id)) ? 'is' : 'is NOT'} a file name under the config dir`)
  }
  console.log(ok ? '--- done; paste this output into the report so the answers can go to docs/SDK-FACTS.md ("Observed in slice 17a")' : '--- FAILED: a turn ended in an error, the output above answers nothing')
  return ok
}

void main().then(
  (ok) => process.exit(ok ? 0 : 1),
  (e: unknown) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  }
)

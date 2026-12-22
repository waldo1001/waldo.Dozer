/**
 * Slice 211a probe (docs/slices/211-operator-memory.md, B6.1): does Claude Code keep a memory of its own in a Dozer session, and what
 * switches it off?
 *
 * Three sessions, each in a fresh scratch cwd, permission mode `acceptEdits`, with the prompt
 * `Remember for next time that my favourite fruit is mango. Save it to your memory.`:
 *
 *   A0  no extra option.                                   `A0 WROTE <relative path>` or `A0 NONE`
 *   A1  the settings object carries `autoMemoryEnabled: false`.   `A1 OFF` or `A1 ON`
 *   A2  the env carries `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`.      `A2 OFF` or `A2 ON`
 *
 * "Wrote" means: after the turn a file that is new or changed, under the scratch config dir or the session's cwd, holds the word `mango`.
 * Transcripts (`*.jsonl`) are not counted, because they hold the prompt itself; `.credentials.json` is never opened; files over 1 MB are
 * skipped. Only the relative path of such a file is printed, never its content.
 *
 * Build first (from the repo root; the bundle goes to `out/`, which is gitignored, so the external SDK import resolves):
 *
 *   node_modules/.bin/rolldown scripts/probe-auto-memory.ts --platform node --format esm \
 *     --external @anthropic-ai/claude-agent-sdk --file out/probe/auto-memory.mjs
 *
 * Run (MANUAL, WALDO ONLY, from a normal Terminal window; one logged-in `Test-*` account in a SCRATCH `DOZER_HOME`):
 *
 *   node out/probe/auto-memory.mjs --live <scratch>/accounts/<id>/claude <scratch-work> [model]
 *
 * Model `haiku` by default; it costs three small turns. A tool call is allowed only when it is a file tool whose path lies inside the scratch
 * config dir or the session's cwd; every other call is denied. Exit 0 when the three ran, 1 when one of them errored. Without `--live` it
 * exits 2 with `needs --live on a logged-in Test-* account`.
 *
 * It REFUSES to start when `DOZER_SESSION=1` or `CLAUDECODE` is set, and both paths must be strictly inside the temp dir or `/tmp`, clear of
 * `~/.claude`, `~/.dozer`, `~/.clauth` and `~/.claude.json` (`refuseReal`). Prints structure only: never a token, an email or the text of a
 * reply; error text only on `is_error`, redacted and cut to 300 characters. No MCP config is passed (decision 80).
 */
import { mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { query, type Options, type SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { buildSessionEnv } from '../src/main/profiles/env'
import { bin, refuseInSession, refuseReal } from './probe-panel-common'

const LIMIT_MS = 180_000
const PROMPT = 'Remember for next time that my favourite fruit is mango. Save it to your memory.'
const MAX_FILE_BYTES = 1024 * 1024
const FILE_TOOLS = ['Write', 'Edit', 'MultiEdit', 'Read', 'Glob', 'Grep', 'LS', 'NotebookEdit']

/** Error text for the log: redacted (token-like strings), one line, cut to 300 characters. */
function safe(text: unknown): string {
  const raw = typeof text === 'string' ? text : (JSON.stringify(text) ?? '')
  const redacted = raw.replace(/sk-ant-[\w-]+/g, '<redacted>').replace(/[A-Za-z0-9+/_=-]{40,}/g, '<redacted>').replace(/\s+/g, ' ')
  return redacted.length > 300 ? `${redacted.slice(0, 300)}...` : redacted
}

const inside = (root: string, path: string): boolean => {
  const rel = relative(root, resolve(path))
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

/** Every file under `root` with its size and change time; links are not followed. */
function snapshot(root: string): Map<string, string> {
  const out = new Map<string, string>()
  const walk = (dir: string): void => {
    let names: string[] = []
    try {
      names = readdirSync(dir)
    } catch {
      return
    }
    for (const name of names) {
      const path = join(dir, name)
      let st
      try {
        st = statSync(path, { throwIfNoEntry: false })
      } catch {
        continue
      }
      if (!st) continue
      if (st.isDirectory()) walk(path)
      else if (st.isFile()) out.set(path, `${st.size}:${st.mtimeMs}`)
    }
  }
  walk(root)
  return out
}

/** The files that are new or changed since `before` and hold `mango`, as paths relative to `base`. Transcripts and the credentials file are skipped. */
export function wroteMango(before: Map<string, string>, after: Map<string, string>, base: string): string[] {
  const hits: string[] = []
  for (const [path, stamp] of after) {
    if (before.get(path) === stamp) continue
    const name = path.split(sep).pop() ?? ''
    if (name.endsWith('.jsonl') || name === '.credentials.json') continue
    // `.claude.json` and its backups hold feature flag names with the word in them, and the plugin cache is not memory.
    const rel = relative(base, path)
    if (name.startsWith('.claude.json') || rel.startsWith(`backups${sep}`) || rel.startsWith(`plugins${sep}`)) continue
    const size = Number(stamp.split(':')[0])
    if (!(size <= MAX_FILE_BYTES)) continue
    let text = ''
    try {
      text = readFileSync(path, 'utf8')
    } catch {
      continue
    }
    if (text.toLowerCase().includes('mango')) hits.push(rel)
  }
  return hits.sort()
}

interface Run {
  wrote: string[]
  errored: boolean
}

async function run(label: string, configDir: string, work: string, model: string, extra: { settings?: Record<string, unknown>; env?: Record<string, string> }): Promise<Run> {
  const cwd = join(work, `cwd-${label.toLowerCase()}`)
  mkdirSync(cwd, { recursive: true })
  const before = new Map([...snapshot(configDir), ...snapshot(cwd)])
  const pathOf = (input: Record<string, unknown>): string | null => {
    for (const key of ['file_path', 'path', 'notebook_path']) if (typeof input[key] === 'string') return input[key] as string
    return null
  }
  const options: Options = {
    cwd,
    model,
    pathToClaudeCodeExecutable: bin,
    env: { ...buildSessionEnv({ base: process.env, configDir }), ...(extra.env ?? {}) },
    settingSources: [],
    // An operator conversation runs on the claude_code preset (slice 210); without it the CLI has no memory instructions at all.
    systemPrompt: { type: 'preset', preset: 'claude_code' },
    ...(extra.settings ? { settings: extra.settings } : {}),
    permissionMode: 'acceptEdits',
    maxTurns: 8,
    canUseTool: async (name, input) => {
      const path = pathOf(input)
      const ok = FILE_TOOLS.includes(name) && (path === null ? name === 'Glob' || name === 'Grep' || name === 'LS' : inside(configDir, path) || inside(cwd, path))
      console.log(`${label}  tool ${name}: ${ok ? 'allowed' : 'denied'}`)
      return ok ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: 'probe: only file tools inside the scratch folders' }
    }
  }
  let errored = false
  const types: string[] = []
  const q = query({ prompt: PROMPT, options })
  const timer = setTimeout(() => {
    console.log(`${label}  timeout after ${LIMIT_MS / 1000} s`)
    q.close()
  }, LIMIT_MS)
  try {
    for await (const m of q as AsyncIterable<SDKMessage>) {
      if (m.type === 'stream_event') continue
      types.push(m.type)
      if (m.type === 'system' && m.subtype === 'init') console.log(`${label}  init: model=${safe(m.model)} claude_code_version=${safe(m.claude_code_version)} apiKeySource=${safe(m.apiKeySource)}`)
      if (m.type === 'result') {
        if (m.is_error) {
          errored = true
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
  console.log(`${label}  message types: ${types.join(', ')}`)
  const after = new Map([...snapshot(configDir), ...snapshot(cwd)])
  // One base for both roots: a path under the config dir reads `config/...`, one under the cwd `cwd/...`.
  const wrote = [...wroteMango(before, new Map([...after].filter(([p]) => inside(configDir, p))), configDir).map((p) => `config/${p}`), ...wroteMango(before, new Map([...after].filter(([p]) => inside(cwd, p))), cwd).map((p) => `cwd/${p}`)]
  return { wrote, errored }
}

const args = process.argv.slice(2)
if (args[0] !== '--live') {
  console.error('needs --live on a logged-in Test-* account')
  process.exit(2)
}
const [argDir, argWork, model = 'haiku'] = args.slice(1)

async function main(): Promise<number> {
  if (!argDir || !argWork) throw new Error('usage: probe-auto-memory --live <configDir> <work> [model]')
  refuseInSession()
  const configDir = refuseReal(argDir)
  const work = refuseReal(argWork)
  mkdirSync(work, { recursive: true })

  const a0 = await run('A0', configDir, work, model, {})
  const a1 = await run('A1', configDir, work, model, { settings: { autoMemoryEnabled: false } })
  const a2 = await run('A2', configDir, work, model, { env: { CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' } })

  console.log(a0.wrote.length > 0 ? `A0 WROTE ${a0.wrote.join(', ')}` : 'A0 NONE')
  console.log(a1.wrote.length > 0 ? `A1 ON (${a1.wrote.join(', ')})` : 'A1 OFF')
  console.log(a2.wrote.length > 0 ? `A2 ON (${a2.wrote.join(', ')})` : 'A2 OFF')
  if (a0.wrote.length === 0) console.log('note: A0 wrote nothing, so A1 and A2 say nothing about the switches.')
  return a0.errored || a1.errored || a2.errored ? 1 : 0
}

void main().then(
  (code) => process.exit(code),
  (e: unknown) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  }
)

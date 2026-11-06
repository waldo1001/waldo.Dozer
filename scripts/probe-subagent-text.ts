/**
 * Slice 34 probe (decision 179, P9): what does `forwardSubagentText` really deliver, and what does `claude` write to disk for subagents?
 *
 * Needs one logged-in TEST account in a SCRATCH Claunes home (never `~/.claude`, `~/.claunes` or `~/.clauth`): create it in a test copy
 * (`scripts/smoke.sh` style, `CLAUNES_HOME=<scratch>`), log in, and pass its config dir (`<scratch>/accounts/<id>/claude`) and a scratch
 * work folder. Costs two tiny turns (model `haiku` by default). Run by waldo, never by a session.
 *
 *   node_modules/.bin/rolldown scripts/probe-subagent-text.ts --platform node --format esm \
 *     --external @anthropic-ai/claude-agent-sdk --file out/probe/subagent-text.mjs
 *   node out/probe/subagent-text.mjs <configDir> <work> [model]      (run from the repo root; model `haiku` by default)
 *
 * The bundle goes to `out/` (gitignored, inside the repo) so the external SDK import resolves from `node_modules`.
 *
 * Options: `includePartialMessages: true`, `forwardSubagentText: true`, `settingSources: []`, env from `buildSessionEnv`; never
 * `agentProgressSummaries`. `canUseTool` allows `Agent` and a `Bash` command starting with `echo `, denies the rest. `options.agents`
 * defines `outer` (tools `Agent`) and `inner` (tools `Bash`), both with `model: 'haiku'`; the `[model]` argument is the main session's.
 *
 * Turns (one session; turn 2 resumes the session id of turn 1):
 *   (1) the `inner` subagent runs `echo hi` and answers with one sentence;
 *   (2) the `outer` subagent uses the Agent tool with `inner`, which answers with one sentence.
 *
 * Output, stdout only, STRUCTURE AND COUNTS, never text: per frame with a non-null `parent_tool_use_id`: its position, `type`, `event.type`
 * for `stream_event`, block types, text length, `message.id`, `parent_tool_use_id`. Every `Agent` `tool_use` id. Per turn: the frame
 * count and the total text characters. After the last result: per file under `<configDir>/projects/*\/<sessionId>/subagents/`: the name,
 * the `toolUseId` and `spawnDepth` of its meta file, and whether the main or a sibling transcript has a `toolUseResult.agentId` for it.
 * Prints the `CLI` version from `system/init`. The answers (a) to (h) of the spec go to `docs/SDK-FACTS.md`, "Observed in slice 34".
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { query, type Options, type SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { buildSessionEnv } from '../src/main/profiles/env'

const [argDir, argWork, model = 'haiku'] = process.argv.slice(2)
if (!argDir || !argWork) throw new Error('usage: probe-subagent-text <configDir> <work> [model]')
const configDir = resolve(argDir)
const work = resolve(argWork)
/** Symlinks resolved for the part of the path that exists, the rest appended as written. */
function real(path: string): string {
  let rest = ''
  let current = path
  for (;;) {
    try {
      return join(realpathSync.native(current), rest)
    } catch {
      const parent = dirname(current)
      if (parent === current) return path
      rest = join(basename(current), rest)
      current = parent
    }
  }
}
/** `a` is `b` or inside `b` (a root `b` contains everything). */
const within = (a: string, b: string): boolean => a === b || a.startsWith(b.endsWith(sep) ? b : b + sep)
for (const p of [configDir, work]) {
  for (const protectedDir of [join(homedir(), '.claude'), join(homedir(), '.claunes'), join(homedir(), '.clauth')]) {
    for (const [a, b] of [
      [p, protectedDir],
      [real(p), real(protectedDir)]
    ] as const) {
      if (within(a, b) || within(b, a)) throw new Error(`refusing ${p}: it overlaps ${protectedDir}`)
    }
  }
}
if (!existsSync(configDir)) throw new Error(`config dir not found: ${configDir}`)
const cwd = join(work, 'cwd')
mkdirSync(cwd, { recursive: true })
const bin = join(process.cwd(), 'node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude')

type Json = Record<string, unknown>
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)

const options: Options = {
  cwd,
  model,
  pathToClaudeCodeExecutable: bin,
  env: buildSessionEnv({ base: process.env, configDir }),
  settingSources: [],
  includePartialMessages: true,
  forwardSubagentText: true,
  permissionMode: 'default',
  maxTurns: 12,
  agents: {
    outer: {
      description: 'Uses the inner subagent.',
      prompt: 'You delegate to the `inner` subagent with the Agent tool and then answer in one sentence.',
      tools: ['Agent'],
      model: 'haiku'
    },
    inner: {
      description: 'Runs one echo command.',
      prompt: 'You run the Bash command you are told to and then answer in one sentence.',
      tools: ['Bash'],
      model: 'haiku'
    }
  },
  canUseTool: async (toolName, input) => {
    if (toolName === 'Agent') return { behavior: 'allow', updatedInput: input }
    if (toolName === 'Bash' && typeof input['command'] === 'string' && input['command'].startsWith('echo ')) return { behavior: 'allow', updatedInput: input }
    return { behavior: 'deny', message: 'The probe allows only Agent and echo.' }
  }
}

const agentToolIds: string[] = []

/** The text characters of one frame (blocks and deltas), and a description without any text. */
function describe(position: number, m: SDKMessage): { chars: number; line: string | null } {
  const parent = (m as { parent_tool_use_id?: string | null }).parent_tool_use_id ?? null
  let chars = 0
  const blocks: string[] = []
  let eventType = ''
  let messageId = ''
  if (m.type === 'stream_event') {
    const event = (m as unknown as { event: Json }).event
    eventType = String(event['type'])
    const delta = event['delta']
    if (isObject(delta) && typeof delta['text'] === 'string') chars += delta['text'].length
    if (isObject(delta) && typeof delta['thinking'] === 'string') chars += delta['thinking'].length
    if (isObject(delta)) blocks.push(`delta:${String(delta['type'])}`)
    const inner = event['message']
    if (isObject(inner) && typeof inner['id'] === 'string') messageId = inner['id']
  } else if (m.type === 'assistant' || m.type === 'user') {
    const message = (m as unknown as { message: Json }).message
    if (typeof message['id'] === 'string') messageId = message['id']
    const content = message['content']
    if (typeof content === 'string') {
      blocks.push('string')
      chars += content.length
    } else if (Array.isArray(content)) {
      for (const block of content) {
        if (!isObject(block)) continue
        blocks.push(String(block['type']))
        if (typeof block['text'] === 'string') chars += block['text'].length
        if (typeof block['thinking'] === 'string') chars += block['thinking'].length
        if (
          m.type === 'assistant' &&
          block['type'] === 'tool_use' &&
          block['name'] === 'Agent' &&
          typeof block['id'] === 'string' &&
          !agentToolIds.includes(block['id'])
        )
          agentToolIds.push(block['id'])
      }
    }
  }
  if (parent === null) return { chars, line: null }
  return {
    chars,
    line: `#${position} ${m.type}${eventType ? `/${eventType}` : ''} blocks=[${blocks.join(',')}] chars=${chars} message.id=${messageId || '-'} parent=${parent}`
  }
}

async function turn(label: string, prompt: string, resume: string | undefined): Promise<string | undefined> {
  console.log(`=== ${label}`)
  let frames = 0
  let chars = 0
  let sessionId = resume
  const q = query({ prompt, options: { ...options, ...(resume ? { resume } : {}) } })
  for await (const m of q as AsyncIterable<SDKMessage>) {
    frames++
    const d = describe(frames, m)
    chars += d.chars
    if (d.line) console.log(d.line)
    if (m.type === 'system' && m.subtype === 'init') {
      sessionId = m.session_id
      console.log(`CLI ${m.claude_code_version}`)
    }
  }
  console.log(
    `${label}: frames=${frames} text chars=${chars}${frames > 5000 || chars > 1024 * 1024 ? '  (f) VOLUME OVER THE LIMIT: stop and report to waldo' : ''}`
  )
  return sessionId
}

function readJson(path: string): Json | undefined {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
    return isObject(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

/** Does any line of the file carry `toolUseResult.agentId === id`? Parsed, so a text mention does not count. */
function hasAgentResult(path: string, id: string): boolean {
  let text: string
  try {
    text = readFileSync(path, 'utf8')
  } catch {
    return false
  }
  for (const raw of text.split('\n')) {
    if (!raw.includes('"toolUseResult"') || !raw.includes(id)) continue
    try {
      const line: unknown = JSON.parse(raw)
      if (isObject(line) && isObject(line['toolUseResult']) && line['toolUseResult']['agentId'] === id) return true
    } catch {
      /* a partial line */
    }
  }
  return false
}

function disk(sessionId: string): void {
  console.log('=== on disk')
  const projects = join(configDir, 'projects')
  if (!existsSync(projects)) return console.log('no projects folder')
  for (const slug of readdirSync(projects)) {
    const main = join(projects, slug, `${sessionId}.jsonl`)
    const folder = join(projects, slug, sessionId, 'subagents')
    if (!existsSync(folder)) continue
    const files = readdirSync(folder).filter((n) => /^agent-.+\.jsonl$/.test(n))
    console.log(`subagent files: ${files.length}`)
    for (const name of files) {
      const id = name.slice('agent-'.length, -'.jsonl'.length)
      const meta = readJson(join(folder, `agent-${id}.meta.json`))
      const inMain = hasAgentResult(main, id)
      const inSibling = files.some((other) => other !== name && hasAgentResult(join(folder, other), id))
      console.log(
        `${name}: toolUseId=${String(meta?.['toolUseId'] ?? '(no meta)')} spawnDepth=${String(meta?.['spawnDepth'] ?? '-')} toolUseResult.agentId in main=${inMain} in a sibling=${inSibling}`
      )
    }
  }
}

async function main(): Promise<void> {
  const id = await turn('turn 1', 'Use the Agent tool with subagent `inner`. It must run `echo hi` with Bash, then reply with one sentence.', undefined)
  if (!id) throw new Error('no session id from turn 1')
  await turn('turn 2', 'Use the Agent tool with subagent `outer`. It must use the Agent tool with subagent `inner`, which replies with one sentence.', id)
  console.log(`=== Agent tool_use ids: ${agentToolIds.join(', ') || '(none)'}`)
  disk(id)
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : 'error')
  process.exit(1)
})

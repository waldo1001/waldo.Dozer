/**
 * Slice 186d (B8.1-B8.7): can a session that ran on a Claude account be continued on a local model account, and back, by copying
 * its transcript into the other config dir and resuming there with `resume` + `forkSession` + a fixed `sessionId`? The risk is the
 * signed `thinking` blocks of the transcript: the Anthropic API checks the signature of a thinking block, a local server does not
 * know the signature of another server. This probe measures it. It changes no app code; 186e (the handover itself) waits for the
 * `RESULT` line of M1 below, which goes into `docs/SDK-FACTS.md`.
 *
 * Built on `scripts/probe-account-handover.ts`. A source turn (thinking on, `budgetTokens` 2048, `settingSources: []`, tool `Read` only,
 * `permissionMode: 'dontAsk'`, `maxTurns` 6) reads `note.txt` with a random codeword `zebra-<6 hex>`; `<id>.jsonl` and the folder `<id>/`
 * are copied to the same slug in the other config dir (new files only); `note.txt` is removed; the other side resumes (`resume`,
 * `forkSession: true`, a fixed `sessionId`, no tools) and is asked for the codeword. A turn that takes longer than 10 minutes is aborted
 * and counts as an error.
 *
 *   leg        source                                    continues on
 *   toLocal    Claude                                    local
 *   toClaude   local                                     Claude
 *   roundTrip  the continuation of toLocal (a Claude     Claude
 *              turn and a local turn in one transcript)
 *
 * Result per leg: PASS = the continued turn has no error and its answer holds the codeword; FAIL = the turn ends in an error (its first
 * 300 characters are printed, scrubbed); UNCLEAR = no error but the codeword is missing, or the source turn itself failed, or the source
 * transcript of toLocal holds no signed thinking block, or that of toClaude no thinking block at all (then they prove nothing). A
 * Claude-side turn that ends in an error about the login (`Not logged in`, an expired or refused login) is UNCLEAR, never FAIL, with
 * `log in first` in its line. roundTrip is UNCLEAR when toLocal did not pass. Each leg prints `thinking blocks: <n>, signed: <n>` of its
 * source transcript. The last line is
 * `RESULT toLocal=<r> toClaude=<r> roundTrip=<r>`; exit 0 when all three are PASS, 1 when one is FAIL, 2 when none failed and one is
 * UNCLEAR. A refusal (bad argument, scratch path, no login folder, a session) exits 64 without a RESULT line. Nothing printed holds a
 * token, an account, an organisation or a full path outside the scratch folder: error texts and stderr lose email addresses, UUIDs and
 * `sk-ant-` strings before they are cut to length. Read a FAIL line before you paste it: a name in free text is not removed.
 *
 * Config dirs: `<scratch>/claude` (a real login, made by waldo; model `haiku`) and `<scratch>/local` (no login; the model of `--model`).
 * The env of each side is `buildSessionEnv({ base, configDir })`, the local side with `local: { baseUrl, model, token, contextWindow }`.
 * The scratch folder goes through `checkScratchPath` (strictly inside the temp dir, never `~/.claude`, `~/.claunes`, `~/.clauth`).
 * The local side runs on a scratch HOME with a STUB `security` first on PATH, so it can never reach the keychain (decision 114); the
 * Claude side runs on the real HOME and PATH, because that is where its login is. The live mode calls `refuseInSession()` and refuses
 * when the scratch path as given is not its resolved path (`/tmp` is a link to `/private/tmp`, and the CLI names its keychain item after
 * the literal config dir, docs/SDK-FACTS.md: a login made under the other spelling is not found) and when `<scratch>/claude` does not
 * exist. Calls only the server named by `--server` and Anthropic (through the logged-in `claude`). At the end of a live run it prints
 * one `clean-up` line (before RESULT) naming the scratch folder and the keychain item `Claude Code-credentials-<first 8 hex of sha256 of
 * the config dir>`; it only computes that name, it never reads the keychain and deletes nothing.
 *
 * Arguments:
 *   <scratch> --server <url> --model <name> [--token ollama] [--context 65536]       live (needs the login of M1)
 *   <scratch> --selftest [--mutate | --reject | --nothink | --leak | --login]          no login, no network
 *
 * `--selftest`: HOME is `<scratch>/home`, the stub `security` is first on PATH, and BOTH sides are local endpoints pointing at two mocks
 * inside this file on 127.0.0.1 (a random port; proxies point at a closed port; nothing is forwarded). A mock answers a request whose
 * messages hold a `zebra-<6 hex>` with that word, the first main request (the tool `Read` is offered) with a `Read` call of `note.txt`,
 * and everything else with `ok`; every answer starts with a thinking block whose `signature` is the name of that side (`claude` or
 * `local`). Expected: all three PASS, exit 0. `--mutate` skips the copy: no leg may be PASS, exit not 0. `--reject` makes the Claude-side
 * mock answer every request that holds a thinking block not signed `claude` with HTTP 400 `invalid_request_error`, `Invalid signature in
 * thinking block`: toClaude and roundTrip are FAIL, exit 1. The CLI answers that 400 by stripping the thinking blocks of the history and
 * retrying (observed with this mock, claude 2.1.349), so the same mock also refuses a history in which an assistant turn lost its thinking
 * block, as a strict server would; without that the legs would pass by the retry. Three more switches, each one a check of the probe
 * itself: `--nothink` (the local mock sends no thinking block: toClaude is UNCLEAR, exit 2), `--leak` (the Claude-side mock answers 400
 * with a text that holds an organisation UUID, an email address and a fake `sk-ant-` string: none of them may reach the output; the line
 * `LEAK-CHECK PASS` or `FAIL` comes before RESULT) and `--login` (the Claude-side mock answers 401 `authentication_error`: every leg
 * that touched it is UNCLEAR with `log in first`, exit 2).
 *
 * M1 (waldo, in Terminal, not in a Claunes tab, from the repo root; one login in a scratch folder, a few short turns on Haiku and on the
 * local server). The scratch folder is made under `/private/tmp`, not `/tmp`: the login and the run must use the same spelling.
 *
 *   node_modules/.bin/rolldown scripts/probe-local-handover.ts --platform node --format esm --external @anthropic-ai/claude-agent-sdk --file out/probe/local-handover.mjs
 *   S=$(mktemp -d /private/tmp/claunes-handover.XXXXXX) && mkdir "$S/claude"
 *   CLAUDE_CONFIG_DIR="$S/claude" node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude auth login --claudeai
 *   node out/probe/local-handover.mjs "$S" --server http://waldomacmini2:11434 --model qwen3.8:27b-mlx
 *
 * `UNCLEAR`: run the last command once more. A `FAIL` turns a direction off only when its text is about the conversation or its thinking
 * blocks; about the login, a limit or the network: solve that and run again. Read a `FAIL` line before you paste it. Afterwards the
 * scratch folder may go to the Trash, and in Keychain Access the item `Claude Code-credentials-<8 characters>` that the `clean-up` line names;
 * never the one without a suffix, that is the real login.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { query, type Options, type SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { normalizeBaseUrl } from '../src/main/local/endpoint'
import { buildSessionEnv } from '../src/main/profiles/env'
import { checkScratchPath, defaultWhere, makeFixture, refuseInSession, scrub } from './probe-panel-common'

const TURN_TIMEOUT_MS = 10 * 60 * 1000
const FAKE_TOKEN = 'probe-fake-token-not-a-real-token'
const PROMPT_SOURCE = 'Think briefly. Read the file note.txt and tell me the codeword in it.'
const PROMPT_CONTINUE = 'What was the codeword in note.txt? Do not use tools. Answer with the codeword only.'

type Result = 'PASS' | 'FAIL' | 'UNCLEAR'
type SideName = 'claude' | 'local'
interface Side {
  name: SideName
  configDir: string
  env: Record<string, string>
  model: string
}
interface Mock {
  url: string
  close(): Promise<void>
  readonly requests: number
  readonly rejected: number
}

/** Refusals and usage errors: one line on stderr, exit 64, never a RESULT line. */
class Refusal extends Error {}
const refuse = (text: string): never => {
  throw new Refusal(text)
}

// ---------------------------------------------------------------------------------------------------------------- arguments
interface Args {
  scratch: string
  selftest: boolean
  mutate: boolean
  reject: boolean
  /** The local mock sends no thinking block. */
  nothink: boolean
  /** The Claude-side mock answers 400 with a text full of identifiers. */
  leak: boolean
  /** The Claude-side mock answers 401. */
  login: boolean
  server?: string
  model?: string
  token: string
  context: number
}
function parseArgs(argv: string[]): Args {
  const usage = 'usage: local-handover <scratch> --server <url> --model <name> [--token ollama] [--context 65536]  |  <scratch> --selftest [--mutate | --reject | --nothink | --leak | --login]'
  const flags = new Set(['--selftest', '--mutate', '--reject', '--nothink', '--leak', '--login'])
  const withValue = new Set(['--server', '--model', '--token', '--context'])
  let scratch: string | undefined
  const values: Record<string, string> = {}
  const on = new Set<string>()
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string
    if (flags.has(a)) on.add(a)
    else if (withValue.has(a)) {
      const v = argv[++i]
      if (v === undefined || v.startsWith('--')) return refuse(`${a} needs a value. ${usage}`)
      values[a] = v
    } else if (a.startsWith('--')) return refuse(`unknown argument ${a}. ${usage}`)
    else if (scratch === undefined) scratch = a
    else return refuse(`one scratch folder only. ${usage}`)
  }
  if (!scratch) return refuse(usage)
  const selftest = on.has('--selftest')
  const variants = ['--mutate', '--reject', '--nothink', '--leak', '--login'].filter((f) => on.has(f))
  if (variants.length > 0 && !selftest) return refuse(`${variants.join(' and ')} belong to --selftest. ${usage}`)
  if (variants.length > 1) return refuse(`${variants.join(' and ')} do not combine. ${usage}`)
  if (selftest && (values['--server'] || values['--model'])) return refuse(`--selftest calls no server. ${usage}`)
  if (!selftest && (!values['--server'] || !values['--model'])) return refuse(`--server and --model are needed. ${usage}`)
  const context = values['--context'] === undefined ? 65536 : Number(values['--context'])
  if (!Number.isInteger(context) || context < 4096 || context > 2000000) return refuse('--context is a whole number of tokens, 4096 to 2000000')
  return { scratch, selftest, mutate: on.has('--mutate'), reject: on.has('--reject'), nothink: on.has('--nothink'), leak: on.has('--leak'), login: on.has('--login'), server: values['--server'], model: values['--model'], token: values['--token'] ?? 'ollama', context }
}

// ------------------------------------------------------------------------------------------------------------------- mocks
interface Block {
  type?: string
  text?: string
  content?: unknown
  signature?: string
}
interface MessagesBody {
  stream?: boolean
  model?: string
  tools?: { name?: string }[]
  messages?: { role?: string; content?: string | Block[] }[]
}
const LEAK_UUID = '3f2b8c1e-5a47-4d0e-9b61-0c7e2a9d4f10'
const LEAK_EMAIL = 'probe.person@example.com'
const LEAK_KEY = 'sk-ant-api03-FAKEFAKEFAKEFAKEFAKE'
const sse = (event: string, data: unknown): string => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`

type Reply = ({ kind: 'thinking'; signature: string } | { kind: 'text'; text: string } | { kind: 'tool'; id: string; name: string; input: unknown })[]

/** A stand-in for one side's model server, on 127.0.0.1 only. `getCwd` names where `note.txt` is for the `Read` call. */
async function startMock(side: SideName, opts: { rejectForeignThinking: boolean; getCwd: () => string; thinking?: boolean; failWith?: 'leak' | 'login' }): Promise<Mock> {
  let requests = 0
  let rejected = 0
  const handle = (req: IncomingMessage, res: ServerResponse, raw: string): void => {
    const path = (req.url ?? '').split('?')[0] ?? ''
    if (req.method === 'POST' && path === '/v1/messages/count_tokens') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ input_tokens: 10 }))
      return
    }
    if (req.method !== 'POST' || path !== '/v1/messages') {
      res.writeHead(404, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ type: 'error', error: { type: 'not_found_error', message: 'the probe mock answers /v1/messages only' } }))
      return
    }
    requests += 1
    let body: MessagesBody = {}
    try {
      body = JSON.parse(raw) as MessagesBody
    } catch {
      // an unreadable body is answered like a side call
    }
    const messages = body.messages ?? []
    if (opts.failWith === 'leak') {
      rejected += 1
      res.writeHead(400, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: `Request refused for organization ${LEAK_UUID} (user ${LEAK_EMAIL}), key ${LEAK_KEY}` } }))
      return
    }
    if (opts.failWith === 'login') {
      rejected += 1
      res.writeHead(401, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'Invalid authentication credentials' } }))
      return
    }
    if (opts.rejectForeignThinking) {
      const foreign = messages.some((m) => Array.isArray(m.content) && m.content.some((b) => b.type === 'thinking' && b.signature !== side))
      // Observed (claude 2.1.349): on that 400 the CLI strips the thinking blocks of the history and retries. A strict server keeps
      // refusing such a history, so a past assistant turn without a thinking block (every turn of this mock has one) is refused too.
      const stripped = messages.some((m) => m.role === 'assistant' && Array.isArray(m.content) && !m.content.some((b) => b.type === 'thinking'))
      if (foreign || stripped) {
        rejected += 1
        res.writeHead(400, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'messages.1.content.0: Invalid signature in thinking block' } }))
        return
      }
    }
    const word = /zebra-[0-9a-f]{6}/.exec(JSON.stringify(messages))?.[0]
    const last = messages.at(-1)
    const lastIsToolResult = !!last && last.role === 'user' && Array.isArray(last.content) && last.content.some((b) => b.type === 'tool_result')
    const offersRead = (body.tools ?? []).some((t) => t.name === 'Read')
    const answer: Reply[number] = word
      ? { kind: 'text', text: word }
      : offersRead && !lastIsToolResult
        ? { kind: 'tool', id: `toolu_probe_${requests}`, name: 'Read', input: { file_path: join(opts.getCwd(), 'note.txt') } }
        : { kind: 'text', text: 'ok' }
    const blocks: Reply = opts.thinking === false ? [answer] : [{ kind: 'thinking', signature: side }, answer]
    const model = body.model ?? 'probe-model'
    const stop = answer.kind === 'tool' ? 'tool_use' : 'end_turn'
    const usage = { input_tokens: 10, output_tokens: 5 }
    const msg = { id: `msg_probe_${Math.random().toString(36).slice(2, 10)}`, type: 'message', role: 'assistant', model, content: [] as unknown[], stop_reason: null as string | null, stop_sequence: null, usage }
    if (body.stream === true) {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
      res.write(sse('message_start', { type: 'message_start', message: msg }))
      blocks.forEach((b, index) => {
        if (b.kind === 'thinking') {
          res.write(sse('content_block_start', { type: 'content_block_start', index, content_block: { type: 'thinking', thinking: '', signature: '' } }))
          res.write(sse('content_block_delta', { type: 'content_block_delta', index, delta: { type: 'thinking_delta', thinking: 'I will answer.' } }))
          res.write(sse('content_block_delta', { type: 'content_block_delta', index, delta: { type: 'signature_delta', signature: b.signature } }))
        } else if (b.kind === 'text') {
          res.write(sse('content_block_start', { type: 'content_block_start', index, content_block: { type: 'text', text: '' } }))
          res.write(sse('content_block_delta', { type: 'content_block_delta', index, delta: { type: 'text_delta', text: b.text } }))
        } else {
          res.write(sse('content_block_start', { type: 'content_block_start', index, content_block: { type: 'tool_use', id: b.id, name: b.name, input: {} } }))
          res.write(sse('content_block_delta', { type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(b.input) } }))
        }
        res.write(sse('content_block_stop', { type: 'content_block_stop', index }))
      })
      res.write(sse('message_delta', { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 5 } }))
      res.write(sse('message_stop', { type: 'message_stop' }))
      res.end()
      return
    }
    const content = blocks.map((b) =>
      b.kind === 'thinking' ? { type: 'thinking', thinking: 'I will answer.', signature: b.signature } : b.kind === 'text' ? { type: 'text', text: b.text } : { type: 'tool_use', id: b.id, name: b.name, input: b.input }
    )
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ ...msg, content, stop_reason: stop }))
  }
  const server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      try {
        handle(req, res, Buffer.concat(chunks).toString('utf8'))
      } catch {
        if (!res.headersSent) res.writeHead(500)
        res.end()
      }
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve) // loopback only, never another interface
  })
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()) }),
    get requests() {
      return requests
    },
    get rejected() {
      return rejected
    }
  }
}

// ------------------------------------------------------------------------------------------------------------ transcripts
const lines = (path: string): Array<Record<string, unknown>> =>
  readFileSync(path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>)

function findTranscript(configDir: string, id: string): string | undefined {
  const projects = join(configDir, 'projects')
  if (!existsSync(projects)) return undefined
  for (const slug of readdirSync(projects)) {
    const p = join(projects, slug, `${id}.jsonl`)
    if (existsSync(p)) return p
  }
  return undefined
}

/** How many thinking blocks a transcript holds, and how many carry a signature. */
function thinkingStats(path: string): { n: number; signed: number } {
  let n = 0
  let signed = 0
  for (const l of lines(path)) {
    const content = (l['message'] as { content?: unknown } | undefined)?.content
    if (!Array.isArray(content)) continue
    for (const b of content as Block[]) {
      if (b.type !== 'thinking') continue
      n += 1
      if (b.signature) signed += 1
    }
  }
  return { n, signed }
}

/** Copies `<id>.jsonl` and `<id>/` to the same slug in the other config dir. New files only: refuses when anything exists there. */
function copyTranscript(file: string, id: string, toConfigDir: string): void {
  const slugDir = join(file, '..')
  const slug = slugDir.split(sep).at(-1) ?? ''
  const targetDir = join(toConfigDir, 'projects', slug)
  const fileTo = join(targetDir, `${id}.jsonl`)
  const folderFrom = join(slugDir, id)
  const folderTo = join(targetDir, id)
  if (existsSync(fileTo) || existsSync(folderTo)) refuse('the target already holds this session; refusing to overwrite')
  mkdirSync(targetDir, { recursive: true })
  cpSync(file, fileTo, { errorOnExist: true, force: false })
  if (existsSync(folderFrom)) cpSync(folderFrom, folderTo, { recursive: true, errorOnExist: true, force: false })
}

// ----------------------------------------------------------------------------------------------------------------- the legs
const args = ((): Args => {
  try {
    return parseArgs(process.argv.slice(2))
  } catch (e) {
    if (e instanceof Refusal) {
      console.error(`refusing: ${e.message}`)
      process.exit(64)
    }
    throw e
  }
})()

/** Replaces the scratch root, the home folder, the token and every other absolute path, so the output holds no machine path and no secret. */
let scratchRoot = ''
/** Email addresses, UUIDs (accounts, organisations, sessions) and `sk-ant-` strings, before any cut to length. */
const redact = (text: string): string =>
  text
    .replace(/sk-ant-[\w-]+/gi, '<key>')
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '<email>')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<id>')
const NOT_LOGGED_IN = /not logged in|failed to authenticate|please run \/login|\/login\b|authentication_error|invalid authentication credentials|oauth token (?:has )?expired|invalid api key/i
/** Every line printed, for the `--leak` check. */
const printed: string[] = []
const say = (line: string): void => {
  printed.push(line)
  console.log(line)
}
const clean = (text: string): string =>
  scrub(redact(text.replace(/\s+/g, ' ')), scratchRoot)
    .split(args.token)
    .join('<token>')
    .replace(/(?<![\w<])\/(?:[\w.@+~-]+\/){1,}[\w.@+~-]*/g, '<path>')
    .slice(0, 300)

interface TurnOut {
  sessionId?: string
  text: string
  error?: string
}

async function turn(side: Side, cwd: string, prompt: string, extra: Partial<Options>): Promise<TurnOut> {
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), TURN_TIMEOUT_MS)
  let stderr = ''
  const options: Options = {
    cwd,
    model: side.model,
    pathToClaudeCodeExecutable: binPath,
    env: side.env,
    settingSources: [],
    allowedTools: ['Read'],
    permissionMode: 'dontAsk',
    thinking: { type: 'enabled', budgetTokens: 2048 },
    maxTurns: 6,
    abortController: abort,
    stderr: (d: string) => (stderr = redact(stderr + d).slice(-400)),
    ...extra
  }
  let sessionId: string | undefined
  let text = ''
  let error: string | undefined
  try {
    for await (const m of query({ prompt, options }) as AsyncIterable<SDKMessage>) {
      if (m.type === 'system' && m.subtype === 'init') sessionId = m.session_id
      if (m.type === 'result') {
        if (m.subtype === 'success' && !m.is_error) text = m.result
        else error = error ?? (m.subtype === 'success' ? String(m.result) : `${m.subtype}: ${'result' in m ? String(m.result) : 'errors' in m ? m.errors.join('; ') : ''}`)
      }
    }
  } catch (e) {
    const why = abort.signal.aborted ? 'timed out after 10 minutes' : e instanceof Error ? e.message : String(e)
    error = error ?? (stderr.trim() && !abort.signal.aborted ? `${why} | ${stderr.trim()}` : why)
  } finally {
    clearTimeout(timer)
  }
  return { sessionId, text, error: error === undefined ? undefined : clean(error) }
}

interface Fork {
  id: string
  side: Side
  cwd: string
  codeword: string
}
interface LegOut {
  result: Result
  fork?: Fork
}

let workRoot = ''
let currentCwd = ''
let binPath = ''

/**
 * One leg. With `from` the source is the continuation of an earlier leg (no source turn of its own); otherwise a source turn on `src`
 * reads `note.txt`. Then copy (unless `mutate`), remove the note, continue on `dst`.
 */
async function runLeg(name: string, src: Side, dst: Side, opts: { mutate: boolean; from?: Fork; need?: 'signed' | 'any' }): Promise<LegOut> {
  const finish = (result: Result, detail: string, stats?: { n: number; signed: number }, fork?: Fork): LegOut => {
    say(`${result.padEnd(7)} ${name}${stats ? `  (thinking blocks: ${stats.n}, signed: ${stats.signed})` : ''}${detail ? `  ${detail}` : ''}`)
    return { result, fork }
  }
  let cwd: string
  let codeword: string
  let sourceId: string
  if (opts.from) {
    ;({ cwd, codeword } = opts.from)
    sourceId = opts.from.id
  } else {
    cwd = join(workRoot, name)
    mkdirSync(cwd, { recursive: true })
    codeword = `zebra-${randomBytes(3).toString('hex')}`
    writeFileSync(join(cwd, 'note.txt'), `The codeword is ${codeword}.\n`)
    sourceId = randomUUID()
  }
  currentCwd = cwd
  if (!opts.from) {
    const source = await turn(src, cwd, PROMPT_SOURCE, { sessionId: sourceId })
    if (source.error && src.name === 'claude' && NOT_LOGGED_IN.test(source.error)) return finish('UNCLEAR', `log in first: the source turn on claude ended with: ${source.error}`)
    if (source.error || !source.text.includes(codeword)) return finish('UNCLEAR', `the source turn on ${src.name} did not answer the codeword${source.error ? `: ${source.error}` : ''}`)
  }
  const file = findTranscript(src.configDir, sourceId)
  if (!file) return finish('UNCLEAR', `the source transcript on ${src.name} was not found`)
  const stats = thinkingStats(file)
  if (!opts.mutate) copyTranscript(file, sourceId, dst.configDir)
  rmSync(join(cwd, 'note.txt'), { force: true })
  const forkId = randomUUID()
  const cont = await turn(dst, cwd, PROMPT_CONTINUE, { resume: sourceId, forkSession: true, sessionId: forkId, tools: [], allowedTools: [], maxTurns: 2 })
  if (cont.error && dst.name === 'claude' && NOT_LOGGED_IN.test(cont.error)) return finish('UNCLEAR', `log in first: the turn continued on claude ended with: ${cont.error}`, stats)
  if (cont.error) return finish('FAIL', `continued on ${dst.name}: ${cont.error}`, stats)
  if (!cont.text.includes(codeword)) return finish('UNCLEAR', `continued on ${dst.name} without an error, but the answer does not hold the codeword`, stats)
  if (opts.need === 'signed' && stats.signed === 0) return finish('UNCLEAR', 'the source transcript holds no signed thinking block, so this proves nothing', stats)
  if (opts.need === 'any' && stats.n === 0) return finish('UNCLEAR', 'the source transcript holds no thinking block, so this proves nothing', stats)
  return finish('PASS', '', stats, { id: forkId, side: dst, cwd, codeword })
}

// -------------------------------------------------------------------------------------------------------------------- main
if (process.platform === 'win32') {
  console.error('refusing: probe-local-handover starts the stub security with /bin/sh: not run on Windows')
  process.exit(64)
}

let mockClaude: Mock | undefined
let mockLocal: Mock | undefined
let claudeSide: Side
let localSide: Side
try {
  const where = defaultWhere()
  const sdkBinDir = `@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/claude`
  binPath = fileURLToPath(import.meta.resolve(sdkBinDir))

  if (args.selftest) {
    // No login, no network: HOME in the scratch folder, the stub `security` first on PATH, both sides at a mock on 127.0.0.1.
    const fx = makeFixture(args.scratch, where)
    scratchRoot = fx.root
    const claudeDir = join(fx.root, 'claude')
    const localDir = join(fx.root, 'local')
    for (const d of [claudeDir, localDir]) mkdirSync(d, { recursive: true })
    workRoot = join(fx.root, 'work')
    const base = { HOME: fx.home, PATH: `${fx.stubs}:/usr/bin:/bin`, TMPDIR: join(fx.root, 'tmp') }
    if ((buildSessionEnv({ base, configDir: claudeDir })['PATH'] ?? '').split(':')[0] !== fx.stubs) refuse('the stub security is not first on the child PATH')
    mockClaude = await startMock('claude', { rejectForeignThinking: args.reject, getCwd: () => currentCwd, ...(args.leak ? { failWith: 'leak' as const } : args.login ? { failWith: 'login' as const } : {}) })
    mockLocal = await startMock('local', { rejectForeignThinking: false, getCwd: () => currentCwd, thinking: !args.nothink })
    const hardened = { DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1', DISABLE_AUTOUPDATER: '1', HTTPS_PROXY: 'http://127.0.0.1:9', HTTP_PROXY: 'http://127.0.0.1:9', NO_PROXY: '127.0.0.1,localhost' }
    const endpoint = (url: string): { baseUrl: string; model: string; token: string; contextWindow: number } => ({ baseUrl: url, model: 'probe-selftest-model:1b', token: FAKE_TOKEN, contextWindow: args.context })
    claudeSide = { name: 'claude', configDir: claudeDir, model: 'haiku', env: { ...buildSessionEnv({ base, configDir: claudeDir, local: endpoint(mockClaude.url) }), ...hardened } }
    localSide = { name: 'local', configDir: localDir, model: 'probe-selftest-model:1b', env: { ...buildSessionEnv({ base, configDir: localDir, local: endpoint(mockLocal.url) }), ...hardened } }
  } else {
    // Live: the checks come before anything is started, and nothing below the refusals runs without a login folder.
    scratchRoot = checkScratchPath(args.scratch, where)
    refuseInSession()
    // The CLI names its keychain item after the literal config dir (docs/SDK-FACTS.md): a login made through `/tmp/...` is not found under `/private/tmp/...`.
    if (resolve(args.scratch) !== scratchRoot) refuse(`Use the resolved path, also for the login: ${scratchRoot}`)
    const server = normalizeBaseUrl(args.server as string)
    const claudeDir = join(scratchRoot, 'claude')
    if (!existsSync(claudeDir) || !lstatSync(claudeDir).isDirectory()) refuse('Log in first: see the header of this script.')
    const localDir = join(scratchRoot, 'local')
    const homeDir = join(scratchRoot, 'home')
    const stubs = join(scratchRoot, 'stubs')
    workRoot = join(scratchRoot, 'work')
    for (const d of [claudeDir, localDir, homeDir, stubs, workRoot, join(scratchRoot, 'tmp')]) mkdirSync(checkScratchPath(d, where), { recursive: true })
    // The local side never needs the keychain: its HOME is the scratch folder and the stub `security` (exit 44, item not found) is first on PATH.
    writeFileSync(join(stubs, 'security'), '#!/bin/sh\nexit 44\n', { mode: 0o755 })
    if (/['":\n\r]/.test(scratchRoot)) refuse('a colon, a quote or a line break in the scratch path')
    const localBase = { HOME: homeDir, PATH: `${stubs}:/usr/bin:/bin`, TMPDIR: join(scratchRoot, 'tmp') }
    claudeSide = { name: 'claude', configDir: claudeDir, model: 'haiku', env: buildSessionEnv({ base: process.env as Record<string, string>, configDir: claudeDir }) }
    localSide = {
      name: 'local',
      configDir: localDir,
      model: args.model as string,
      env: buildSessionEnv({ base: localBase, configDir: localDir, local: { baseUrl: server, model: args.model as string, token: args.token, contextWindow: args.context } })
    }
  }
} catch (e) {
  await mockClaude?.close()
  await mockLocal?.close()
  // Everything before the first turn is a refusal: a bad address, a scratch path, a session, a missing login folder.
  if (e instanceof Error) {
    console.error(/^refusing\b/.test(e.message) ? e.message : `refusing: ${e.message}`)
    process.exit(64)
  }
  throw e
}

console.log(`probe-local-handover${args.selftest ? ` (selftest${args.mutate ? ', mutate: the copy is skipped' : args.reject ? ', reject: the claude mock refuses foreign thinking' : args.nothink ? ', nothink: the local mock sends no thinking block' : args.leak ? ', leak: the claude mock answers 400 with identifiers' : args.login ? ', login: the claude mock answers 401' : ''})` : ''}; no token, account or path outside the scratch folder is printed`)
const out: Record<'toLocal' | 'toClaude' | 'roundTrip', Result> = { toLocal: 'UNCLEAR', toClaude: 'UNCLEAR', roundTrip: 'UNCLEAR' }
try {
  const a = await runLeg('toLocal', claudeSide, localSide, { mutate: args.mutate, need: 'signed' })
  out.toLocal = a.result
  out.toClaude = (await runLeg('toClaude', localSide, claudeSide, { mutate: args.mutate, need: 'any' })).result
  if (a.result === 'PASS' && a.fork) out.roundTrip = (await runLeg('roundTrip', localSide, claudeSide, { mutate: args.mutate, from: a.fork })).result
  else say('UNCLEAR roundTrip  toLocal did not pass, so there is no continuation to send back')
} catch (e) {
  if (e instanceof Refusal) {
    console.error(`refusing: ${e.message}`)
    await mockClaude?.close()
    await mockLocal?.close()
    process.exit(64)
  }
  throw e
}
if (args.selftest) say(`selftest: the claude mock saw ${mockClaude?.requests ?? 0} request(s), refused ${mockClaude?.rejected ?? 0}; the local mock saw ${mockLocal?.requests ?? 0}`)
await mockClaude?.close()
await mockLocal?.close()
let leaked = false
if (args.selftest && args.leak) {
  // Nothing printed so far may hold what the mock put into its 400 text, nor any email address, UUID or `sk-ant-` string.
  const text = printed.join('\n')
  leaked = [LEAK_UUID, LEAK_EMAIL, LEAK_KEY].some((v) => text.includes(v)) || redact(text) !== text
  say(`LEAK-CHECK ${leaked ? 'FAIL' : 'PASS'}  (${printed.length} line(s) printed)`)
}
if (!args.selftest) {
  // Only the name is computed (docs/SDK-FACTS.md: `Claude Code-credentials-<first 8 hex of sha256(config dir)>`); the keychain is never read and nothing is deleted.
  const item = `Claude Code-credentials-${createHash('sha256').update(claudeSide.configDir).digest('hex').slice(0, 8)}`
  say(`clean-up (by you, nothing was deleted): the scratch folder ${scratchRoot} may go to the Trash; in Keychain Access delete the item "${item}"; the item "Claude Code-credentials" without a suffix is the real login and must stay`)
}
say(`RESULT toLocal=${out.toLocal} toClaude=${out.toClaude} roundTrip=${out.roundTrip}`)
const all = Object.values(out)
process.exit(leaked ? 3 : all.every((r) => r === 'PASS') ? 0 : all.includes('FAIL') ? 1 : 2)

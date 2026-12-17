/**
 * Slice 190a (docs/slices/190-rename-to-dozer.md, "190a: the probe"): does everything the Dozer move relies on survive when the data
 * folder `~/.claunes` is renamed to `~/.dozer` and a link `~/.claunes` -> `~/.dozer` is left behind? The move itself is slice 190c; this
 * probe measures first, and a FAIL on Q1-Q5 or Q7 stops slice 190: the coder reports and waldo decides, no fallback is invented.
 * It changes no app code. Its results go to `docs/SDK-FACTS.md`, section "Dozer move".
 *
 * Built on `scripts/probe-panel-common.ts` (scratch path checks, stub `security`) and a local stand-in for the Messages API inside this
 * file. The scratch folder goes through `checkFixtureRoot` (strictly inside the temp dir, empty or made by a probe, never `~/.claude`,
 * `~/.claunes`, `~/.clauth`). Every question runs in its own folder `<scratch>/q<n>/old`, where `old/.claunes` is a stand-in for the data
 * folder and `old/.claunes/accounts/Test-probe/claude` for an account's config dir: the string `CLAUDE_CONFIG_DIR` is the one of before
 * the move, as in the real app, where `profiles.json` keeps the old absolute path (P1).
 *
 * Without `--live-login` nothing here reads the real HOME, the real keychain or the network:
 *   - HOME is `<scratch>/home`; a STUB `security` (exits 44, "item not found") is first on PATH and logs only the service name of each call
 *     (the argument after `-s`), never any other argument (decision 114). The real `security` is never called.
 *   - the `claude` child gets `ANTHROPIC_BASE_URL` = a mock on 127.0.0.1 and a FAKE `ANTHROPIC_API_KEY` (only in its env); the proxy
 *     variables point at a closed port, so a request that slipped through fails instead of leaving the machine.
 *   - plugin commands (Q4) run under `sandbox-exec` with the network denied; the marketplace is a local folder.
 *   - Q7 starts a hidden Electron (`show: false`, `--use-mock-keychain`, so Chromium never creates a "Safe Storage" item in the real keychain) on scratch
 *     user-data folders and a local `file://` page.
 * No login, no `claude auth`, no token is ever read or printed.
 *
 *   node_modules/.bin/rolldown scripts/probe-dozer-move.ts --platform node --format esm --external @anthropic-ai/claude-agent-sdk --file out/probe/dozer-move.mjs
 *   node out/probe/dozer-move.mjs <scratch>                       (run from the repo root; the bundle goes to `out/`, gitignored, so the SDK resolves)
 *   node out/probe/dozer-move.mjs <scratch> --mutate q1|q2|q3|q5 (a check of the probe itself: the named question must FAIL, exit 1)
 *   node out/probe/dozer-move.mjs <scratch> --live-login          (waldo's check M1, macOS only, see below)
 *
 * Output: one line `PASS|FAIL|INFO|SKIP Q<n> <why>` per question (Q3 and Q8 have more than one), then `RESULT ...` with one status per question. Exit 0 only without a FAIL;
 * exit 64 for a refusal (bad argument, scratch path, a session) without a RESULT line; exit 2 for `--live-login` without a login (no FAIL).
 *
 *   Q1  Does the bundled CLI use the `CLAUDE_CONFIG_DIR` string as given for its keychain item? With `old/.claunes` moved to `old/.dozer` and
 *       linked back, the service name the stub sees is the same before and after (and is `Claude Code-credentials-<first 8 hex of sha256 of
 *       the string>`). Mac only (the keychain). `--mutate q1` runs the second session on the NEW string: the names differ, FAIL.
 *       `--mutate q2` resumes another session id (no history), `--mutate q5` appends nothing: Q2 and Q5 must FAIL.
 *   Q2  Does `resume` find a project session after the move, through the link? A session of an ordinary folder is resumed against the mock
 *       and the earlier message is in the request.
 *   Q3  A guard (decision 2182, no copy of a chat's transcript): does a chat made in the old chat folder resume in the new chat folder
 *       (`old/.dozer/chat-cwd`) without any copy? The CLI looks the session id up in the other slug folder of the same config dir
 *       (observed, undocumented). PASS when the resume works and the mock sees the earlier message; FAIL when it does not, so a later CLI
 *       that breaks the lookup shows up here. The line says where the continued turn was written. A second chat is resumed after its files
 *       were copied to the new slug (new files only), reported as INFO only. `--mutate q3` resumes another session id: FAIL.
 *   Q4  Does a fixture plugin installed by `claude plugin install` before the move still load through the link? Its command is in the init
 *       message of a session that gets it by `installPath` as the app does (src/main/setups/options.ts).
 *   Q5  Does `fs.watch` on a path through the link report an append? A recursive watch of `projects` (the archive copy's call) and a watch
 *       of one file (the files watcher's call); an event within 5 s each.
 *   Q6  INFO only: GitHub's documentation. M4 (the rename of the repository) proves it live.
 *   Q7  Does Electron read `localStorage` from a copied `Local Storage` folder under another app name? A key written by a scratch app A is
 *       read by a scratch app B after the copy, and not by an app C without it.
 *   Q8  Q1, Q2 and Q5 with a junction on Windows: SKIP on a Mac, run by Gunter (M1b). On Windows this probe runs only Q8: `Q8.2` and `Q8.5`
 *       (Q2 and Q5 with a junction, each its own line and its own entry in RESULT) and an INFO `Q8` for Q1 (the macOS keychain; Windows keeps
 *       the login in `<config dir>/.credentials.json`, read through the junction like any file, and needs a login to be shown). RESULT shows
 *       the worst status of the lines of a question, so a failing part cannot hide behind a passing one.
 *
 * M1 (waldo, in Terminal, not in a Claunes tab, from the repo root; one login in a scratch folder under `/private/tmp`, not `/tmp`: the
 * login and the run must use the same spelling). It needs a `Test-*` login and uses the real keychain. No turn is sent to a model: only the
 * account lookup of the logged-in `claude`.
 *
 *   node_modules/.bin/rolldown scripts/probe-dozer-move.ts --platform node --format esm --external @anthropic-ai/claude-agent-sdk --file out/probe/dozer-move.mjs
 *   S=$(mktemp -d /private/tmp/dozer-move.XXXXXX) && mkdir -p "$S/old/.claunes/accounts/Test-probe/claude"
 *   CLAUDE_BIN=$(node -p "require('path').join('node_modules/@anthropic-ai', 'claude-agent-sdk-' + process.platform + '-' + process.arch, 'claude')")
 *   CLAUDE_CONFIG_DIR="$S/old/.claunes/accounts/Test-probe/claude" "$CLAUDE_BIN" auth login --claudeai
 *   node out/probe/dozer-move.mjs "$S" --live-login
 *
 * `--live-login` runs Q1 only, with the real HOME and the real keychain: the account lookup under the old spelling, the move, the link, the
 * same lookup under the same spelling. PASS Q1 when both see a login and are the same one. At the end it prints one `clean-up` line (scratch
 * folder and the keychain item `Claude Code-credentials-<8 hex>`; it only computes the name, never reads the keychain and deletes nothing).
 * Afterwards the scratch folder may go to the Trash, and in Keychain Access the item that line names; never the one without a suffix, that
 * is the real login.
 */
import { execFile, execFileSync } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { appendFileSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, watch, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createRequire } from 'node:module'
import { dirname, join, resolve, sep } from 'node:path'
import { query, type Options, type SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { SDK_DELIVERY } from '../src/main/setups/argv'
import { buildSessionEnv } from '../src/main/profiles/env'
import { checkFixtureRoot, checkScratchPath, makeFixture, neverPrompt, realResolve, refuseInSession, scrub } from './probe-panel-common'

type Status = 'PASS' | 'FAIL' | 'INFO' | 'SKIP'
/** Refusals and usage errors: one line on stderr, exit 64, never a RESULT line. */
class Refusal extends Error {}
const refuse = (text: string): never => {
  throw new Refusal(text)
}

// ---------------------------------------------------------------------------------------------------------------- arguments
interface Args {
  scratch: string
  live: boolean
  mutate?: 'q1' | 'q2' | 'q3' | 'q5'
}
function parseArgs(argv: string[]): Args {
  const usage = 'usage: dozer-move <scratch> [--live-login | --mutate q1|q2|q3|q5]'
  let scratch: string | undefined
  let live = false
  let mutate: Args['mutate']
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string
    if (a === '--live-login') live = true
    else if (a === '--mutate') {
      const v = argv[++i]
      if (v !== 'q1' && v !== 'q2' && v !== 'q3' && v !== 'q5') return refuse(`--mutate takes q1, q2, q3 or q5. ${usage}`)
      mutate = v
    } else if (a.startsWith('--')) return refuse(`unknown argument ${a}. ${usage}`)
    else if (scratch === undefined) scratch = a
    else return refuse(`one scratch folder only. ${usage}`)
  }
  if (!scratch) return refuse(usage)
  if (live && mutate) return refuse(`--mutate belongs to the stub run. ${usage}`)
  return { scratch, live, mutate }
}

// ---------------------------------------------------------------------------------------------------------------- reporting
let failed = false
const lines: string[] = []
function report(status: Status, q: string, why: string): void {
  if (status === 'FAIL') failed = true
  const line = `${status.padEnd(4)}  ${q}  ${why}`
  lines.push(line)
  console.log(line)
}
const short = (v: string | undefined): string => (v ? createHash('sha256').update(v).digest('hex').slice(0, 8) : 'none')
const serviceOf = (configDir: string): string => `Claude Code-credentials-${createHash('sha256').update(configDir).digest('hex').slice(0, 8)}`
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

// ---------------------------------------------------------------------------------------------------------------- the move
/** What 190c does to the data folder, reduced to its rename and its link (the junction on Windows). */
function moveAndLink(oldDir: string, newDir: string): void {
  renameSync(oldDir, newDir)
  symlinkSync(newDir, oldDir, process.platform === 'win32' ? 'junction' : 'dir')
}
const isLink = (p: string): boolean => lstatSync(p).isSymbolicLink()

// ---------------------------------------------------------------------------------------------------------------- the mock model
interface Mock {
  url: string
  close(): Promise<void>
  /** The `messages` of every POST /v1/messages the child sent, as JSON text. */
  readonly bodies: string[]
}
interface MessagesBody {
  stream?: boolean
  model?: string
  messages?: unknown
}
const sse = (event: string, data: unknown): string => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
/** A stand-in for the Messages API, on 127.0.0.1 only: every request is answered with the text `ok`; nothing is forwarded. */
async function startMock(): Promise<Mock> {
  const bodies: string[] = []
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
    let body: MessagesBody = {}
    try {
      body = JSON.parse(raw) as MessagesBody
    } catch {
      // an unreadable body is answered like any other
    }
    bodies.push(JSON.stringify(body.messages ?? ''))
    const model = body.model ?? 'probe-model'
    const msg = { id: `msg_probe_${Math.random().toString(36).slice(2, 10)}`, type: 'message', role: 'assistant', model, content: [] as unknown[], stop_reason: null as string | null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 5 } }
    if (body.stream === true) {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
      res.write(sse('message_start', { type: 'message_start', message: msg }))
      res.write(sse('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }))
      res.write(sse('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'ok' } }))
      res.write(sse('content_block_stop', { type: 'content_block_stop', index: 0 }))
      res.write(sse('message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 5 } }))
      res.write(sse('message_stop', { type: 'message_stop' }))
      res.end()
      return
    }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ ...msg, content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' }))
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
  await new Promise<void>((ok, fail) => {
    server.once('error', fail)
    server.listen(0, '127.0.0.1', ok) // loopback only, never another interface
  })
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((ok) => { server.closeAllConnections(); server.close(() => ok()) }),
    bodies
  }
}

// ---------------------------------------------------------------------------------------------------------------- the context
interface Ctx {
  /** The scratch folder (resolved). */
  root: string
  home: string
  bin: string
  /** Mac only: the stub `security` and what it logged. */
  stubs?: string
  serviceLog?: string
}
const FAKE_KEY = 'sk-ant-api03-FAKE-PROBE-KEY-not-a-real-key' // only in the child's env; the mock accepts anything
const HARDENED: Record<string, string> = {
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  DISABLE_TELEMETRY: '1',
  DISABLE_ERROR_REPORTING: '1',
  DISABLE_AUTOUPDATER: '1',
  HTTPS_PROXY: 'http://127.0.0.1:9',
  HTTP_PROXY: 'http://127.0.0.1:9',
  NO_PROXY: '127.0.0.1,localhost'
}
/** The env of every run of the CLI: scratch HOME, stub `security` first on PATH (Mac), nothing that leaves the machine. */
function childEnv(ctx: Ctx, configDir: string, mock?: Mock): Record<string, string> {
  const win = process.platform === 'win32'
  const base: NodeJS.ProcessEnv = win
    ? { ...process.env, HOME: ctx.home, USERPROFILE: ctx.home, APPDATA: join(ctx.home, 'AppData', 'Roaming'), LOCALAPPDATA: join(ctx.home, 'AppData', 'Local') }
    : { HOME: ctx.home, PATH: `${ctx.stubs}:/usr/bin:/bin`, TMPDIR: join(ctx.root, 'tmp') }
  const env = buildSessionEnv({ base, configDir })
  if (!win && (env['PATH'] ?? '').split(':')[0] !== ctx.stubs) throw new Error('the stub security is not first on PATH')
  return { ...env, ...HARDENED, ...(mock ? { ANTHROPIC_BASE_URL: mock.url, ANTHROPIC_API_KEY: FAKE_KEY } : {}) }
}

interface Turn {
  error?: string
  text: string
  sessionId?: string
  /** The `messages` of every request the mock got during this turn. */
  bodies: string[]
  commands: string[]
}
/** One turn against a fresh mock. `resume` continues a session; `plugins` are passed by path as the app does. A thrown error is a result, not a crash. */
async function runTurn(ctx: Ctx, o: { configDir: string; cwd: string; prompt: string; sessionId?: string; resume?: string; plugins?: string[] }): Promise<Turn> {
  const mock = await startMock()
  const out: Turn = { text: '', bodies: mock.bodies, commands: [] }
  const options: Options = {
    cwd: o.cwd,
    pathToClaudeCodeExecutable: ctx.bin,
    ...SDK_DELIVERY,
    env: childEnv(ctx, o.configDir, mock),
    settingSources: [],
    allowedTools: [],
    permissionMode: 'dontAsk',
    maxTurns: 1,
    ...(o.sessionId ? { sessionId: o.sessionId } : {}),
    ...(o.resume ? { resume: o.resume } : {}),
    ...(o.plugins ? { plugins: o.plugins.map((path) => ({ type: 'local' as const, path })) } : {})
  }
  const q = query({ prompt: o.prompt, options })
  try {
    const drain = (async () => {
      for await (const m of q as AsyncIterable<SDKMessage>) {
        if (m.type === 'system' && m.subtype === 'init') {
          out.sessionId = m.session_id
          out.commands = m.slash_commands ?? []
        }
        if (m.type === 'result') {
          if (m.subtype === 'success' && !m.is_error) out.text = m.result
          else out.error = `${m.subtype}: ${'result' in m ? String(m.result).slice(0, 200) : 'errors' in m ? m.errors.join('; ').slice(0, 200) : ''}`
        }
      }
    })()
    await Promise.race([drain, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout after 90 s')), 90_000))])
  } catch (error) {
    out.error = out.error ?? (error instanceof Error ? error.message : String(error)).slice(0, 200)
  } finally {
    q.close()
    await mock.close()
  }
  return out
}

/** The stub `security` of a Mac fixture: logs the service name (the argument after `-s`) of each call, and nothing else; exits 44. */
function writeServiceStub(ctx: Ctx): void {
  const stubs = ctx.stubs as string
  const log = join(stubs, 'service-calls.log')
  ctx.serviceLog = log
  writeFileSync(
    join(stubs, 'security'),
    `#!/bin/sh\nprev=""\nfor a in "$@"; do\n  if [ "$prev" = "-s" ]; then echo "$a" >> '${log}'; fi\n  prev="$a"\ndone\nexit 44\n`,
    { mode: 0o755 }
  )
}
const takeServices = (ctx: Ctx): string[] => {
  const log = ctx.serviceLog as string
  const seen = existsSync(log) ? [...new Set(readFileSync(log, 'utf8').split('\n').filter(Boolean))].sort() : []
  rmSync(log, { force: true })
  return seen
}

// ---------------------------------------------------------------------------------------------------------------- one folder per question
interface Place {
  /** `<scratch>/q<n>/old`: holds `.claunes` before the move and the link `.claunes` after it. */
  base: string
  oldDir: string
  newDir: string
  /** The config dir as the account stores it: the OLD spelling. */
  configDir: string
  /** The same account folder below the new folder. */
  configDirNew: string
  /** An ordinary project folder, outside both. */
  project: string
}
function place(ctx: Ctx, n: string): Place {
  const base = join(ctx.root, n, 'old')
  const oldDir = join(base, '.claunes')
  const rel = join('accounts', 'Test-probe', 'claude')
  const p: Place = { base, oldDir, newDir: join(base, '.dozer'), configDir: join(oldDir, rel), configDirNew: join(base, '.dozer', rel), project: join(ctx.root, n, 'project') }
  for (const d of [p.configDir, p.project, join(oldDir, 'chat-cwd')]) mkdirSync(d, { recursive: true })
  return p
}
const slugOf = (cwd: string): string => realResolve(cwd).replace(/[^a-zA-Z0-9]/g, '-')
function findTranscript(configDir: string, id: string): string | undefined {
  const projects = join(configDir, 'projects')
  if (!existsSync(projects)) return undefined
  for (const slug of readdirSync(projects)) {
    const p = join(projects, slug, `${id}.jsonl`)
    if (existsSync(p)) return p
  }
  return undefined
}
const word = (): string => `zebra-${randomBytes(3).toString('hex')}`
const holds = (t: Turn, codeword: string): boolean => t.bodies.some((b) => b.includes(codeword))

// ---------------------------------------------------------------------------------------------------------------- Q1
async function q1(ctx: Ctx, mutate: boolean): Promise<void> {
  const p = place(ctx, 'q1')
  const before = await runTurn(ctx, { configDir: p.configDir, cwd: p.project, prompt: 'hello' })
  const names1 = takeServices(ctx)
  moveAndLink(p.oldDir, p.newDir)
  const after = await runTurn(ctx, { configDir: mutate ? p.configDirNew : p.configDir, cwd: p.project, prompt: 'hello again' })
  const names2 = takeServices(ctx)
  const expected = serviceOf(p.configDir)
  const credNames = (l: string[]): string[] => l.filter((n) => n.startsWith('Claude Code-credentials'))
  const same = JSON.stringify(names1) === JSON.stringify(names2)
  const detail = `before ${credNames(names1).join(', ') || 'none'}; after ${credNames(names2).join(', ') || 'none'}; sha256 of the old string gives ${expected}`
  if (names1.length === 0) return report('FAIL', 'Q1', `the stub security was never called before the move (turn: ${before.error ?? 'ok'}); the CLI may have stopped using PATH for \`security\`, so nothing was measured`)
  if (!names1.includes(expected)) return report('FAIL', 'Q1', `the item before the move is not the one of the string as given: ${detail}`)
  if (!same) return report('FAIL', 'Q1', `the service name changed with the move: ${detail}${after.error ? ` (turn: ${after.error})` : ''}`)
  report('PASS', 'Q1', `the keychain item is named after the config dir string as given, also through the link: ${detail}`)
}

// ---------------------------------------------------------------------------------------------------------------- Q2
async function q2(ctx: Ctx, label = 'Q2', mutate = false): Promise<void> {
  const p = place(ctx, label.toLowerCase().replace('.', '-'))
  const codeword = word()
  const id = randomUUID()
  const first = await runTurn(ctx, { configDir: p.configDir, cwd: p.project, prompt: `Remember the codeword ${codeword}.`, sessionId: id })
  if (first.error || !findTranscript(p.configDir, id)) return report('FAIL', label, `the first turn did not write a transcript before the move (${first.error ?? 'no file'}); nothing was measured`)
  moveAndLink(p.oldDir, p.newDir)
  const second = await runTurn(ctx, { configDir: p.configDir, cwd: p.project, prompt: 'What was the codeword? Do not use tools.', resume: mutate ? randomUUID() : id })
  if (second.error) return report('FAIL', label, `resume through the link failed: ${second.error}`)
  if (!holds(second, codeword)) return report('FAIL', label, 'the resumed turn ran, but the request did not hold the earlier message (a new session, not a resume)')
  report('PASS', label, `resume found the session through the link; the request held the earlier message${second.sessionId === id ? ', same session id' : `, session id ${second.sessionId === undefined ? 'unknown' : 'differs'}`}`)
}

// ---------------------------------------------------------------------------------------------------------------- Q3
/** A guard (decision 2182): a chat made in the old chat folder resumes in the new one WITHOUT a copy of its transcript. */
async function q3(ctx: Ctx, mutate: boolean): Promise<void> {
  const p = place(ctx, 'q3')
  const oldChat = join(p.oldDir, 'chat-cwd')
  const newChat = join(p.newDir, 'chat-cwd')
  // Two chats made before the move in the same chat folder: the guard resumes one as it is; the other is resumed after a copy, for INFO.
  const made: { id: string; codeword: string; file: string }[] = []
  for (let i = 0; i < 2; i++) {
    const codeword = word()
    const id = randomUUID()
    const first = await runTurn(ctx, { configDir: p.configDir, cwd: oldChat, prompt: `Remember the codeword ${codeword}.`, sessionId: id })
    const file = findTranscript(p.configDir, id)
    if (first.error || !file) return report('FAIL', 'Q3', `the first turn did not write a transcript before the move (${first.error ?? 'no file'}); nothing was measured`)
    made.push({ id, codeword, file })
  }
  const [plain, copied] = made as [(typeof made)[number], (typeof made)[number]]
  const oldSlug = dirname(plain.file).split(sep).at(-1) as string
  if (oldSlug !== slugOf(oldChat)) report('INFO', 'Q3', `the CLI's slug ${oldSlug} is not the slug rule of the app (non-alphanumerics to "-": ${slugOf(oldChat)})`)
  moveAndLink(p.oldDir, p.newDir)
  // The chat folder is now below `.dozer`: the same chat, a different slug.
  const ask = 'What was the codeword? Do not use tools.'
  const text = (e?: string): string => scrub(e ?? '', ctx.root)
  const without = await runTurn(ctx, { configDir: p.configDir, cwd: newChat, prompt: ask, resume: mutate ? randomUUID() : plain.id })
  const landedOld = readFileSync(plain.file, 'utf8').includes(ask)
  const landedNew = existsSync(join(p.configDir, 'projects', slugOf(newChat), `${plain.id}.jsonl`))
  const where = landedOld ? 'the OLD slug folder' : landedNew ? 'the NEW slug folder' : 'neither slug folder'
  // INFO: the copy that the first design wanted (new files only, original left). It is not used (decision 2182).
  const fromDir = dirname(copied.file)
  const toDir = join(p.configDir, 'projects', slugOf(newChat))
  mkdirSync(toDir, { recursive: true })
  copyFileSync(copied.file, join(toDir, `${copied.id}.jsonl`), 1) // COPYFILE_EXCL: refuses to overwrite
  if (existsSync(join(fromDir, copied.id))) cpSync(join(fromDir, copied.id), join(toDir, copied.id), { recursive: true, errorOnExist: true, force: false })
  const withCopy = await runTurn(ctx, { configDir: p.configDir, cwd: newChat, prompt: ask, resume: copied.id })
  report('INFO', 'Q3', `for reference, with a copy of the transcript in the new slug folder (not used): ${withCopy.error ? `failed (${text(withCopy.error)})` : 'ran'}, earlier message ${holds(withCopy, copied.codeword) ? 'in the request' : 'NOT in the request'}`)
  if (without.error) return report('FAIL', 'Q3', `a chat of the old chat folder does NOT resume in the new one without a copy: ${text(without.error)}; a later CLI may have stopped looking in the other slug folders, and 190c would need the copy again`)
  if (!holds(without, plain.codeword)) return report('FAIL', 'Q3', 'the resumed turn ran, but its request did not hold the earlier message (a new session, not a resume)')
  report('PASS', 'Q3', `a chat of the old chat folder resumes in the new one without a copy; the earlier message is in the request; the new turn was written to ${where}; original ${existsSync(plain.file) ? 'still there' : 'GONE'}`)
}

// ---------------------------------------------------------------------------------------------------------------- Q4
const sandboxed = (ctx: Ctx, args: string[]): [string, string[]] => ['/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)(deny network*)', ctx.bin, ...args]]
function cli(ctx: Ctx, configDir: string, cwd: string, args: string[]): Promise<{ code: number | null; stdout: string }> {
  return new Promise((done) => {
    const [file, fileArgs] = sandboxed(ctx, args)
    const child = execFile(file, fileArgs, { env: childEnv(ctx, configDir), cwd, timeout: 120_000, maxBuffer: 16 * 1024 * 1024 }, (error, stdout) => {
      const code = error && 'code' in error && typeof error.code === 'number' ? error.code : error ? null : 0
      done({ code, stdout: String(stdout) })
    })
    child.stdin?.end()
  })
}
async function q4(ctx: Ctx): Promise<void> {
  const p = place(ctx, 'q4')
  const mkt = join(ctx.root, 'q4', 'marketplace')
  const src = join(mkt, 'plugins', 'fx-plugin')
  mkdirSync(join(mkt, '.claude-plugin'), { recursive: true })
  mkdirSync(join(src, '.claude-plugin'), { recursive: true })
  mkdirSync(join(src, 'commands'), { recursive: true })
  writeFileSync(join(mkt, '.claude-plugin', 'marketplace.json'), JSON.stringify({ name: 'fx-market', owner: { name: 'Probe' }, plugins: [{ name: 'fx-plugin', source: './plugins/fx-plugin', description: 'Fixture plugin' }] }))
  writeFileSync(join(src, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'fx-plugin', version: '1.0.0', description: 'Fixture' }))
  writeFileSync(join(src, 'commands', 'fx-cmd.md'), '---\ndescription: probe fixture\n---\nfixture\n')
  const add = await cli(ctx, p.configDir, p.project, ['plugin', 'marketplace', 'add', mkt, '--json'])
  const install = add.code === 0 ? await cli(ctx, p.configDir, p.project, ['plugin', 'install', 'fx-plugin@fx-market', '--json']) : undefined
  const table = join(p.configDir, 'plugins', 'installed_plugins.json')
  const installPathOf = (): string | undefined => {
    if (!existsSync(table)) return undefined
    const raw = (JSON.parse(readFileSync(table, 'utf8')) as { plugins?: Record<string, unknown> }).plugins?.['fx-plugin@fx-market']
    const entry = (Array.isArray(raw) ? raw[0] : raw) as { installPath?: string } | undefined
    return entry?.installPath
  }
  const installPath = installPathOf()
  if (!install || install.code !== 0 || !installPath) return report('FAIL', 'Q4', `the fixture plugin could not be installed before the move (marketplace add exit ${add.code}, install exit ${install?.code ?? 'not run'}); nothing was measured`)
  if (!installPath.startsWith(p.configDir + sep)) return report('FAIL', 'Q4', 'installed_plugins.json does not hold a path below the config dir as given, so the link would not be exercised')
  const hasCmd = (t: Turn): boolean => t.commands.some((c) => /fx-cmd/.test(c))
  const beforeTurn = await runTurn(ctx, { configDir: p.configDir, cwd: p.project, prompt: 'hello', plugins: [installPath] })
  moveAndLink(p.oldDir, p.newDir)
  const recorded = installPathOf() // read through the link
  const afterTurn = await runTurn(ctx, { configDir: p.configDir, cwd: p.project, prompt: 'hello', plugins: [recorded ?? installPath] })
  if (!hasCmd(beforeTurn)) return report('FAIL', 'Q4', `the plugin's command is not in the init message even before the move (turn: ${beforeTurn.error ?? 'ok'}); nothing was measured`)
  if (!hasCmd(afterTurn)) return report('FAIL', 'Q4', `the plugin's command is gone after the move (turn: ${afterTurn.error ?? 'ok'}; installPath ${recorded === installPath ? 'unchanged' : 'changed'})`)
  report('PASS', 'Q4', `the plugin's command is in the init message before and after the move; installed_plugins.json still names ${scrub(installPath, ctx.root).replace(/^<scratch>\//, '')} and is read through the link`)
}

// ---------------------------------------------------------------------------------------------------------------- Q5
/** Starts a watch, waits until it is surely armed, runs `trigger`, and answers the milliseconds until the first event, or undefined after 5 s. */
async function firstEvent(target: string, opts: { recursive: boolean }, trigger: () => void): Promise<number | undefined> {
  let at: number | undefined
  let started = 0
  const watcher = watch(target, { recursive: opts.recursive, persistent: false }, () => {
    if (at === undefined && started > 0) at = Date.now() - started
  })
  try {
    await sleep(500)
    started = Date.now()
    trigger()
    for (let waited = 0; waited < 5000 && at === undefined; waited += 50) await sleep(50)
  } finally {
    watcher.close()
  }
  return at
}
async function q5(ctx: Ctx, label = 'Q5', mutate = false): Promise<void> {
  const p = place(ctx, label.toLowerCase().replace('.', '-'))
  const slug = join('projects', '-probe-project')
  const projectsOf = (cfg: string): string => join(cfg, 'projects')
  const fileOf = (cfg: string): string => join(cfg, slug, 'session.jsonl')
  mkdirSync(dirname(fileOf(p.configDir)), { recursive: true })
  writeFileSync(fileOf(p.configDir), '{"n":1}\n')
  // Control: an ordinary folder, no link. Without it a missing event could be the machine's, not the link's.
  const ordinary = join(p.base, '..', 'ordinary')
  mkdirSync(join(ordinary, 'projects', 'x'), { recursive: true })
  writeFileSync(join(ordinary, 'projects', 'x', 'session.jsonl'), '{"n":1}\n')
  const control = await firstEvent(join(ordinary, 'projects'), { recursive: process.platform !== 'linux' }, () => appendFileSync(join(ordinary, 'projects', 'x', 'session.jsonl'), '{"n":2}\n'))
  moveAndLink(p.oldDir, p.newDir)
  if (!isLink(p.oldDir)) return report('FAIL', label, 'the link was not made')
  // The archive copy's watch: `fs.watch(<configDir>/projects, { recursive: true })`; the append arrives through the link spelling.
  const dirEvent = await firstEvent(projectsOf(p.configDir), { recursive: true }, () => { if (!mutate) appendFileSync(fileOf(p.configDir), '{"n":2}\n') })
  // The files watcher's watch of one file through the link, the append by the real path of the new folder.
  const fileEvent = await firstEvent(fileOf(p.configDir), { recursive: false }, () => appendFileSync(fileOf(p.configDirNew), '{"n":3}\n'))
  const ms = (v: number | undefined): string => (v === undefined ? 'no event in 5 s' : `${v} ms`)
  const detail = `control without a link: ${ms(control)}; recursive watch of projects through the link: ${ms(dirEvent)}; watch of one file through the link, append by the real path: ${ms(fileEvent)}`
  if (control === undefined) return report('FAIL', label, `the control without a link got no event either, so nothing was measured: ${detail}`)
  if (dirEvent === undefined || fileEvent === undefined) return report('FAIL', label, detail)
  report('PASS', label, detail)
}

// ---------------------------------------------------------------------------------------------------------------- Q6
function q6(): void {
  report('INFO', 'Q6', 'not run. GitHub documents that after a repository is renamed, links to the old name redirect (web, git clone/fetch/push and the REST API answer with a redirect); read from GitHub\'s page "Renaming a repository", not fetched by this probe. Whether `gh release download` and `gh api` follow it for this repository is proved live by M4.')
}

// ---------------------------------------------------------------------------------------------------------------- Q7
const ELECTRON_MAIN = `
const { app, BrowserWindow, session } = require('electron')
app.setName(process.env.PROBE_NAME)
app.dock && app.dock.hide()
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false })
  await w.loadFile(process.env.PROBE_PAGE)
  if (process.env.PROBE_MODE === 'write') await w.webContents.executeJavaScript('localStorage.setItem("dozer.probe", ' + JSON.stringify(process.env.PROBE_VALUE) + ')')
  const v = await w.webContents.executeJavaScript('localStorage.getItem("dozer.probe")')
  await session.defaultSession.flushStorageData()
  console.log('PROBE-RESULT ' + JSON.stringify(v))
  app.quit()
})
`
function electronRun(ctx: Ctx, dir: string, name: string, userData: string, mode: 'write' | 'read', value: string): Promise<{ value: string | null | undefined; error?: string }> {
  const electron = createRequire(join(process.cwd(), 'package.json'))('electron') as string
  return new Promise((done) => {
    execFile(
      electron,
      ['--use-mock-keychain', `--user-data-dir=${userData}`, join(dir, 'main.cjs')],
      { env: { HOME: ctx.home, PATH: '/usr/bin:/bin', TMPDIR: join(ctx.root, 'tmp'), PROBE_NAME: name, PROBE_PAGE: join(dir, 'page.html'), PROBE_MODE: mode, PROBE_VALUE: value }, cwd: dir, timeout: 60_000 },
      (error, stdout) => {
        const m = /PROBE-RESULT (.*)/.exec(String(stdout))
        if (!m) return done({ value: undefined, error: error ? `electron ended with ${String(error.message).slice(0, 120)}` : 'no result line' })
        done({ value: JSON.parse(m[1] as string) as string | null })
      }
    )
  })
}
async function q7(ctx: Ctx): Promise<void> {
  const dir = join(ctx.root, 'q7')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'main.cjs'), ELECTRON_MAIN)
  writeFileSync(join(dir, 'page.html'), '<!doctype html><title>probe</title><p>probe</p>')
  const value = `v-${randomBytes(4).toString('hex')}`
  const a = join(dir, 'user-data-A')
  const b = join(dir, 'user-data-B')
  const c = join(dir, 'user-data-C')
  const wrote = await electronRun(ctx, dir, 'ProbeA', a, 'write', value)
  if (wrote.value !== value) return report('FAIL', 'Q7', `app A could not write and read its own key (${wrote.error ?? JSON.stringify(wrote.value)}); nothing was measured`)
  const storage = join(a, 'Local Storage')
  if (!existsSync(storage)) return report('FAIL', 'Q7', 'app A has no `Local Storage` folder after it quit; nothing was measured')
  // The copy of copyLayout (190c): `Local Storage` only, before the new app starts, and only when the target has none.
  mkdirSync(b, { recursive: true })
  cpSync(storage, join(b, 'Local Storage'), { recursive: true, errorOnExist: true, force: false })
  const readB = await electronRun(ctx, dir, 'ProbeB', b, 'read', '')
  const readC = await electronRun(ctx, dir, 'ProbeC', c, 'read', '')
  const detail = `A (name ProbeA) wrote the key; B (name ProbeB, copied \`Local Storage\`) read ${readB.value === value ? 'the same value' : JSON.stringify(readB.value === undefined ? readB.error : readB.value)}; C (name ProbeC, no copy) read ${JSON.stringify(readC.value === undefined ? readC.error : readC.value)}`
  if (readC.value !== null) return report('FAIL', 'Q7', `the control without the copy did not read null, so nothing was measured: ${detail}`)
  if (readB.value !== value) return report('FAIL', 'Q7', detail)
  report('PASS', 'Q7', detail)
}

// ---------------------------------------------------------------------------------------------------------------- live
async function live(scratch: string): Promise<number> {
  if (process.platform !== 'darwin') return refuse('--live-login is for macOS: the keychain')
  refuseInSession()
  const root = checkScratchPath(scratch)
  if (resolve(scratch) !== root) return refuse(`the scratch path as given is not its resolved path (${root}); the CLI names its keychain item after the literal config dir, so use the resolved spelling (/private/tmp, not /tmp)`)
  const oldDir = join(root, 'old', '.claunes')
  const newDir = join(root, 'old', '.dozer')
  const configDir = join(oldDir, 'accounts', 'Test-probe', 'claude')
  if (!existsSync(configDir) || isLink(oldDir) || existsSync(newDir)) return refuse(`needs ${configDir} (a real folder, with a Test-* login made under exactly this path) and no ${newDir}`)
  const bin = join(process.cwd(), 'node_modules/@anthropic-ai', `claude-agent-sdk-${process.platform}-${process.arch}`, 'claude')
  if (!existsSync(bin)) return refuse(`bundled claude not found at ${bin}; run from the repo root`)
  // The real HOME and PATH: the login is in the keychain. No turn is sent; the lookup of the account is local to the logged-in `claude`.
  const who = async (): Promise<string | undefined> => {
    const q = query({ prompt: neverPrompt(), options: { cwd: join(root, 'old'), pathToClaudeCodeExecutable: bin, env: buildSessionEnv({ base: process.env, configDir }), settingSources: [] } })
    try {
      const timeout = <T>(pr: Promise<T>): Promise<T> => Promise.race([pr, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout after 60 s')), 60_000))])
      await timeout(q.initializationResult())
      const info = await timeout(q.accountInfo())
      return info.email || info.subscriptionType ? `${short(info.email)}/${short(info.organization)}/${info.subscriptionType ?? '?'}` : undefined
    } catch {
      return undefined
    } finally {
      q.close()
    }
  }
  const before = await who()
  if (before === undefined) {
    console.log(`INFO  Q1  no login found under ${scrub(configDir, root)}: log in first (the claude auth login line of the header), then run this again`)
    return 2
  }
  moveAndLink(oldDir, newDir)
  const after = await who()
  if (after === undefined) report('FAIL', 'Q1', 'live: the login that was there before the move is not found through the link: the keychain item is NOT found by the string as given')
  else if (after !== before) report('FAIL', 'Q1', `live: a different login after the move (${before} before, ${after} after)`)
  else report('PASS', 'Q1', `live: the same login (${before}) before and after the move, found through the link with the real keychain`)
  console.log(`clean-up (by you, nothing was deleted): the scratch folder ${root} may go to the Trash; in Keychain Access delete the item "${serviceOf(configDir)}"; the item "Claude Code-credentials" without a suffix is the real login and must stay`)
  console.log(`RESULT Q1=${failed ? 'FAIL' : 'PASS'}`)
  return failed ? 1 : 0
}

// ---------------------------------------------------------------------------------------------------------------- main
async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2))
  if (args.live) return live(args.scratch)
  if (process.platform !== 'darwin' && process.platform !== 'win32') return refuse('this probe runs on macOS (Q1-Q7) and on Windows (Q8)')
  const win = process.platform === 'win32'
  const root = win ? checkScratchPath(args.scratch) : makeFixture(args.scratch).root
  if (win) {
    checkFixtureRoot(args.scratch)
    for (const d of ['home', 'tmp']) mkdirSync(join(root, d), { recursive: true })
  }
  if (/['":\n\r]/.test(root.replace(/^[A-Za-z]:/, ''))) return refuse(`${root} holds a quote, a colon or a line break`)
  const bin = join(process.cwd(), 'node_modules/@anthropic-ai', `claude-agent-sdk-${process.platform}-${process.arch}`, win ? 'claude.exe' : 'claude')
  if (!existsSync(bin)) return refuse(`bundled claude not found at ${bin}; run from the repo root`)
  const ctx: Ctx = { root, home: join(root, 'home'), bin, ...(win ? {} : { stubs: join(root, 'stubs') }) }
  if (!win) writeServiceStub(ctx)
  const version = execFileSync(bin, ['--version'], { encoding: 'utf8', env: { ...childEnv(ctx, join(root, 'version-probe')) } as NodeJS.ProcessEnv }).trim()
  console.log(`probe-dozer-move; bundled CLI ${version}; scratch ${win ? root : '<scratch>'}${args.mutate ? `  [MUTATION: ${args.mutate}]` : ''}`)
  if (win) {
    await q2(ctx, 'Q8.2')
    await q5(ctx, 'Q8.5')
    report('INFO', 'Q8', 'Q1 is the macOS keychain; on Windows the login sits in <config dir>/.credentials.json and is read through the junction like any file, which needs a login to show')
  } else {
    await q1(ctx, args.mutate === 'q1')
    await q2(ctx, 'Q2', args.mutate === 'q2')
    await q3(ctx, args.mutate === 'q3')
    await q4(ctx)
    await q5(ctx, 'Q5', args.mutate === 'q5')
    q6()
    await q7(ctx)
    report('SKIP', 'Q8', 'Q8 is the junction on Windows: Gunter runs this probe there (M1b)')
  }
  // One status per question: the worst of its lines (FAIL, then PASS, then SKIP, then INFO), so a part that fails cannot hide behind another.
  const rank: Record<string, number> = { FAIL: 3, PASS: 2, SKIP: 1, INFO: 0 }
  const worst = new Map<string, string>()
  for (const l of lines) {
    const [st, q] = l.split(/\s+/) as [string, string]
    const prev = worst.get(q)
    if (prev === undefined || (rank[st] ?? 0) > (rank[prev] ?? 0)) worst.set(q, st)
  }
  console.log(`RESULT ${[...worst].map(([q, st]) => `${q}=${st}`).join(' ')}`)
  return failed ? 1 : 0
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    if (error instanceof Refusal || (error instanceof Error && /^refusing /.test(error.message))) {
      console.error(error.message)
      process.exit(64)
    }
    console.error(error instanceof Error ? error.message : String(error))
    process.exit(1)
  }
)

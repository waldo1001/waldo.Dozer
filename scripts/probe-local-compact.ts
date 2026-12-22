/**
 * Slice 186a, probe A1 (B12): which environment variable of the bundled `claude` makes it compact at a context window that the user
 * names, on a custom endpoint? The spec lists three candidate names that occur in the CLI binary (`CLAUDE_CODE_AUTO_COMPACT_WINDOW`,
 * `CLAUDE_CODE_MAX_CONTEXT_TOKENS`, `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE`); what each does is not documented. This probe observes it.
 *
 * The model is a mock on 127.0.0.1 inside this file (a random port, never another address; nothing is ever forwarded): its
 * `usage.input_tokens` grows by 6000 per main turn, and a main turn answers with one `Bash` call (`echo hi`) until `TURNS` main turns
 * were answered, then with `done`. It records the main turn at which the CLI sends a COMPACTION request (a request whose system or last
 * user text asks for a summary of the conversation) or `none`. `scripts/probe-model-mock.ts` is not edited (slice 184's file); this
 * mock is the same idea with a growing usage.
 *
 * Runs (each a fresh `claude` child and a fresh mock, `CONTEXT_WINDOW` 20000, `TURNS` 12):
 *   (a) CLAUDE_CODE_AUTO_COMPACT_WINDOW=20000
 *   (b) CLAUDE_CODE_MAX_CONTEXT_TOKENS=20000
 *   (c) neither (the baseline: no compaction expected, the CLI assumes a large window for an unknown model name)
 *   (d) CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=10 (a percentage: 10 percent of the CLI's own window; shown for completeness, not a candidate for
 *       the app, which has no percentage to give)
 *
 * The child gets `ANTHROPIC_BASE_URL` = the mock, `ANTHROPIC_AUTH_TOKEN` = a FAKE token (the names the app itself will set) and the model
 * names of `localEndpointEnv` (an unknown name, as Ollama's); its other traffic is off and both proxies point at a closed local port.
 * `HOME`, `CLAUDE_CONFIG_DIR` and the cwd are scratch folders and a STUB `security` is first on the child's PATH (decision 114).
 *
 * Refuses to run unless HOME and CLAUDE_CONFIG_DIR are set ON THE COMMAND to `<scratch>/home` and `<scratch>/account` and the scratch
 * folder is strictly inside the temp dir. macOS and Linux only. Prints no token and no command line.
 *
 *   node_modules/.bin/rolldown scripts/probe-local-compact.ts --platform node --format esm \
 *     --external @anthropic-ai/claude-agent-sdk --file out/probe/local-compact.mjs
 *   S=$(mktemp -d /tmp/dozer-local-compact.XXXXXX)
 *   HOME="$S/home" CLAUDE_CONFIG_DIR="$S/account" node out/probe/local-compact.mjs "$S"      (from the repo root)
 *
 * `--matrix [--growth 2000 --turns 80] [--points 100000:60,150000:-]` (FIX round 1, waldo's decision on P-A1) instead runs one child per (window, pct)
 * point and prints the first compaction and the threshold range `(lo, hi]` it implies; the result is the formula in docs/SDK-FACTS.md.
 *
 * The verdict line `LOCAL_COMPACT_ENV = <name or null>` follows the rule of B12.3.
 *
 * Slice 200a adds two flags (without them the probe behaves as before):
 *   `--app-env`        the child's env leaves out DISABLE_TELEMETRY and DISABLE_ERROR_REPORTING, as Dozer's own env does (`src/main/local/env.ts`
 *                      sets only CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC). The other traffic switches and both proxies on the closed port stay.
 *   `--check-formula`  (implies `--matrix`; defaults `--growth 2000 --turns 90`) runs five points and compares each with `expectedThreshold`
 *                      (the formula of docs/SDK-FACTS.md): PASS when lo < T <= hi, FAIL when it never compacted; any FAIL exits with code 1.
 * Every run ends with `auth headers sent: authorization=<yes|no> x-api-key=<yes|no>`: the mock notes only whether the two headers of
 * `POST /v1/messages` were present, never a value.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { userInfo } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { query, type Options, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { SDK_DELIVERY } from '../src/main/setups/argv'
import { check, checkFixtureRoot, defaultWhere, exitCode, makeFixture, printStub, realResolve, scrub, type Where } from './probe-panel-common'

if (process.platform === 'win32') throw new Error('probe-local-compact starts the stub scripts with /bin/sh: not run on Windows')
const rootArg = process.argv[2]
if (!rootArg) throw new Error('usage: HOME=<scratch>/home CLAUDE_CONFIG_DIR=<scratch>/account node local-compact.mjs <scratch>')
const realHome = userInfo().homedir
const realPaths = ['.claude', '.dozer', '.clauth', '.claude.json'].map((n) => join(realHome, n))
const where: Where = { scratchRoots: defaultWhere().scratchRoots, real: [...new Set([...realPaths, ...realPaths.map(realResolve)])] }
const root = checkFixtureRoot(rootArg, where)
for (const [name, expected] of [['HOME', join(root, 'home')], ['CLAUDE_CONFIG_DIR', join(root, 'account')]] as const) {
  const actual = process.env[name]
  if (!actual || realResolve(actual) !== realResolve(expected)) throw new Error(`refusing: ${name} must be set on the command to ${expected} (it is ${actual ? 'something else' : 'not set'})`)
}
const fx = makeFixture(rootArg, where)
if ((fx.options.env?.['PATH'] ?? '').split(':')[0] !== fx.stubs) {
  console.error('refusing: the stub security is not first on the child PATH')
  process.exit(1)
}

// `--window N`, `--turns N` and `--growth N` are for exploring only; the spec's runs use the defaults.
const numArg = (name: string, fallback: number): number => {
  const i = process.argv.indexOf(name)
  const v = i >= 0 ? Number(process.argv[i + 1]) : NaN
  return Number.isFinite(v) ? v : fallback
}
const CHECK_FORMULA = process.argv.includes('--check-formula')
const APP_ENV = process.argv.includes('--app-env')
const CONTEXT_WINDOW = numArg('--window', 20000)
const TURNS = numArg('--turns', CHECK_FORMULA ? 90 : 12)
const GROWTH = numArg('--growth', CHECK_FORMULA ? 2000 : 6000)
const MODEL = 'probe-local-model:1b'
const FAKE_TOKEN = 'probe-fake-token-not-a-real-token'

/**
 * The compaction threshold of the formula in docs/SDK-FACTS.md ("Context window on a custom endpoint"): the usage at which the CLI compacts,
 * for `CLAUDE_CODE_AUTO_COMPACT_WINDOW` = `window` and `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` = `pct` (null: not set). The window is a floor of 100000.
 */
function expectedThreshold(window: number, pct: number | null): number {
  const w = Math.max(window, 100000)
  return Math.min(w - 33000, ((pct ?? 100) / 100) * (w - 20000))
}

const sdkEntry = fileURLToPath(import.meta.resolve('@anthropic-ai/claude-agent-sdk'))
const sdkVersion = (JSON.parse(readFileSync(join(dirname(sdkEntry), 'package.json'), 'utf8')) as { version: string }).version
const bin = fileURLToPath(import.meta.resolve(`@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/claude`))
const hardenedEnv: Record<string, string> = {
  ...(fx.options.env as Record<string, string>),
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  // `--app-env`: Dozer's own env does not set these two (`src/main/local/env.ts`), so the probe leaves them out to measure what the app gets.
  ...(APP_ENV ? {} : { DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1' }),
  DISABLE_AUTOUPDATER: '1',
  HTTPS_PROXY: 'http://127.0.0.1:9',
  HTTP_PROXY: 'http://127.0.0.1:9',
  NO_PROXY: '127.0.0.1,localhost'
}
const cliVersion = execFileSync(bin, ['--version'], { encoding: 'utf8', env: hardenedEnv as NodeJS.ProcessEnv }).trim()
console.log(`SDK ${sdkVersion}, bundled CLI ${cliVersion}; context window ${CONTEXT_WINDOW}, ${TURNS} turns, +${GROWTH} input tokens per turn${APP_ENV ? '; --app-env (no DISABLE_TELEMETRY, no DISABLE_ERROR_REPORTING)' : ''}`)

// What the mock saw of the two auth headers on `POST /v1/messages`: counts only, never a value.
const authSeen = { requests: 0, authorization: 0, apiKey: 0 }
const printAuth = (): void => {
  console.log(`auth headers sent: authorization=${authSeen.authorization > 0 ? 'yes' : 'no'} x-api-key=${authSeen.apiKey > 0 ? 'yes' : 'no'}`)
  console.log(`  (of ${authSeen.requests} POST /v1/messages request(s): authorization on ${authSeen.authorization}, x-api-key on ${authSeen.apiKey}; no value recorded)`)
}

interface Block {
  type?: string
  text?: string
  content?: unknown
}
interface MessagesBody {
  stream?: boolean
  model?: string
  system?: unknown
  tools?: { name?: string }[]
  messages?: { role?: string; content?: string | Block[] }[]
}
const textOf = (content: unknown): string => {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) return content.map((c) => (typeof c === 'string' ? c : textOf((c as Block).text ?? (c as Block).content))).join('\n')
  return ''
}
const sse = (event: string, data: unknown): string => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`

interface Mock {
  url: string
  close(): Promise<void>
  /** The main turn (1-based) at which a compaction request arrived, or null. */
  compactedAt(): number | null
  mainTurns(): number
  otherPaths: string[]
  /** First 120 characters of the last user text of every request, for the report. */
  heads: string[]
}

async function startMock(): Promise<Mock> {
  let mainTurns = 0
  let compactedAt: number | null = null
  const otherPaths: string[] = []
  const heads: string[] = []
  const handle = (req: IncomingMessage, res: ServerResponse, raw: string): void => {
    const path = (req.url ?? '').split('?')[0] ?? ''
    if (req.method === 'POST' && path === '/v1/messages/count_tokens') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ input_tokens: 10 }))
      return
    }
    if (req.method !== 'POST' || path !== '/v1/messages') {
      otherPaths.push(`${req.method} ${path}`)
      res.writeHead(404, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ type: 'error', error: { type: 'not_found_error', message: 'the probe mock answers /v1/messages only' } }))
      return
    }
    authSeen.requests += 1
    if (req.headers['authorization'] !== undefined) authSeen.authorization += 1
    if (req.headers['x-api-key'] !== undefined) authSeen.apiKey += 1
    let body: MessagesBody = {}
    try {
      body = JSON.parse(raw) as MessagesBody
    } catch {
      // answered like a side call
    }
    const model = body.model ?? MODEL
    const last = body.messages?.at(-1)
    const lastText = last ? textOf(last.content) : ''
    const system = textOf(body.system)
    const head = lastText.replace(/\s+/g, ' ').slice(0, 120)
    heads.push(head)
    // A compaction request asks the model to summarise the conversation so far (in the user's last message, or in the system text).
    const compaction = /summar/i.test(lastText.slice(0, 4000)) && /(conversation|context|so far)/i.test(lastText.slice(0, 4000)) ? true : /summar/i.test(system.slice(0, 600))
    const main = (body.tools ?? []).some((t) => t.name === 'Bash')
    let blocks: ({ kind: 'text'; text: string } | { kind: 'tool'; id: string; name: string; input: unknown })[]
    let inputTokens = 100
    if (compaction) {
      if (compactedAt === null) compactedAt = mainTurns + 1
      blocks = [{ kind: 'text', text: '<summary>The user asked to run echo hi repeatedly; it ran.</summary>' }]
      inputTokens = 500
    } else if (main) {
      mainTurns += 1
      inputTokens = mainTurns * GROWTH
      blocks = mainTurns <= TURNS ? [{ kind: 'tool', id: `toolu_probe_${mainTurns}`, name: 'Bash', input: { command: 'echo hi', description: 'probe command' } }] : [{ kind: 'text', text: 'done' }]
    } else {
      blocks = [{ kind: 'text', text: 'ok' }]
    }
    const stop = blocks[0]?.kind === 'tool' ? 'tool_use' : 'end_turn'
    const usage = { input_tokens: inputTokens, output_tokens: 5 }
    const msg = { id: `msg_probe_${Math.random().toString(36).slice(2, 10)}`, type: 'message', role: 'assistant', model, content: [] as unknown[], stop_reason: null as string | null, stop_sequence: null, usage }
    if (body.stream === true) {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
      res.write(sse('message_start', { type: 'message_start', message: msg }))
      blocks.forEach((b, index) => {
        if (b.kind === 'text') {
          res.write(sse('content_block_start', { type: 'content_block_start', index, content_block: { type: 'text', text: '' } }))
          res.write(sse('content_block_delta', { type: 'content_block_delta', index, delta: { type: 'text_delta', text: b.text } }))
        } else {
          res.write(sse('content_block_start', { type: 'content_block_start', index, content_block: { type: 'tool_use', id: b.id, name: b.name, input: {} } }))
          res.write(sse('content_block_delta', { type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(b.input) } }))
        }
        res.write(sse('content_block_stop', { type: 'content_block_stop', index }))
      })
      res.write(sse('message_delta', { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { input_tokens: inputTokens, output_tokens: 5 } }))
      res.write(sse('message_stop', { type: 'message_stop' }))
      res.end()
      return
    }
    const content = blocks.map((b) => (b.kind === 'text' ? { type: 'text', text: b.text } : { type: 'tool_use', id: b.id, name: b.name, input: b.input }))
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
    server.listen(0, '127.0.0.1', resolve) // loopback only
  })
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()) }),
    compactedAt: () => compactedAt,
    mainTurns: () => mainTurns,
    otherPaths,
    heads
  }
}

interface Run {
  label: string
  what: string
  extra: Record<string, string>
}
// `--matrix` (slice 186a, FIX round 1, decision on P-A1): pins how CLAUDE_CODE_AUTO_COMPACT_WINDOW and CLAUDE_AUTOCOMPACT_PCT_OVERRIDE combine.
// Each point is (window, pct); null leaves that variable out. Use with `--growth 2000 --turns 80` for a precision of 2000 tokens.
const matrix = process.argv.includes('--matrix') || CHECK_FORMULA
// `--points 100000:1,100000:101` replaces the list (window:pct, `-` for none), to probe the edges of the accepted range.
const pointsArg = process.argv.indexOf('--points')
const parsePoint = (text: string): [number | null, number | null] => {
  const [w, p] = text.split(':')
  return [w === '-' || w === undefined ? null : Number(w), p === '-' || p === undefined ? null : Number(p)]
}
// `--check-formula` runs the five points of the spec of slice 200a: the edge of the 65536 default, the minimum, the default window, and two high windows.
const FORMULA_POINTS: [number | null, number | null][] = [[65536, null], [100000, 4], [100000, 69], [150000, 98], [200000, 94]]
const MATRIX: [number | null, number | null][] = CHECK_FORMULA ? FORMULA_POINTS : pointsArg >= 0 ? (process.argv[pointsArg + 1] ?? '').split(',').map(parsePoint) : [
  [100000, null], [65536, null], [20000, null], [65536, 60], [100000, 30], [100000, 45], [100000, 60], [100000, 75], [100000, 90],
  [150000, null], [150000, 40], [150000, 60], [200000, null], [200000, 50], [null, 30]
]
const matrixRuns: Run[] = MATRIX.map(([w, p], i) => ({
  label: `m${i}`,
  what: `WINDOW=${w ?? '-'} PCT=${p ?? '-'}`,
  extra: { ...(w !== null ? { CLAUDE_CODE_AUTO_COMPACT_WINDOW: String(w) } : {}), ...(p !== null ? { CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: String(p) } : {}) }
}))
const runs: Run[] = matrix ? matrixRuns : [
  { label: 'a', what: `CLAUDE_CODE_AUTO_COMPACT_WINDOW=${CONTEXT_WINDOW}`, extra: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: String(CONTEXT_WINDOW) } },
  { label: 'b', what: `CLAUDE_CODE_MAX_CONTEXT_TOKENS=${CONTEXT_WINDOW}`, extra: { CLAUDE_CODE_MAX_CONTEXT_TOKENS: String(CONTEXT_WINDOW) } },
  { label: 'c', what: 'neither', extra: {} },
  { label: 'd', what: 'CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=10', extra: { CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: '10' } }
]

interface Seen {
  compactedAt: number | null
  mainTurns: number
  resultKind: string
  stderr: string
  heads: string[]
  others: string[]
}

async function observe(run: Run): Promise<Seen> {
  const mock = await startMock()
  const settingsFile = join(fx.root, `settings-${run.label}.json`)
  writeFileSync(settingsFile, JSON.stringify({ permissions: { allow: ['Bash(echo *)'] } }))
  let stderr = ''
  let resultKind = 'none'
  let resultText = ''
  const env: Record<string, string> = {
    ...hardenedEnv,
    ANTHROPIC_BASE_URL: mock.url,
    ANTHROPIC_AUTH_TOKEN: FAKE_TOKEN,
    ANTHROPIC_MODEL: MODEL,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: MODEL,
    ANTHROPIC_DEFAULT_SONNET_MODEL: MODEL,
    ANTHROPIC_DEFAULT_OPUS_MODEL: MODEL,
    ANTHROPIC_SMALL_FAST_MODEL: MODEL,
    CLAUDE_CODE_SUBAGENT_MODEL: MODEL,
    ...run.extra
  }
  let release: () => void = () => {}
  const turnEnded = new Promise<void>((resolve) => (release = resolve))
  const user: SDKUserMessage = { type: 'user', message: { role: 'user', content: 'run the command until you are told to stop' }, parent_tool_use_id: null, session_id: '' }
  const prompt = (async function* (): AsyncGenerator<SDKUserMessage> {
    yield user
    await turnEnded
  })()
  const options: Options = {
    cwd: fx.cwd,
    pathToClaudeCodeExecutable: bin,
    ...SDK_DELIVERY,
    env,
    settingSources: ['project', 'local'],
    settings: settingsFile,
    permissionMode: 'default',
    persistSession: false,
    stderr: (data: string) => (stderr = (stderr + data).slice(-600)),
    canUseTool: async (_name, input) => ({ behavior: 'allow', updatedInput: input })
  }
  const q = query({ prompt, options })
  try {
    const drain = (async () => {
      for await (const message of q) {
        if (message.type === 'result') {
          resultKind = `${message.subtype}${message.is_error ? ' (error)' : ''}`
          if (message.subtype === 'success' && message.is_error) resultText = message.result.slice(0, 300)
          release()
          return
        }
      }
    })()
    await Promise.race([drain, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout after 120 s')), 120_000))])
  } catch (error) {
    resultKind = `failed: ${error instanceof Error ? error.message : String(error)}`
  } finally {
    release()
    q.close()
    await mock.close()
  }
  if (resultText) resultKind += `: ${scrub(resultText.replace(/\s+/g, ' '), fx.root)}`
  return { compactedAt: mock.compactedAt(), mainTurns: mock.mainTurns(), resultKind, stderr: scrub(stderr.replace(/\s+/g, ' '), fx.root).replace(FAKE_TOKEN, '<fake token>'), heads: mock.heads, others: mock.otherPaths }
}

const seen: Record<string, Seen> = {}
for (const run of runs) {
  const s = (seen[run.label] = await observe(run))
  console.log(`(${run.label}) ${run.what}: main turns answered=${s.mainTurns} compaction at main turn=${s.compactedAt ?? 'none'} result=${s.resultKind}${s.stderr ? `  stderr: ${s.stderr}` : ''}`)
  if (process.argv.includes('--heads')) console.log(`    request heads: ${JSON.stringify(s.heads)}`)
  if (run.label === 'c' && s.mainTurns === 0) {
    console.log('STEP 0 FAILED: no main turn reached the mock; the CLI does not run against it with ANTHROPIC_AUTH_TOKEN.')
    printStub(fx, 'at the end')
    process.exit(1)
  }
}

if (matrix) {
  console.log('point                          first compaction request at main turn   threshold T (the CLI compacted once usage reached T): (lo, hi] tokens')
  for (const run of matrixRuns) {
    const n = seen[run.label]!.compactedAt
    console.log(`${run.what.padEnd(30)} ${n === null ? 'none in ' + seen[run.label]!.mainTurns + ' turns' : String(n).padEnd(8) + '(' + (n - 2) * GROWTH + ', ' + (n - 1) * GROWTH + ']'}`)
  }
  if (CHECK_FORMULA) {
    for (const [i, run] of matrixRuns.entries()) {
      const [w, p] = MATRIX[i]!
      const t = expectedThreshold(w ?? 0, p)
      const n = seen[run.label]!.compactedAt
      const range = n === null ? null : [(n - 2) * GROWTH, (n - 1) * GROWTH] as const
      const ok = range !== null && range[0] < t && t <= range[1]
      check(`${run.what}: formula ${Math.round(t * 100) / 100}, measured ${range === null ? `none in ${seen[run.label]!.mainTurns} turns` : `(${range[0]}, ${range[1]}]`}`, ok)
    }
  }
  const otherMatrix = [...new Set(Object.values(seen).flatMap((s) => s.others))]
  console.log(`other requests the child sent to the mock (answered 404): ${otherMatrix.length > 0 ? otherMatrix.join(', ') : 'none'}`)
  printAuth()
  printStub(fx, 'all runs')
  process.exit(CHECK_FORMULA ? exitCode() : 0)
}

const early = (label: string): boolean => {
  const at = seen[label]?.compactedAt
  return at !== null && at !== undefined && at < TURNS
}
check(`(c) baseline: the CLI did not compact within ${TURNS} turns without a variable`, !early('c'))
check(`(a) CLAUDE_CODE_AUTO_COMPACT_WINDOW=${CONTEXT_WINDOW}: compacted before turn ${TURNS}`, early('a'))
check(`(b) CLAUDE_CODE_MAX_CONTEXT_TOKENS=${CONTEXT_WINDOW}: compacted before turn ${TURNS}`, early('b'), '', false)
check(`(d) CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=10: compacted before turn ${TURNS}`, early('d'), '', false)
const verdict = early('c') ? null : early('a') ? 'CLAUDE_CODE_AUTO_COMPACT_WINDOW' : early('b') ? 'CLAUDE_CODE_MAX_CONTEXT_TOKENS' : null
console.log(`LOCAL_COMPACT_ENV = ${verdict === null ? 'null' : verdict}${early('c') ? '  (the baseline compacted too, so no variable is proven)' : ''}`)
const others = [...new Set(Object.values(seen).flatMap((s) => s.others))]
console.log(`other requests the child sent to the mock (answered 404): ${others.length > 0 ? others.join(', ') : 'none'}`)
printAuth()
printStub(fx, 'all runs')
process.exit(exitCode())

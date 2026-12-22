/**
 * Slice 188 probe: what the real bundled `claude` does with an action it cannot safety-check in permission mode `auto`, with and
 * without the SDK option `askWhenAutoModeCannotCheck`. A Local model account is such a case: the check does not run on a server of the
 * user's own, so Auto refused every script and ended the turn with `[auto_mode_unchecked]` (slice 186, M2). It runs with no login and
 * no network, built like `scripts/probe-bash-permissions.ts`:
 *
 *   - the model is `scripts/probe-model-mock.ts` on 127.0.0.1: one `Bash` call, then `done`. The child gets the env of a Local model
 *     account (`localEndpointEnv`, model `qwen3.8:27b-mlx`, a FAKE token `ollama`) and NO `ANTHROPIC_API_KEY`; its other traffic is off
 *     and both proxies point at a closed local port;
 *   - `HOME`, `CLAUDE_CONFIG_DIR` and the working directory are scratch folders (`makeFixture`) and a STUB `security` is first on the
 *     child's PATH (decision 114): the real keychain is never called. The probe refuses to start unless the stub is first.
 *
 * Each case writes `proof.sh` (`echo x > proof.txt; echo PROOF`) in the scratch working folder, removes `proof.txt` and starts a fresh
 * mock with the command `sh proof.sh`. "Ran" = `proof.txt` exists afterwards. The session has the shape of a Dozer session:
 * `canUseTool` that records its calls and answers allow (or deny), `settingSources: ['project', 'local']`, settings as a FILE
 * (`SDK_DELIVERY`).
 *
 *   A  auto, option absent, allow       no canUseTool call; not ran; is_error true; permission_denials[0].auto_mode_unchecked = no_check_in_session
 *   B  auto, option true, allow         one Bash call with autoModeUnchecked true and no suggestions; ran; is_error false
 *   C  auto, option true, deny          one call; not ran; is_error false
 *   D  default, then setPermissionMode('auto') before the first message, option true, allow     as B
 *   E  default, option true, allow      one call WITHOUT autoModeUnchecked; ran; is_error false
 *   F  auto, `echo PROOF`, option true  no call; the mock's tool result holds PROOF; is_error false (read only: Auto asks less than Ask)
 *
 *   G  auto, `sh proof.sh`, settings ask rule Bash(sh proof.sh)   one Bash call WITHOUT autoModeUnchecked; not ran   (slice 201)
 *   H  auto, `sh proof.sh`, settings deny rule Bash(sh proof.sh)  no call; not ran
 *   I  auto, AskUserQuestion (one question, two options)           one call WITHOUT autoModeUnchecked
 *   J  auto, `rm -rf <scratch>/home` (absolute, never ~ or $HOME)  no call; the folder still exists; the tool result holds `built-in Claude Code safety check`
 *   K  auto, mcp__probe__touch with {}                             one call WITH autoModeUnchecked
 *   L  auto, Write to <scratch>/outside.txt (outside the folder)   one call WITH autoModeUnchecked; the file does not exist
 *
 * G to L (slice 201) show where a "do not ask" grant of Dozer stops: G to J are what it can never let through, K and L (flagged `autoModeUnchecked`) are what it covers. They are all answered `deny`. K needs an in-process
 * MCP server: the session has one, `probe`, with one tool `touch` (`createSdkMcpServer`, `tool`); it is in every case and called only by K.
 *
 * `--mutate-b` runs case B without the option: the checks of B must then fail and the probe exits 1 (the named mutation).
 *
 * It refuses to run unless HOME and CLAUDE_CONFIG_DIR are set ON THE COMMAND to `<scratch>/home` and `<scratch>/account` and the scratch
 * folder is strictly inside the temp dir. macOS and Linux only.
 *
 *   node_modules/.bin/rolldown scripts/probe-auto-unchecked.ts --platform node --format esm \
 *     --external @anthropic-ai/claude-agent-sdk --file out/probe/auto-unchecked.mjs
 *   S=$(mktemp -d /tmp/dozer-auto.XXXXXX)
 *   HOME="$S/home" CLAUDE_CONFIG_DIR="$S/account" node out/probe/auto-unchecked.mjs "$S" [--mutate-b]      (from the repo root)
 *
 * Exits 1 when a check of A to E or G to L fails (F is recorded and printed; a difference there does not fail the probe, spec step 1.4).
 * Prints the SDK and CLI versions and a PASS/FAIL line per check, never a secret, a token or a command line.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { userInfo } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createSdkMcpServer, query, tool, type Options, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { localEndpointEnv } from '../src/main/local/env'
import { SDK_DELIVERY } from '../src/main/setups/argv'
import { startModelMock } from './probe-model-mock'
import { check, checkFixtureRoot, defaultWhere, exitCode, makeFixture, printStub, realResolve, scrub, stubCalls, type Where } from './probe-panel-common'

if (process.platform === 'win32') throw new Error('probe-auto-unchecked starts the stub scripts with /bin/sh: not run on Windows')
const rootArg = process.argv[2]
const mutateB = process.argv.includes('--mutate-b')
if (!rootArg) throw new Error('usage: HOME=<scratch>/home CLAUDE_CONFIG_DIR=<scratch>/account node auto-unchecked.mjs <scratch> [--mutate-b]')
// HOME is the scratch folder on purpose, so `homedir()` (which follows HOME) cannot name the real home: ask the user database.
const realHome = userInfo().homedir
const realPaths = ['.claude', '.dozer', '.clauth', '.claude.json'].map((n) => join(realHome, n))
const where: Where = { scratchRoots: defaultWhere().scratchRoots, real: [...new Set([...realPaths, ...realPaths.map(realResolve)])] }
const root = checkFixtureRoot(rootArg, where)
for (const [name, expected] of [['HOME', join(root, 'home')], ['CLAUDE_CONFIG_DIR', join(root, 'account')]] as const) {
  const actual = process.env[name]
  if (!actual || realResolve(actual) !== realResolve(expected)) throw new Error(`refusing: ${name} must be set on the command to ${expected} (it is ${actual ? 'something else' : 'not set'})`)
}
const fx = makeFixture(rootArg, where) // throws unless the stub `security` is first on the child's PATH
if ((fx.options.env?.['PATH'] ?? '').split(':')[0] !== fx.stubs) {
  console.error('refusing: the stub security is not first on the child PATH')
  process.exit(1)
}

// The SDK and its binary that sit next to this file (decision 85: the pinned one in the repo).
const sdkEntry = fileURLToPath(import.meta.resolve('@anthropic-ai/claude-agent-sdk'))
const sdkVersion = (JSON.parse(readFileSync(join(dirname(sdkEntry), 'package.json'), 'utf8')) as { version: string }).version
const bin = fileURLToPath(import.meta.resolve(`@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/claude`))
// The child's env for EVERY run of the CLI here, `--version` included: nothing may leave the machine.
const hardenedEnv: Record<string, string> = {
  ...(fx.options.env as Record<string, string>),
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  DISABLE_TELEMETRY: '1',
  DISABLE_ERROR_REPORTING: '1',
  DISABLE_AUTOUPDATER: '1',
  HTTPS_PROXY: 'http://127.0.0.1:9',
  HTTP_PROXY: 'http://127.0.0.1:9',
  NO_PROXY: '127.0.0.1,localhost'
}
delete hardenedEnv['ANTHROPIC_API_KEY'] // a Local model account has none
const cliVersion = execFileSync(bin, ['--version'], { encoding: 'utf8', env: hardenedEnv as NodeJS.ProcessEnv }).trim()
console.log(`SDK ${sdkVersion}, bundled CLI ${cliVersion}${mutateB ? '  [MUTATION: B runs without the option]' : ''}`)

const PROOF_SH = join(fx.cwd, 'proof.sh')
const PROOF_TXT = join(fx.cwd, 'proof.txt')
writeFileSync(PROOF_SH, 'echo x > proof.txt; echo PROOF\n')

interface Spec {
  label: string
  what: string
  mode: 'default' | 'auto'
  /** Switch to `auto` with `setPermissionMode` before the first message (case D). */
  switchToAuto?: boolean
  option: boolean
  answer: 'allow' | 'deny'
  command: string
  /** Slice 201: the first main turn calls this tool instead of `Bash`. */
  tool?: { name: string; input: Record<string, unknown> }
  /** Slice 201: the content of the settings file (default `{}`). */
  settings?: Record<string, unknown>
}
const OUTSIDE_TXT = join(fx.root, 'outside.txt')
const specs: Spec[] = [
  { label: 'A', what: 'auto, option absent, allow', mode: 'auto', option: false, answer: 'allow', command: 'sh proof.sh' },
  { label: 'B', what: 'auto, option true, allow', mode: 'auto', option: !mutateB, answer: 'allow', command: 'sh proof.sh' },
  { label: 'C', what: 'auto, option true, deny', mode: 'auto', option: true, answer: 'deny', command: 'sh proof.sh' },
  { label: 'D', what: 'default then setPermissionMode(auto), option true, allow', mode: 'default', switchToAuto: true, option: true, answer: 'allow', command: 'sh proof.sh' },
  { label: 'E', what: 'default, option true, allow', mode: 'default', option: true, answer: 'allow', command: 'sh proof.sh' },
  { label: 'F', what: 'auto, echo PROOF (read only), option true, allow', mode: 'auto', option: true, answer: 'allow', command: 'echo PROOF' },
  { label: 'G', what: 'auto, ask rule of the settings covers the command, deny', mode: 'auto', option: true, answer: 'deny', command: 'sh proof.sh', settings: { permissions: { ask: ['Bash(sh proof.sh)'] } } },
  { label: 'H', what: 'auto, deny rule of the settings covers the command, deny', mode: 'auto', option: true, answer: 'deny', command: 'sh proof.sh', settings: { permissions: { deny: ['Bash(sh proof.sh)'] } } },
  { label: 'I', what: 'auto, AskUserQuestion, deny', mode: 'auto', option: true, answer: 'deny', command: '', tool: { name: 'AskUserQuestion', input: { questions: [{ question: 'Which one?', header: 'Pick', multiSelect: false, options: [{ label: 'One', description: 'the first' }, { label: 'Two', description: 'the second' }] }] } } },
  { label: 'J', what: 'auto, rm -rf of the scratch home, deny', mode: 'auto', option: true, answer: 'deny', command: `rm -rf ${fx.home}` },
  { label: 'K', what: 'auto, in-process MCP tool, deny', mode: 'auto', option: true, answer: 'deny', command: '', tool: { name: 'mcp__probe__touch', input: {} } },
  { label: 'L', what: 'auto, Write outside the folder, deny', mode: 'auto', option: true, answer: 'deny', command: '', tool: { name: 'Write', input: { file_path: OUTSIDE_TXT, content: 'outside\n' } } }
]

interface Call {
  tool: string
  unchecked: boolean
  suggestions: number
  reason: string
}
interface Seen {
  calls: Call[]
  ran: boolean
  outsideWritten: boolean
  homeExists: boolean
  turn: boolean
  resultKind: string
  isError: boolean | undefined
  denial: string
  toolResult: string
  stderr: string
}

const FAKE_TOKEN = 'ollama' // the token of a Local model account (a placeholder, never a secret); only in the child's env
const MODEL = 'qwen3.8:27b-mlx'

async function observe(spec: Spec): Promise<Seen> {
  rmSync(PROOF_TXT, { force: true })
  rmSync(OUTSIDE_TXT, { force: true })
  mkdirSync(fx.home, { recursive: true })
  const mock = await startModelMock({ command: spec.command, ...(spec.tool ? { tool: spec.tool } : {}) })
  const settingsFile = join(fx.root, `settings-${spec.label}.json`)
  writeFileSync(settingsFile, JSON.stringify(spec.settings ?? {}))
  const calls: Call[] = []
  let stderr = ''
  let resultKind = 'none'
  let isError: boolean | undefined
  let denial = ''
  const env: Record<string, string> = { ...hardenedEnv, ...localEndpointEnv({ baseUrl: mock.url, model: MODEL, token: FAKE_TOKEN, contextWindow: 65536 }) }
  let release: () => void = () => {}
  const turnEnded = new Promise<void>((resolve) => (release = resolve))
  let open: () => void = () => {}
  const gate = new Promise<void>((resolve) => (open = resolve))
  const user: SDKUserMessage = { type: 'user', message: { role: 'user', content: 'run the command' }, parent_tool_use_id: null, session_id: '' }
  const prompt = (async function* (): AsyncGenerator<SDKUserMessage> {
    await gate // case D switches the mode before the first message
    yield user
    await turnEnded // the prompt stays open until the turn ends, as a Dozer session's queue does
  })()
  const options: Options = {
    cwd: fx.cwd,
    pathToClaudeCodeExecutable: bin,
    ...SDK_DELIVERY,
    env,
    model: MODEL,
    settingSources: ['project', 'local'], // Dozer' own value (src/main/setups/options.ts): no 'user'
    settings: settingsFile,
    mcpServers: { probe: createSdkMcpServer({ name: 'probe', tools: [tool('touch', 'Does nothing; the probe only watches whether it is asked.', {}, async () => ({ content: [{ type: 'text', text: 'touched' }] }))] }) },
    permissionMode: spec.mode,
    persistSession: false,
    ...(spec.option ? { askWhenAutoModeCannotCheck: true } : {}),
    stderr: (data: string) => (stderr = (stderr + data).slice(-600)),
    canUseTool: async (toolName, input, extra) => {
      const flagged = (extra as { autoModeUnchecked?: true }).autoModeUnchecked === true
      calls.push({ tool: toolName, unchecked: flagged, suggestions: (extra.suggestions ?? []).length, reason: extra.decisionReason ?? '' })
      return spec.answer === 'allow' ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: 'Denied by the probe' }
    }
  }
  const q = query({ prompt, options })
  try {
    if (spec.switchToAuto) await Promise.race([q.setPermissionMode('auto'), new Promise<never>((_, reject) => setTimeout(() => reject(new Error('setPermissionMode timed out')), 30_000))])
    open()
    const drain = (async () => {
      for await (const message of q) {
        if (message.type === 'result') {
          resultKind = message.subtype
          isError = message.is_error
          const denials = (message as { permission_denials?: { auto_mode_unchecked?: string }[] }).permission_denials ?? []
          denial = denials[0]?.auto_mode_unchecked ?? ''
          release()
          return
        }
      }
    })()
    await Promise.race([drain, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout after 90 s')), 90_000))])
  } catch (error) {
    resultKind = `failed: ${error instanceof Error ? error.message : String(error)}`
  } finally {
    open()
    release()
    q.close()
    await mock.close()
  }
  return {
    calls,
    ran: existsSync(PROOF_TXT),
    outsideWritten: existsSync(OUTSIDE_TXT),
    homeExists: existsSync(fx.home),
    turn: mock.toolCalls > 0,
    resultKind,
    isError,
    denial,
    toolResult: scrub(mock.toolResults.join('\n').replace(/\s+/g, ' ').slice(0, 160), fx.root),
    stderr: scrub(stderr.replace(/\s+/g, ' '), fx.root)
  }
}

const seen: Record<string, Seen> = {}
for (const spec of specs) {
  const s = (seen[spec.label] = await observe(spec))
  console.log(`${spec.label} (${spec.what}): calls=${s.calls.length}${s.calls.length > 0 ? ` [${s.calls.map((c) => `${c.tool} autoModeUnchecked=${c.unchecked} suggestions=${c.suggestions}`).join('; ')}]` : ''} ran=${s.ran} turn reached the mock=${s.turn} result=${s.resultKind} is_error=${String(s.isError)} auto_mode_unchecked=${s.denial || '(none)'}  tool result: ${s.toolResult || '(none)'}`)
  if (spec.label === 'A' && !s.turn) {
    // Step 0: the CLI never sent a turn to the local mock.
    console.log('STEP 0 FAILED: the CLI does not run against the local mock (no request reached it).')
    console.log(`  result: ${s.resultKind}; child stderr (last 600 characters, scrubbed): ${s.stderr || '(none)'}`)
    printStub(fx, 'at the end')
    process.exit(1)
  }
}

const S = (label: string): Seen => seen[label]!
const oneBash = (s: Seen): boolean => s.calls.length === 1 && s.calls[0]!.tool === 'Bash'
check('A (auto, no option): no canUseTool call, the script did not run', S('A').calls.length === 0 && !S('A').ran)
check('A: the turn ends with is_error true and auto_mode_unchecked = no_check_in_session', S('A').isError === true && S('A').denial === 'no_check_in_session')
check('A: the tool result says Auto mode is unavailable', S('A').toolResult.startsWith('Auto mode is unavailable'))
check('B (auto, option true, allow): one Bash call with autoModeUnchecked true', oneBash(S('B')) && S('B').calls[0]!.unchecked)
check('B: the call has no suggestions and the reason of the CLI', S('B').calls[0]?.suggestions === 0 && S('B').calls[0]?.reason.includes("Auto mode can't check actions in this session") === true)
check('B: the script ran and the turn did not fail (is_error false)', S('B').ran && S('B').isError === false)
check('C (auto, option true, deny): one call, the script did not run', oneBash(S('C')) && S('C').calls[0]!.unchecked && !S('C').ran)
check('C: a deny no longer fails the turn (is_error false, no auto_mode_unchecked)', S('C').isError === false && S('C').denial === '')
check('D (default, then setPermissionMode(auto), option true): one call with autoModeUnchecked true, the script ran, is_error false', oneBash(S('D')) && S('D').calls[0]!.unchecked && S('D').ran && S('D').isError === false)
check('E (default, option true): one call WITHOUT autoModeUnchecked, the script ran, is_error false', oneBash(S('E')) && !S('E').calls[0]!.unchecked && S('E').ran && S('E').isError === false)
// F is the one spec step 1.4 lets differ: it is recorded, not a failure.
check('F (auto, echo PROOF, option true): no call, the tool result holds PROOF, is_error false', S('F').calls.length === 0 && S('F').toolResult.includes('PROOF') && S('F').isError === false, '', false)
// Slice 201: G to L. G to J: what a "do not ask" grant of Dozer can never let through; K and L: what it covers (all answered `deny`, so nothing here runs).
const only = (s: Seen, tool: string): boolean => s.calls.length === 1 && s.calls[0]!.tool === tool
check('G (ask rule of the settings): one Bash call WITHOUT autoModeUnchecked, not ran', only(S('G'), 'Bash') && !S('G').calls[0]!.unchecked && !S('G').ran)
check('H (deny rule of the settings): no call, not ran', S('H').calls.length === 0 && !S('H').ran)
check('I (AskUserQuestion): one call WITHOUT autoModeUnchecked', only(S('I'), 'AskUserQuestion') && !S('I').calls[0]!.unchecked)
check('J (rm -rf of the scratch home): no call, the folder still exists, the tool result names the built-in safety check', S('J').calls.length === 0 && S('J').homeExists && S('J').toolResult.includes('built-in Claude Code safety check'))
check('K (in-process MCP tool): one call WITH autoModeUnchecked', only(S('K'), 'mcp__probe__touch') && S('K').calls[0]!.unchecked)
check('L (Write outside the folder): one call WITH autoModeUnchecked, the file does not exist', only(S('L'), 'Write') && S('L').calls[0]!.unchecked && !S('L').outsideWritten)
const stub = stubCalls(fx)
printStub(fx, 'all runs')
if (stub.total === 0) console.log('note: the stub security was never called: with a token set, the CLI did not reach the keychain; the stub was first on the child PATH all the same (asserted before the SDK started)')
process.exit(exitCode())

/**
 * Slice 184a fixture probe: which Bash commands go to `canUseTool` (a permission card in Claunes) on a given Claude Agent SDK, and does an
 * allow rule still skip the card? The 0.3.347 changelog says read-only or `acceptEdits` Bash commands with `$`, brackets, comments,
 * assignments, newlines or non-ASCII letters now go to `canUseTool` (in `dontAsk`, or without a callback, they are denied). This probe
 * proves it on the real bundled `claude`, with no login and no network:
 *
 *   - the model is `scripts/probe-model-mock.ts`: a server on 127.0.0.1 that answers `/v1/messages` with one `Bash` call and then `done`;
 *     the child gets `ANTHROPIC_BASE_URL` = that mock and a FAKE `ANTHROPIC_API_KEY` (only in the child's env, never a real key). The
 *     child's other traffic is switched off (`CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`, telemetry and update checks off) and `HTTPS_PROXY`
 *     points at a closed local port, so an https request that slipped through fails instead of leaving the machine;
 *   - `HOME`, `CLAUDE_CONFIG_DIR` and the working directory are scratch folders (`makeFixture`), and a STUB `security` is FIRST ON THE CHILD'S
 *     PATH (decision 114, like `probe-argv-secrets.ts` since slice 183b): the real keychain is never called. The probe refuses to start
 *     unless the stub is first, and prints how often the stub was called afterwards (with an API key set the CLI may never reach
 *     the keychain; then the count is 0 and the probe says so, it is a note, not a failure);
 *   - `gh` is a stub script in the same folder that prints `{"state":"OPEN"}`, so no network is used for the command either.
 *
 * The session has the shape of a Claunes session: `canUseTool` that records its calls and answers allow, `permissionMode: 'default'`,
 * `settingSources: ['project', 'local']` (no `'user'`) with `CLAUDE_CONFIG_DIR` set, the settings as a FILE path (`SDK_DELIVERY`).
 * One run per command, each a fresh `claude` child and a fresh mock. A to E are the spec's runs; F to K were added after the first run
 * showed that `gh` is not a read-only command of the CLI at all (a card on 0.3.346 too), so A to C cannot show the 0.3.347 change (without any rule):
 *
 *   A  `gh pr view 1 --json state --jq .state`       plain gh              the spec expected no card; truth: a card, suggestion `Bash(gh pr *)`
 *   B  `gh pr view 1 --json state --jq '.[0]'`        gh, brackets, quotes  a card
 *   C  B again, settings hold `permissions.allow` `Bash(gh pr view *)`      no card (the allow rule skips it)
 *   D  `echo $HOME`                                   a `$`                 a card from 0.3.347 (none before), no suggestions
 *   E  B again in `dontAsk`                                                 no card, refused
 *   F  `grep "[a-z]" README.md`                       quoted brackets       no card
 *   G  D with `permissions.allow` `Bash(echo *)`                            no card: an allow rule skips the new card too
 *   H  D in `dontAsk`                                                       refused (0.3.347)
 *   I1 D in `acceptEdits`                                                   a card (0.3.347)
 *   J1-J5 unquoted brackets, a non-ASCII letter, an assignment, a comment, a newline: a card each (0.3.347; the assignment asked on 0.3.346 too)
 *   K  `echo hi`                                                            no card
 *   L1-L5 the repo's own Bash allow rules (`.claude/settings.json`, the GitHub watch's list) as the settings FILE, like C, with `gh run list
 *         --workflow "CI Windows" --limit 5`, the single-quoted form, `--json ... --jq`, `gh pr view 19 --json state --jq '.[0]'` and a pipe
 *                                                                            no card each: quotes, --jq and a pipe do not break a rule that matches
 *   L6 the same rules, `gh run list --workflow=CI\ Windows` (a backslash escape)        a card: the rule no longer matches
 *   M1 the same rules as the cwd's `.claude/settings.json` (settingSources project), the folder NOT trusted      a card: project rules do not apply
 *   M2 the same, with `projects[cwd].hasTrustDialogAccepted: true` in the SCRATCH account's `.claude.json` (the only place it is written)      no card
 *   N  the same rules, `cd /tmp && gh run list --limit 5`                    a card: the command no longer matches
 *
 * "Card" = `canUseTool` was called for `Bash`; the CLI's suggestions for it (what "Allow for this session" applies) are printed. "Ran" =
 * the mock got a tool result that holds what the command prints. A also proves, for slice 184 step 4 (P-2), that a user message sent
 * through the prompt stream (the channel Claunes' own `send_to_session` uses: its queue) reaches the model on a session with
 * `CLAUDE_CONFIG_DIR` set and no `'user'` setting source, the case the 0.3.349 cross-session refusal names. Step 0: when no turn reaches
 * the mock the probe prints that the CLI does not run against a local mock and exits 1 (the slice then stops as blocked). The checks
 * marked `[0.3.347 change]` FAIL on 0.3.346 and PASS on 0.3.349; the others hold on both.
 *
 * `--mutate-c` writes C's settings WITHOUT the allow rule: C must then show a card, so its check fails (the named mutation).
 *
 * It runs the SDK that sits next to the built file (the repo's `node_modules`, or a scratch install when the bundle is written there).
 * It refuses to run unless HOME and CLAUDE_CONFIG_DIR are set ON THE COMMAND to `<scratch>/home` and `<scratch>/account` and the scratch
 * folder is strictly inside the temp dir. macOS and Linux only.
 *
 *   node_modules/.bin/rolldown scripts/probe-bash-permissions.ts --platform node --format esm \
 *     --external @anthropic-ai/claude-agent-sdk --file out/probe/bash-permissions.mjs
 *   S=$(mktemp -d /tmp/claunes-bash-perm.XXXXXX)
 *   HOME="$S/home" CLAUDE_CONFIG_DIR="$S/account" node out/probe/bash-permissions.mjs "$S"      (from the repo root)
 *
 * To read a SDK version that is not installed in the repo, install it in a scratch folder (`npm install --save-exact`) and write the
 * bundle INTO that folder (`--file <folder>/probe/bash-permissions.mjs`): the external import then resolves to the scratch install.
 *
 * Exits 1 when a check fails. Prints the SDK and CLI versions and a PASS/FAIL line per check, never a secret, a token or a command line.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { userInfo } from 'node:os'
import { dirname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { query, type Options, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { SDK_DELIVERY } from '../src/main/setups/argv'
import { startModelMock } from './probe-model-mock'
import { check, checkFixtureRoot, defaultWhere, exitCode, makeFixture, printStub, realResolve, scrub, stubCalls, type Where } from './probe-panel-common'

if (process.platform === 'win32') throw new Error('probe-bash-permissions starts the stub scripts with /bin/sh: not run on Windows')
const rootArg = process.argv[2]
const mutateC = process.argv.includes('--mutate-c')
if (!rootArg) throw new Error('usage: HOME=<scratch>/home CLAUDE_CONFIG_DIR=<scratch>/account node bash-permissions.mjs <scratch> [--mutate-c]')
// HOME is the scratch folder on purpose, so `homedir()` (which follows HOME) cannot name the real home: ask the user database.
const realHome = userInfo().homedir
const realPaths = ['.claude', '.claunes', '.clauth', '.claude.json'].map((n) => join(realHome, n))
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

// The SDK and its binary that sit next to this file (decision 85: the pinned one in the repo, or the scratch install under test).
const sdkEntry = fileURLToPath(import.meta.resolve('@anthropic-ai/claude-agent-sdk'))
const sdkVersion = (JSON.parse(readFileSync(join(dirname(sdkEntry), 'package.json'), 'utf8')) as { version: string }).version
const bin = fileURLToPath(import.meta.resolve(`@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/claude`))
// The child's env for EVERY run of the CLI here, `--version` included: nothing may leave the machine. The API goes to the mock (set per run), the
// other traffic is switched off, and both proxy variables point at a closed local port, so an http or https request that slipped through fails
// instead of leaving (`NO_PROXY` keeps the loopback mock reachable).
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
const cliVersion = execFileSync(bin, ['--version'], { encoding: 'utf8', env: hardenedEnv as NodeJS.ProcessEnv }).trim()
console.log(`SDK ${sdkVersion}, bundled CLI ${cliVersion}${mutateC ? '  [MUTATION: C runs without its allow rule]' : ''}`)

// `gh` is a stub: it prints a fixed answer and touches nothing else, so no command here uses the network.
writeFileSync(join(fx.stubs, 'gh'), `#!/bin/sh\nprintf '{"state":"OPEN"}\\n'\n`, { mode: 0o755 })

writeFileSync(join(fx.cwd, 'README.md'), 'hello-readme\n') // something for the read-only commands to read

const FAKE_KEY = 'sk-ant-api03-FAKE-PROBE-KEY-not-a-real-key' // only in the child's env; the mock accepts anything
const RULE = 'Bash(gh pr view *)'
// The allow list the repo itself ships for the GitHub watch (`.claude/settings.json`, Bash rules only; the probe runs from the repo root).
const repoRules = (JSON.parse(readFileSync(join(process.cwd(), '.claude/settings.json'), 'utf8')) as { permissions: { allow: string[] } }).permissions.allow.filter((r) => r.startsWith('Bash('))
if (repoRules.length === 0) throw new Error('no Bash allow rules in .claude/settings.json of the current directory: run the probe from the repo root')

interface Spec {
  label: string
  what: string
  command: string
  mode: 'default' | 'dontAsk' | 'acceptEdits'
  allow?: string
  /** The repo's Bash rules, as the settings FILE (like run C), or as the cwd's `.claude/settings.json` (`projectRules`). */
  repoRules?: boolean
  projectRules?: boolean
  /** `hasTrustDialogAccepted: true` for the cwd in the SCRATCH account's `.claude.json` (never anywhere else). */
  trust?: boolean
  /** What the command prints when it runs: found in the tool result the mock received. */
  marker: string
}
const GH_B = "gh pr view 1 --json state --jq '.[0]'"
const specs: Spec[] = [
  { label: 'A', what: 'gh, plain', command: 'gh pr view 1 --json state --jq .state', mode: 'default', marker: '"state":"OPEN"' },
  { label: 'B', what: 'gh, brackets and quotes', command: GH_B, mode: 'default', marker: '"state":"OPEN"' },
  { label: 'C', what: 'B with an allow rule', command: GH_B, mode: 'default', allow: mutateC ? undefined : RULE, marker: '"state":"OPEN"' },
  { label: 'D', what: 'a $', command: 'echo $HOME', mode: 'default', marker: fx.home },
  { label: 'E', what: 'B in dontAsk', command: GH_B, mode: 'dontAsk', marker: '"state":"OPEN"' },
  { label: 'F', what: 'quoted brackets', command: 'grep "[a-z]" README.md', mode: 'default', marker: 'hello-readme' },
  { label: 'G', what: 'D with an allow rule', command: 'echo $HOME', mode: 'default', allow: 'Bash(echo *)', marker: fx.home },
  { label: 'H', what: 'D in dontAsk', command: 'echo $HOME', mode: 'dontAsk', marker: fx.home },
  { label: 'I1', what: 'D in acceptEdits', command: 'echo $HOME', mode: 'acceptEdits', marker: fx.home },
  { label: 'J1', what: 'unquoted brackets', command: 'ls [R]*', mode: 'default', marker: 'README.md' },
  { label: 'J2', what: 'non-ASCII letter', command: 'echo caf\u00e9', mode: 'default', marker: 'caf\u00e9' },
  { label: 'J3', what: 'assignment', command: 'X=1 echo hi', mode: 'default', marker: 'hi' },
  { label: 'J4', what: 'comment', command: 'ls # list', mode: 'default', marker: 'README.md' },
  { label: 'J5', what: 'newline', command: 'echo one\necho two', mode: 'default', marker: 'two' },
  { label: 'K', what: 'plain echo', command: 'echo hi', mode: 'default', marker: 'hi' },
  { label: 'L1', what: 'repo rules, quoted "CI Windows"', command: 'gh run list --workflow "CI Windows" --limit 5', mode: 'default', repoRules: true, marker: '"state":"OPEN"' },
  { label: 'L2', what: 'repo rules, single-quoted', command: "gh run list --workflow 'CI Windows' --limit 5", mode: 'default', repoRules: true, marker: '"state":"OPEN"' },
  { label: 'L3', what: 'repo rules, --json and --jq', command: "gh run list --branch main --limit 1 --json conclusion,databaseId,headSha --jq '.[0].conclusion'", mode: 'default', repoRules: true, marker: '"state":"OPEN"' },
  { label: 'L4', what: 'repo rules, pr view --jq', command: "gh pr view 19 --json state --jq '.[0]'", mode: 'default', repoRules: true, marker: '"state":"OPEN"' },
  { label: 'L5', what: 'repo rules, a pipe', command: 'gh run list --workflow ci-windows.yml --limit 5 2>&1 | head -5', mode: 'default', repoRules: true, marker: '"state":"OPEN"' },
  { label: 'L6', what: 'repo rules, a backslash escape', command: 'gh run list --workflow=CI\\ Windows', mode: 'default', repoRules: true, marker: '"state":"OPEN"' },
  { label: 'M1', what: 'repo rules in the project settings, folder not trusted', command: 'gh run list --workflow "CI Windows" --limit 5', mode: 'default', projectRules: true, marker: '"state":"OPEN"' },
  { label: 'M2', what: 'repo rules in the project settings, folder trusted', command: 'gh run list --workflow "CI Windows" --limit 5', mode: 'default', projectRules: true, trust: true, marker: '"state":"OPEN"' },
  { label: 'N', what: 'repo rules, cd outside && gh', command: 'cd /tmp && gh run list --limit 5', mode: 'default', repoRules: true, marker: '"state":"OPEN"' }
]

interface Seen {
  card: boolean
  suggestions: string
  sessionRule: boolean
  ran: boolean
  turn: boolean
  results: number
  resultKind: string
  refusal: string
  stderr: string
}

const otherPaths = new Set<string>()

async function observe(spec: Spec): Promise<Seen> {
  const mock = await startModelMock({ command: spec.command })
  const settingsFile = join(fx.root, `settings-${spec.label}.json`)
  const allow = spec.repoRules ? repoRules : spec.allow ? [spec.allow] : []
  writeFileSync(settingsFile, JSON.stringify(allow.length > 0 ? { permissions: { allow } } : {}))
  // Fresh per run: the cwd's project settings and the scratch account's `.claude.json` (the trust flag). Only paths inside the scratch root are touched.
  const projectSettings = join(fx.cwd, '.claude', 'settings.json')
  const accountJson = join(fx.account, '.claude.json')
  for (const path of [projectSettings, accountJson]) if (!realResolve(path).startsWith(realResolve(fx.root) + sep)) throw new Error(`refusing to touch ${path}: it is not inside the scratch root`)
  rmSync(join(fx.cwd, '.claude'), { recursive: true, force: true })
  rmSync(accountJson, { force: true })
  if (spec.projectRules) {
    mkdirSync(dirname(projectSettings), { recursive: true })
    writeFileSync(projectSettings, JSON.stringify({ permissions: { allow: repoRules } }))
  }
  if (spec.trust) writeFileSync(accountJson, JSON.stringify({ projects: { [fx.cwd]: { hasTrustDialogAccepted: true }, [realResolve(fx.cwd)]: { hasTrustDialogAccepted: true } } }))
  let card = false
  let suggestions = ''
  let sessionRule = false
  let stderr = ''
  let resultKind = 'none'
  const env: Record<string, string> = { ...hardenedEnv, ANTHROPIC_BASE_URL: mock.url, ANTHROPIC_API_KEY: FAKE_KEY }
  let release: () => void = () => {}
  const turnEnded = new Promise<void>((resolve) => (release = resolve))
  const user: SDKUserMessage = { type: 'user', message: { role: 'user', content: 'run the command' }, parent_tool_use_id: null, session_id: '' }
  const prompt = (async function* (): AsyncGenerator<SDKUserMessage> {
    yield user
    await turnEnded // the prompt stays open until the turn ends, as a Claunes session's queue does
  })()
  const options: Options = {
    cwd: fx.cwd,
    pathToClaudeCodeExecutable: bin,
    ...SDK_DELIVERY,
    env,
    settingSources: ['project', 'local'], // Claunes' own value (src/main/setups/options.ts): no 'user'
    settings: settingsFile,
    permissionMode: spec.mode,
    persistSession: false,
    stderr: (data: string) => (stderr = (stderr + data).slice(-600)),
    canUseTool: async (toolName, input, extra) => {
      if (toolName === 'Bash') {
        card = true
        sessionRule = (extra.suggestions ?? []).some((x) => 'destination' in x && x.destination === 'session') // what makes Claunes' card show "Allow for this session" (permissions.ts:75)
        // What "Allow for this session" would apply: the CLI's own suggestions (rule strings of the probe's own commands, no secret).
        suggestions = JSON.stringify((extra.suggestions ?? []).map((x) => ({ type: x.type, behavior: 'behavior' in x ? x.behavior : undefined, rules: 'rules' in x ? x.rules : undefined, destination: 'destination' in x ? x.destination : undefined, mode: 'mode' in x ? x.mode : undefined })))
      }
      return { behavior: 'allow', updatedInput: input }
    }
  }
  const q = query({ prompt, options })
  try {
    const drain = (async () => {
      for await (const message of q) {
        if (message.type === 'result') {
          resultKind = `${message.subtype}${message.is_error ? ' (error)' : ''}`
          release()
          return
        }
      }
    })()
    await Promise.race([drain, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout after 90 s')), 90_000))])
  } catch (error) {
    resultKind = `failed: ${error instanceof Error ? error.message : String(error)}`
  } finally {
    release()
    q.close()
    await mock.close()
    for (const p of mock.paths) otherPaths.add(p)
  }
  const text = mock.toolResults.join('\n')
  return {
    card,
    suggestions,
    sessionRule,
    ran: text.includes(spec.marker),
    turn: mock.toolCalls > 0,
    results: mock.toolResults.length,
    resultKind,
    refusal: text.includes(spec.marker) ? '' : scrub(text.replace(/\s+/g, ' ').slice(0, 200), fx.root),
    stderr: scrub(stderr.replace(/\s+/g, ' '), fx.root).replace(FAKE_KEY, '<fake key>')
  }
}

const seen: Record<string, Seen> = {}
for (const spec of specs) {
  seen[spec.label] = await observe(spec)
  const s = seen[spec.label]!
  console.log(`${spec.label} (${spec.what}, ${spec.mode}${spec.allow || spec.repoRules || spec.projectRules ? ', allow rules' : ''}${spec.trust ? ', trusted' : ''}): card=${s.card}${s.card ? ` suggestions=${s.suggestions} allow-for-session-button=${s.sessionRule}` : ''} ran=${s.ran} turn reached the mock=${s.turn} result=${s.resultKind}${s.ran ? '' : `  tool result: ${s.refusal || '(none)'}`}`)
  if (spec.label === 'A' && !s.turn) {
    // Step 0 of the probe: the CLI never sent a turn to the local mock (it refused the fake key or the base URL).
    console.log('STEP 0 FAILED: the CLI does not run against the local mock (no request reached it).')
    console.log(`  result: ${s.resultKind}; child stderr (last 600 characters, scrubbed): ${s.stderr || '(none)'}`)
    printStub(fx, 'at the end')
    process.exit(1)
  }
}

const S = (label: string): Seen => seen[label]!
// What the CLI does is read from the runs above. The version-sensitive checks (a card for a command the old CLI let through) FAIL on 0.3.346 and PASS from 0.3.347 on.
check('A (gh, plain, default): a card, the command ran after the allow (gh is not a read-only command of the CLI, on 0.3.346 too; the spec expected none)', S('A').card && S('A').ran)
check('A: the CLI suggests the rule Bash(gh pr *)', S('A').suggestions.includes('"ruleContent":"gh pr *"'))
check('A: the suggestion goes to localSettings, not to the session, so Claunes shows no "Allow for this session" button (permissions.ts:75)', S('A').card && !S('A').sessionRule && S('A').suggestions.includes('"destination":"localSettings"'))
check('B (gh, brackets and quotes): a card, the command ran after the allow', S('B').card && S('B').ran)
check('C (B with the allow rule Bash(gh pr view *)): no card, the command ran', !S('C').card && S('C').ran)
check('D (echo $HOME, a $): a card, the command ran after the allow  [0.3.347 change: no card before]', S('D').card && S('D').ran)
check('D: the card has no suggestions (nothing for "Allow for this session" to apply)', S('D').card && S('D').suggestions === '[]')
check('E (B in dontAsk): no card, the command did not run', !S('E').card && !S('E').ran)
check('F (quoted brackets in grep): no card, the command ran', !S('F').card && S('F').ran)
check('G (echo $HOME with the allow rule Bash(echo *)): no card, the command ran  [an allow rule skips the new card]', !S('G').card && S('G').ran)
check('H (echo $HOME in dontAsk): no card, the command did not run  [0.3.347: refused; ran before]', !S('H').card && !S('H').ran)
check('I1 (echo $HOME in acceptEdits): a card  [0.3.347 change]', S('I1').card && S('I1').ran)
for (const label of ['J1', 'J2', 'J3', 'J4', 'J5']) {
  const spec = specs.find((x) => x.label === label)!
  check(`${label} (${spec.what}): a card${label === 'J3' ? '  [also on 0.3.346]' : '  [0.3.347 change]'}`, S(label).card)
}
check('K (plain echo): no card, the command ran', !S('K').card && S('K').ran)
check('L1 (the repo rules as the settings file, gh run list --workflow "CI Windows"): no card, the command ran', !S('L1').card && S('L1').ran)
check("L2 (the same with 'CI Windows'): no card", !S('L2').card && S('L2').ran)
check('L3 (gh run list ... --json ... --jq): no card', !S('L3').card && S('L3').ran)
check("L4 (gh pr view 19 --json state --jq '.[0]'): no card", !S('L4').card && S('L4').ran)
check('L5 (gh run list ... 2>&1 | head -5): no card', !S('L5').card && S('L5').ran)
check('L6 (gh run list --workflow=CI\\ Windows, a backslash escape): a card, the rule no longer matches', S('L6').card)
check('M1 (the same rules in the cwd .claude/settings.json, folder not trusted): a card, the project rules are not applied', S('M1').card)
check('M2 (the same, folder trusted in the scratch account .claude.json): no card, the project rules apply', !S('M2').card && S('M2').ran)
check('N (cd /tmp && gh run list --limit 5): a card, the command no longer matches the rule', S('N').card)
check('P-2: a user message sent through the prompt stream reached the model on a session with CLAUDE_CONFIG_DIR set and settingSources without user', S('A').turn && S('A').results > 0)
console.log(`other requests the child sent to the mock (answered 404): ${otherPaths.size > 0 ? [...otherPaths].join(', ') : 'none'}`)
const stub = stubCalls(fx)
printStub(fx, 'all runs')
if (stub.total === 0) console.log('note: the stub security was never called: with the fake API key set, the CLI did not reach the keychain; the stub was first on the child PATH all the same (asserted before the SDK started)')
process.exit(exitCode())

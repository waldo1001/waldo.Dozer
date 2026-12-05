/**
 * Slice 122a probe A2, extended by slice 151a and 151d: what a session does with the Remote Control bridge, through one SDK `query()`, on five routes
 * (`--route`): `setting` (run-file settings `{"remoteControlAtStartup":true}`), `flag` (`extraArgs: { 'remote-control': null }`), `plain` (neither; with
 * the account's `/config` setting on it shows the "something else turns it on" case), `disabled` (run-file settings `{"disableRemoteControl":true}`) and `local-false`
 * (local settings `<scratch>/.claude/settings.local.json` holding `{"remoteControlAtStartup":false}`; information only). Every route starts with the setting sources of a
 * real session, `['project', 'local']`.
 * Live only (M1, from a normal Terminal, never from a session): a query needs a login. `--fixture` needs none and spawns nothing.
 *
 *   node_modules/.bin/rolldown scripts/probe-remote-control.ts --platform node --format esm \
 *     --external @anthropic-ai/claude-agent-sdk --file out/probe/remote-control.mjs
 *   PROBE_CONFIG_DIR=<config dir of a Test-* account under a scratch CLAUNES_HOME> node out/probe/remote-control.mjs --live <scratch> --route setting --hold 90
 *   node out/probe/remote-control.mjs --fixture
 *
 * The prompt is a `PromptQueue` that stays open for `--hold <seconds>` (default 90, 0 to 600) after the first `result`, so the bridge can be looked at: the probe
 * says on stderr when to look at claude.ai/code and the Claude app, takes `pmset -g assertions` once midway (the number of `caffeinate` lines), and asks `listed? [y/n/skip]`
 * on a terminal (no terminal: skip). The one JSON line it prints holds route, subtypes, NAMES (never values) of init fields that contain `remote` or `bridge`, the types
 * after the first result, `resultOk`, `listedByUser`, `caffeinateAssertions` and `holdSeconds`; never the prompt, an answer, a session address or a token.
 * Refuses inside a Claunes or Claude Code session (exit 1) and a scratch folder or config dir near a real home (exit 2).
 */
import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'
import { query, type Options, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { PromptQueue } from '../src/main/sessions/input'
import { argvExposure } from '../src/main/setups/argv'
import { countCaffeinate, errorResultText, localSettingsFile, parseArgs, PROMPT, reduceMessage, removeRouteFiles, ROUTES, routeOptions, scrubDiagnostic, sessionRefusal, summarise, type RouteName } from './probe-remote-control-core'
import { checkRemotePath, report } from './probe-remote-common'

/** Everything the run touches outside itself, so a test can stand in for it. */
export interface RunDeps {
  query: (args: { prompt: AsyncIterable<SDKUserMessage>; options: Options }) => AsyncIterable<unknown>
  write: (line: string) => void
  err: (line: string) => void
  /** The text of `pmset -g assertions`; rejects when it cannot be taken. */
  pmset: () => Promise<string>
  /** The answer of the user to `listed? [y/n/skip]`. */
  ask: () => Promise<string>
}

const defaultDeps: RunDeps = {
  query: (args) => query(args),
  write: (line) => console.log(line),
  err: (line) => console.error(line),
  pmset: () =>
    new Promise((resolve, reject) => {
      execFile('pmset', ['-g', 'assertions'], { timeout: 5000 }, (error, stdout) => (error ? reject(error) : resolve(stdout)))
    }),
  ask: () =>
    new Promise((resolve) => {
      if (!process.stdin.isTTY) return resolve('skip')
      const rl = createInterface({ input: process.stdin, output: process.stderr })
      rl.question('listed? [y/n/skip] ', (answer) => {
        rl.close()
        resolve(answer)
      })
    })
}

const verdict = (answer: string): 'y' | 'n' | 'skip' => (/^\s*y/i.test(answer) ? 'y' : /^\s*n/i.test(answer) ? 'n' : 'skip')

/** A timer that can be cut short: `cancel()` makes the pending and every later `wait` resolve at once. */
function holdTimer(): { wait: (ms: number) => Promise<void>; cancel: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined
  let release: (() => void) | undefined
  let cancelled = false
  return {
    wait: (ms) =>
      cancelled
        ? Promise.resolve()
        : new Promise((resolve) => {
            release = resolve
            timer = setTimeout(resolve, ms)
          }),
    cancel: () => {
      cancelled = true
      if (timer) clearTimeout(timer)
      release?.()
    }
  }
}

function fixture(deps: RunDeps): number {
  const scratch = mkdtempSync(join(tmpdir(), 'claunes-remote-control-'))
  try {
    checkRemotePath(scratch)
    for (const route of ROUTES) {
      const options = routeOptions(route, { scratch, configDir: join(scratch, 'config'), base: { HOME: join(scratch, 'home'), PATH: '/usr/bin:/bin' } })
      const settingsKeys = typeof options.settings === 'string' ? Object.keys(JSON.parse(readFileSync(options.settings, 'utf8')) as object) : []
      const localSettingsKeys = route === 'local-false' ? { localSettingsKeys: Object.keys(JSON.parse(readFileSync(localSettingsFile(scratch), 'utf8')) as object) } : {}
      deps.write(JSON.stringify({ route, settingsKeys, extraArgKeys: Object.keys(options.extraArgs ?? {}), ...localSettingsKeys, argv: argvExposure(options).join(' ') }))
    }
    deps.write('fixture: ok')
    return 0
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

async function live(route: RouteName, holdSeconds: number, scratch: string, configDir: string, env: Record<string, string | undefined>, deps: RunDeps): Promise<boolean> {
  const options = routeOptions(route, { scratch, configDir, base: env })
  const queue = new PromptQueue()
  queue.push({ type: 'user', message: { role: 'user', content: PROMPT }, parent_tool_use_id: null } as SDKUserMessage)
  const messages: unknown[] = []
  const timer = holdTimer()
  let caffeinateAssertions: number | null = null
  let hold: Promise<void> | undefined
  let resultSeen = false
  let failed = false
  const stderrTail: string[] = []
  // The last stderr chunks of the claude process, kept only to say why a run failed (printed on stderr, scrubbed, never in the A2 line).
  const runOptions: Options = { ...options, stderr: (data) => void (stderrTail.push(data), stderrTail.length > 20 && stderrTail.shift()) }
  try {
    for await (const message of deps.query({ prompt: queue, options: runOptions })) {
      messages.push(reduceMessage(message))
      const errorText = errorResultText(message)
      if (errorText !== undefined) {
        failed = true
        deps.err(`probe: error result: ${errorText}`)
      }
      if (!resultSeen && (message as { type?: unknown }).type === 'result') {
        resultSeen = true
        deps.err('probe: check claude.ai/code and the Claude app (Code tab) now: is a session of this Mac listed? Send one message from the phone if it is.')
        hold = (async () => {
          await timer.wait(holdSeconds * 500)
          if (process.platform === 'darwin') caffeinateAssertions = await deps.pmset().then(countCaffeinate, () => null)
          await timer.wait(holdSeconds * 500)
          queue.close()
        })()
      }
    }
  } catch (e) {
    failed = true
    messages.push({ type: 'system', subtype: `threw: ${e instanceof Error ? e.constructor.name : 'error'}` })
    deps.err(`probe: query threw: ${scrubDiagnostic(e instanceof Error ? e.message : String(e))}`)
  } finally {
    timer.cancel()
    await hold
    queue.close()
    removeRouteFiles(scratch)
    if (failed && stderrTail.length > 0) deps.err(`probe: claude stderr (last lines): ${scrubDiagnostic(stderrTail.join(' '))}`)
  }
  const summary = summarise(messages)
  const listedByUser = resultSeen ? verdict(await deps.ask()) : 'skip'
  report({ probe: 'A2', ok: summary.resultOk, facts: { route, ...summary, listedByUser, caffeinateAssertions, holdSeconds } }, deps.write)
  return summary.resultOk
}

/** Exit codes: 0 ok, 1 not ok or refused (a session, no `PROBE_CONFIG_DIR`), 2 a real home, 64 bad arguments. */
export async function run(argv: readonly string[], env: Record<string, string | undefined>, given: Partial<RunDeps> = {}): Promise<number> {
  const deps: RunDeps = { ...defaultDeps, ...given }
  const parsed = parseArgs(argv)
  if ('error' in parsed) {
    deps.err(`probe: ${parsed.error}`)
    return 64
  }
  if (parsed.mode === 'fixture') return fixture(deps)
  const refusal = sessionRefusal(env)
  if (refusal) {
    deps.err(`probe: ${refusal}`)
    return 1
  }
  const configDir = env['PROBE_CONFIG_DIR']
  if (!configDir) {
    deps.err('probe: set PROBE_CONFIG_DIR')
    return 1
  }
  let scratch = ''
  let made = false
  try {
    checkRemotePath(configDir)
    if (parsed.scratch !== undefined) scratch = checkRemotePath(parsed.scratch)
    else {
      scratch = mkdtempSync(join(tmpdir(), 'claunes-remote-control-'))
      made = true
      checkRemotePath(scratch)
    }
  } catch (e) {
    if (made) rmSync(scratch, { recursive: true, force: true })
    deps.err(`probe: refuses a real home (${e instanceof Error ? e.message.split(':')[0] : 'refused'})`)
    return 2
  }
  try {
    return (await live(parsed.route, parsed.holdSeconds, scratch, configDir, env, deps)) ? 0 : 1
  } finally {
    if (made) rmSync(scratch, { recursive: true, force: true })
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exit(await run(process.argv.slice(2), process.env))

/**
 * Slice 49a probe P-1: does `get_usage` (the experimental usage call) answer on a `claude` process that never got a prompt, and
 * does such a process write a transcript? This is what the runless ask of `src/main/usage/usageRun.ts` relies on (decision 392, P2).
 *
 * DEFAULT MODE (run by the coder): a scratch fixture with an EMPTY account dir (no login) and a STUB `security` first on PATH
 * (`probe-panel-common.ts`, decision 114), so the real keychain is never called. Refuses to run unless HOME and CLAUDE_CONFIG_DIR are
 * set ON THE COMMAND to `<scratch>/home` and `<scratch>/account`, and the scratch folder is strictly inside the temp dir:
 *
 *   node_modules/.bin/rolldown scripts/probe-usage-noprompt.ts --platform node --format esm \
 *     --external @anthropic-ai/claude-agent-sdk --file out/probe/usage-noprompt.mjs
 *   S=$(mktemp -d /tmp/claunes-usage-probe.XXXXXX)      # must be empty (or made by a probe): the probe wipes and rebuilds it
 *   HOME="$S/home" CLAUDE_CONFIG_DIR="$S/account" node out/probe/usage-noprompt.mjs "$S"        # from the repo root
 *
 * LIVE MODE (M1, run by waldo from a normal Terminal, never by a session): `node out/probe/usage-noprompt.mjs --live <configDir>`
 * on a logged-in `Test-*` account of a scratch Claunes home (`<scratch>/accounts/<id>/claude`). It refuses when CLAUNES_AGENTS_SESSION=1
 * or CLAUDECODE is set, and refuses any path that overlaps `~/.claude`, `~/.claunes` or `~/.clauth`.
 *
 * Both modes start a `query` with a `PromptQueue` that is never pushed to and the `purpose: 'title'` options of the runless ask (the
 * account env, `settingSources: []`, `tools: []`, `persistSession: false`), call the usage method with `{ skipBehaviors: true }` and
 * print only: elapsed ms, whether it answered or threw (error class and the first 120 characters of the message), `rate_limits_available`,
 * and whether any file appeared under `<configDir>/projects`. Live mode also prints the structure of the answer (keys, types, ranges; no
 * value except `display_name`), as `probe-usage.ts` does. If the default mode hangs past 20 s the check FAILS and the exit code is 1.
 */
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { userInfo } from 'node:os'
import { join } from 'node:path'
import { query, type Options } from '@anthropic-ai/claude-agent-sdk'
import { PromptQueue } from '../src/main/sessions/input'
import { sessionSetupOptions } from '../src/main/setups/options'
import { createRunFiles } from '../src/main/setups/runFiles'
import { bin, check, checkFixtureRoot, defaultWhere, exitCode, isObject, makeFixture, printStub, realResolve, refuseInSession, refuseReal, scrub, timed, type Fixture, type Where } from './probe-panel-common'

const LIMIT_MS = 20_000
const args = process.argv.slice(2)
const live = args[0] === '--live'

const filesUnder = (dir: string): string[] => {
  const out: string[] = []
  const walk = (d: string): void => {
    if (!existsSync(d)) return
    for (const name of readdirSync(d)) {
      const p = join(d, name)
      if (statSync(p).isDirectory()) walk(p)
      else out.push(p)
    }
  }
  walk(dir)
  return out
}

const inRange = (v: unknown): boolean => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100
const isoOk = (v: unknown): boolean => typeof v === 'string' && !Number.isNaN(Date.parse(v)) && new Date(Date.parse(v)).toISOString() === v

/** Structure of one answer, live mode: keys, types and ranges; never an id or an email. */
function printStructure(raw: unknown): void {
  if (!isObject(raw)) return console.log('answer is not an object')
  const limits = raw['rate_limits']
  if (!isObject(limits)) return console.log('rate_limits: not an object')
  console.log(`rate_limits keys present and non-null: ${Object.entries(limits).filter(([, v]) => v !== null && v !== undefined).map(([k]) => k).join(', ') || '(none)'}`)
  console.log(`behaviors is null: ${raw['behaviors'] === null}`)
  for (const key of ['five_hour', 'seven_day']) {
    const w = limits[key]
    if (isObject(w)) console.log(`${key}: typeof utilization=${typeof w['utilization']} in 0..100=${inRange(w['utilization'])} resets_at ISO=${isoOk(w['resets_at'])}`)
  }
  const scoped = limits['model_scoped']
  if (Array.isArray(scoped)) {
    for (const entry of scoped) if (isObject(entry)) console.log(`model_scoped: display_name=${String(entry['display_name'])} typeof utilization=${typeof entry['utilization']} in 0..100=${inRange(entry['utilization'])} resets_at ISO=${isoOk(entry['resets_at'])}`)
  }
}

async function run(options: Options, configDir: string, say: (t: string) => void): Promise<void> {
  const before = filesUnder(join(configDir, 'projects')).length
  const q = query({ prompt: new PromptQueue(), options })
  try {
    const t = await timed(() => q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true }), LIMIT_MS)
    say(`usage call: ${t.outcome} after ${t.ms} ms`)
    if (t.outcome === 'rejected') say(`error: ${(t.error ?? '').slice(0, 120)}`)
    if (t.outcome === 'answered') {
      const raw = t.value
      say(`rate_limits_available: ${isObject(raw) ? String(raw['rate_limits_available']) : '(answer is not an object)'}`)
      if (live) printStructure(raw)
    }
    const after = filesUnder(join(configDir, 'projects')).length
    say(`files under <configDir>/projects: before ${before}, after ${after}`)
    check('the call did not hang (answered or rejected within 20 s)', t.outcome !== 'pending', `${t.outcome}, ${t.ms} ms`)
    check('no transcript appeared under <configDir>/projects', after === before)
  } finally {
    q.close()
  }
}

function optionsFor(configDir: string, root: string, base: NodeJS.ProcessEnv, cwd: string): Options {
  const runFiles = createRunFiles({ root: join(root, 'run') })
  // The CLI refuses a session id that is not a UUID (observed: "Invalid session ID. Must be a valid UUID."); the run folder name may differ.
  const sessionId = randomUUID()
  const runId = `usage-${sessionId}`
  mkdirSync(cwd, { recursive: true })
  return {
    cwd,
    ...sessionSetupOptions({
      purpose: 'title',
      profile: { id: '', sharedItems: [], telemetryEnabled: false },
      account: { id: 'probe', configDir },
      sourceDir: '',
      setupDir: '',
      readJson: () => undefined,
      mcpConfigs: () => ({}),
      base,
      sessionId: runId,
      runFiles
    }),
    pathToClaudeCodeExecutable: bin,
    permissionMode: 'dontAsk',
    tools: [],
    persistSession: false,
    sessionId
  }
}

async function main(): Promise<void> {
  if (live) {
    refuseInSession()
    const dirArg = args[1]
    if (!dirArg) throw new Error('usage: probe-usage-noprompt --live <configDir>')
    const configDir = refuseReal(dirArg)
    if (!existsSync(configDir)) throw new Error(`config dir not found: ${configDir}`)
    const scratch = join(configDir, '..', 'usage-probe-work')
    const work = refuseReal(scratch)
    const options = optionsFor(configDir, work, process.env, join(work, 'cwd'))
    await run(options, configDir, (t) => console.log(t))
    return
  }
  const rootArg = args[0]
  if (!rootArg) throw new Error('usage: HOME=<scratch>/home CLAUDE_CONFIG_DIR=<scratch>/account node probe.mjs <scratch>   |   probe.mjs --live <configDir>')
  // HOME is the scratch folder on purpose, so `homedir()` cannot name the real home: ask the user database.
  const realHome = userInfo().homedir
  const realPaths = ['.claude', '.claunes', '.clauth', '.claude.json'].map((n) => join(realHome, n))
  const where: Where = { scratchRoots: defaultWhere().scratchRoots, real: [...new Set([...realPaths, ...realPaths.map(realResolve)])] }
  const root = checkFixtureRoot(rootArg, where)
  for (const [name, expected] of [['HOME', join(root, 'home')], ['CLAUDE_CONFIG_DIR', join(root, 'account')]] as const) {
    const actual = process.env[name]
    if (!actual || realResolve(actual) !== realResolve(expected)) throw new Error(`refusing: ${name} must be set on the command to ${expected} (it is ${actual ? 'something else' : 'not set'})`)
  }
  const fx: Fixture = makeFixture(rootArg, where)
  const say = (t: string): void => console.log(scrub(t, fx.root))
  // The CLI gets the fixture env (scratch HOME, stub `security` first on PATH), never this process's.
  const base = { HOME: fx.home, PATH: `${fx.stubs}:/usr/bin:/bin`, TMPDIR: join(fx.root, 'tmp') }
  const options = optionsFor(fx.account, fx.root, base, fx.cwd)
  const path = options.env?.['PATH'] ?? ''
  if (path.split(':')[0] !== fx.stubs) throw new Error('the stub security is not first on PATH')
  say('--- runless usage ask on an account with no login (default mode)')
  await run(options, fx.account, say)
  printStub(fx, 'default mode')
}

await main()
process.exit(exitCode())

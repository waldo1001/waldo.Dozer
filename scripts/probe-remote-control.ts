/**
 * Slice 122a probe A2, extended by slice 151a: does a headless session (the SDK `query()`, as Claunes runs it) start the Remote Control bridge, and does
 * `disableRemoteControl` keep it off? One run per route (`--route setting|flag|plain|disabled|local-false`, see `probe-remote-control-core.ts`).
 *
 *   node_modules/.bin/rolldown scripts/probe-remote-control.ts --platform node --format esm \
 *     --external @anthropic-ai/claude-agent-sdk --file out/probe/remote-control.mjs
 *   node out/probe/remote-control.mjs --fixture
 *   PROBE_CONFIG_DIR=<config dir of a Test-* account under a scratch CLAUNES_HOME> node out/probe/remote-control.mjs --live <scratch> --route setting --hold 90
 *
 * Every route reads the setting sources of a real session (`project`, `local`); route `local-false` writes `<scratch>/.claude/settings.local.json` with
 * `remoteControlAtStartup: false` (slice 151d; the probe removes that file again after a live run it wrote it in).
 *
 * `--fixture` needs no login and spawns nothing: it prints, per route (five), the settings keys, the extra-arg names and the command-line text the SDK would build
 * (for `local-false` also `localSettingsKeys`), then `fixture: ok`. `--live` is waldo's (M1, from a normal Terminal window, never from a session): the run stays open for `--hold` seconds after the first
 * result (default 90, 0 to 600) so waldo can look at claude.ai/code and the Claude app, then asks `listed? [y/n/skip]` on a terminal.
 *
 * The bridge key travels in a 0600 run file made by `createRunFiles` (decision 80): its path goes in `settings`, never the object (it would become a
 * command-line argument). Prints the `subtype` of every system message, the NAMES (never values) of init fields that contain `remote` or `bridge`, the types
 * of what arrives after the first result, and never a prompt, an answer, a session address or a token. Refuses a scratch folder or config dir that overlaps a real home.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'
import { query as sdkQuery, type Options } from '@anthropic-ai/claude-agent-sdk'
import { buildSessionEnv } from '../src/main/profiles/env'
import { PromptQueue, userMessage } from '../src/main/sessions/input'
import { argvExposure } from '../src/main/setups/argv'
import { createRunFiles } from '../src/main/setups/runFiles'
import { checkRemotePath, report } from './probe-remote-common'
import { countCaffeinate, localSettingsPath, parseArgs, ROUTES, routeOptions, RUN_ID, sessionRefusal, summarise, type RouteName } from './probe-remote-control-core'

type Env = Record<string, string | undefined>
type Listed = 'y' | 'n' | 'skip'

/** Seams for a test: the SDK call, the question to waldo and the `pmset` text. The real ones are the defaults. */
export interface ProbeDeps {
  query?: typeof sdkQuery
  ask?: () => Promise<Listed>
  pmset?: () => string | null
  /** The path check; the default is `checkRemotePath`. */
  checkPath?: (path: string) => string
}

const PROMPT = 'Reply with the word ok.'
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

function realPmset(): string | null {
  if (process.platform !== 'darwin') return null
  const out = spawnSync('pmset', ['-g', 'assertions'], { encoding: 'utf8' })
  return out.status === 0 ? out.stdout : null
}

function realAsk(): Promise<Listed> {
  if (!process.stdin.isTTY) return Promise.resolve('skip')
  const rl = createInterface({ input: process.stdin, output: process.stderr })
  return new Promise((resolve) => {
    rl.question('listed? [y/n/skip] ', (answer) => {
      rl.close()
      const a = answer.trim().toLowerCase()
      resolve(a === 'y' ? 'y' : a === 'n' ? 'n' : 'skip')
    })
  })
}

const baseEnv = (env: Env, home: string | undefined): Record<string, string | undefined> => ({ HOME: home, PATH: env['PATH'], LANG: 'en_US.UTF-8' })

/** No login, nothing spawned: the options of each route, and the proof that no bridge key is on the command line. */
function fixtureMode(): number {
  const scratch = mkdtempSync(join(tmpdir(), 'claunes-remote-control-fixture-'))
  try {
    checkRemotePath(scratch)
    const runFiles = createRunFiles({ root: join(scratch, 'run') })
    const configDir = join(scratch, 'config')
    const env = buildSessionEnv({ base: baseEnv(process.env, join(scratch, 'home')), configDir })
    let clean = true
    for (const route of ROUTES) {
      const options = routeOptions(route, { scratch, configDir, runFiles, env })
      const settingsKeys = typeof options.settings === 'string' ? Object.keys(JSON.parse(readFileSync(options.settings, 'utf8')) as Record<string, unknown>) : []
      const argv = argvExposure(options)
      if (argv.some((a) => /remoteControlAtStartup|disableRemoteControl/.test(a))) clean = false
      const localSettingsKeys = route === 'local-false' ? Object.keys(JSON.parse(readFileSync(localSettingsPath(scratch), 'utf8')) as Record<string, unknown>) : undefined
      console.log(JSON.stringify({ route, settingsKeys, extraArgKeys: Object.keys(options.extraArgs ?? {}), argv, ...(localSettingsKeys !== undefined ? { localSettingsKeys } : {}) }))
      if (route === 'local-false') rmSync(localSettingsPath(scratch), { force: true })
      runFiles.remove(RUN_ID)
    }
    console.log(clean ? 'fixture: ok' : 'fixture: FAILED (a bridge key is on the command line)')
    return clean ? 0 : 1
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

async function liveMode(args: { scratch?: string; route: RouteName; holdSeconds: number }, env: Env, deps: ProbeDeps): Promise<number> {
  const refusal = sessionRefusal(env)
  if (refusal !== null) {
    console.error(`probe: ${refusal}`)
    return 1
  }
  const configDir = env['PROBE_CONFIG_DIR']
  if (!configDir) {
    console.error('probe: set PROBE_CONFIG_DIR')
    return 1
  }
  let scratch: string
  let made = false
  const check = deps.checkPath ?? checkRemotePath
  try {
    check(configDir)
    if (args.scratch !== undefined) scratch = args.scratch
    else {
      scratch = mkdtempSync(join(tmpdir(), 'claunes-remote-control-'))
      made = true
    }
    check(scratch)
  } catch (e) {
    if (made) rmSync(scratch!, { recursive: true, force: true }) // the folder this probe made is not left behind when its check refuses it
    console.error(`probe: refuses a real home (${e instanceof Error ? e.message.split(':')[0] : 'refused'})`)
    return 2
  }
  const runFiles = createRunFiles({ root: join(scratch, 'run') })
  const queue = new PromptQueue()
  const messages: Array<Record<string, unknown>> = []
  const threw: string[] = []
  const pmset = deps.pmset ?? realPmset
  let caffeinateAssertions: number | null = null
  let hold: Promise<void> | undefined
  const localFile = localSettingsPath(scratch)
  const localPreexisted = existsSync(localFile)
  try {
    const sessionEnv = buildSessionEnv({ base: baseEnv(env, env['HOME']), configDir })
    const options = routeOptions(args.route, { scratch, configDir, runFiles, env: sessionEnv })
    queue.push(userMessage('probe', PROMPT))
    const startHold = async (): Promise<void> => {
      console.error('probe: check claude.ai/code and the Claude app (Code tab) now: is a session of this Mac listed? Send one message from the phone if it is.')
      await sleep((args.holdSeconds * 1000) / 2)
      const text = pmset()
      caffeinateAssertions = text === null ? null : countCaffeinate(text)
      await sleep((args.holdSeconds * 1000) / 2)
      queue.close()
    }
    try {
      for await (const message of (deps.query ?? sdkQuery)({ prompt: queue, options: options as Options })) {
        const m = message as unknown as Record<string, unknown>
        const isFirstResult = m['type'] === 'result' && !messages.some((x) => x['type'] === 'result')
        messages.push(m)
        if (isFirstResult) hold = startHold()
      }
    } catch (e) {
      threw.push(`threw: ${e instanceof Error ? e.constructor.name : 'error'}`)
    }
    queue.close()
    if (hold) await hold
  } finally {
    queue.close()
    runFiles.remove(RUN_ID)
    if (args.route === 'local-false' && !localPreexisted) {
      // The probe wrote this file itself: leave no `false` behind that would change the next route run in this scratch folder.
      rmSync(localFile, { force: true })
      try {
        rmdirSync(join(scratch, '.claude'))
      } catch {
        /* not empty: someone else's files stay */
      }
    }
    if (made) rmSync(scratch, { recursive: true, force: true })
  }
  const summary = summarise(messages)
  const listedByUser = hold ? await (deps.ask ?? realAsk)() : 'skip'
  report({
    probe: 'A2',
    ok: summary.resultOk,
    facts: {
      route: args.route,
      subtypes: [...summary.subtypes, ...threw],
      initFieldNamesWithRemoteOrBridge: summary.initFieldNamesWithRemoteOrBridge,
      typesAfterResult: summary.typesAfterResult,
      resultOk: summary.resultOk,
      listedByUser,
      caffeinateAssertions,
      holdSeconds: args.holdSeconds
    }
  })
  return summary.resultOk ? 0 : 1
}

/** The probe. Resolves to the exit code: 0 ok, 1 refused or failed, 2 a path near a real home, 64 bad arguments. */
export async function run(argv: string[], env: Env, deps: ProbeDeps = {}): Promise<number> {
  const args = parseArgs(argv)
  if ('error' in args) {
    console.error(`probe: ${args.error}`)
    return 64
  }
  if (args.mode === 'fixture') return fixtureMode()
  return liveMode(args, env, deps)
}

// A test imports this file: run only when it is the entry file.
const entry = process.argv[1]
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  process.exit(await run(process.argv.slice(2), process.env))
}

/**
 * Pure helpers of the slice 151a probe (`scripts/probe-remote-control.ts`): the argument parser, the options of each route and the summary of a
 * message stream. Nothing here spawns a process, reads a login or touches a real home. Never returns a prompt, an answer, a session address or a token.
 */
import type { Options } from '@anthropic-ai/claude-agent-sdk'
import type { RunFiles } from '../src/main/setups/runFiles'
import { bin } from './probe-panel-common'

export type RouteName = 'setting' | 'flag' | 'plain' | 'disabled'
export const ROUTES: readonly RouteName[] = ['setting', 'flag', 'plain', 'disabled']

export interface ProbeArgs {
  mode: 'live' | 'fixture'
  scratch?: string
  route: RouteName
  holdSeconds: number
}

export const DEFAULT_HOLD_SECONDS = 90
export const MAX_HOLD_SECONDS = 600
/** The run id of the probe's one run folder: `<scratch>/run/probe-rc/settings.json`. */
export const RUN_ID = 'probe-rc'

const isRoute = (value: string): value is RouteName => (ROUTES as readonly string[]).includes(value)

/** `--live [scratch] [--route R] [--hold S]` or `--fixture`. Anything else is an error text, never a throw. */
export function parseArgs(argv: string[]): ProbeArgs | { error: string } {
  let mode: ProbeArgs['mode'] | undefined
  let scratch: string | undefined
  let route: RouteName = 'setting'
  let holdSeconds = DEFAULT_HOLD_SECONDS
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg === '--live' || arg === '--fixture') {
      const next: ProbeArgs['mode'] = arg === '--live' ? 'live' : 'fixture'
      if (mode !== undefined && mode !== next) return { error: 'use either --live or --fixture, not both' }
      mode = next
      const following = argv[i + 1]
      if (next === 'live' && following !== undefined && !following.startsWith('--')) {
        scratch = following
        i++
      }
    } else if (arg === '--route') {
      const value = argv[++i]
      if (value === undefined || !isRoute(value)) return { error: `--route must be one of ${ROUTES.join(', ')}` }
      route = value
    } else if (arg === '--hold') {
      const value = argv[++i]
      if (value === undefined || !/^\d+$/.test(value)) return { error: `--hold must be a whole number of seconds, 0 to ${MAX_HOLD_SECONDS}` }
      holdSeconds = Number(value)
      if (holdSeconds > MAX_HOLD_SECONDS) return { error: `--hold must be a whole number of seconds, 0 to ${MAX_HOLD_SECONDS}` }
    } else {
      return { error: `unknown argument ${arg}` }
    }
  }
  if (mode === undefined) return { error: 'usage: --live [<scratch>] [--route setting|flag|plain|disabled] [--hold <seconds>] | --fixture' }
  return { mode, ...(scratch !== undefined ? { scratch } : {}), route, holdSeconds }
}

/**
 * The `query()` options of one route. The bridge keys travel only in a 0600 run file whose PATH goes in `settings` (decision 80: an
 * object would become a command-line argument); the flag route uses `extraArgs`, which carries a name and no value.
 * `input.env` is the session env already built by `buildSessionEnv()`; `configDir` is accepted for the caller's bookkeeping only.
 */
export function routeOptions(route: RouteName, input: { scratch: string; configDir: string; runFiles: RunFiles; env: Record<string, string> }): Partial<Options> {
  const options: Partial<Options> = {
    cwd: input.scratch,
    pathToClaudeCodeExecutable: bin,
    env: input.env,
    settingSources: [],
    persistSession: false
  }
  if (route === 'flag') options.extraArgs = { 'remote-control': null }
  if (route === 'setting' || route === 'disabled') {
    const settings = route === 'setting' ? { remoteControlAtStartup: true } : { disableRemoteControl: true }
    const written = input.runFiles.write(RUN_ID, { settings })
    if (written.settings) options.settings = written.settings
  }
  return options
}

/**
 * Names only. `subtypes`: every system message's subtype, in order. `initFieldNamesWithRemoteOrBridge`: names (never values) of init fields containing
 * `remote` or `bridge`. `typesAfterResult`: `type` or `type/subtype` counts of what arrived after the FIRST result. `resultOk`: the first result is not an error.
 */
export function summarise(messages: ReadonlyArray<Record<string, unknown>>): {
  subtypes: string[]
  initFieldNamesWithRemoteOrBridge: string[]
  typesAfterResult: Record<string, number>
  resultOk: boolean
} {
  const subtypes: string[] = []
  const fields = new Set<string>()
  const typesAfterResult: Record<string, number> = {}
  let resultSeen = false
  let resultOk = false
  for (const m of messages) {
    const type = String(m['type'])
    if (resultSeen) {
      const key = typeof m['subtype'] === 'string' ? `${type}/${m['subtype']}` : type
      typesAfterResult[key] = (typesAfterResult[key] ?? 0) + 1
    }
    if (type === 'system') {
      subtypes.push(String(m['subtype']))
      if (m['subtype'] === 'init') for (const k of Object.keys(m)) if (/remote|bridge/i.test(k)) fields.add(k)
    }
    if (type === 'result' && !resultSeen) {
      resultSeen = true
      resultOk = m['is_error'] !== true
    }
  }
  return { subtypes, initFieldNamesWithRemoteOrBridge: [...fields], typesAfterResult, resultOk }
}

/** The number of lines of `pmset -g assertions` that name `caffeinate`. */
export const countCaffeinate = (text: string): number => text.split('\n').filter((line) => /caffeinate/i.test(line)).length

/** The refusal text of a probe that must not run inside a session (as `refuseInSession`, but on a given env), or null. */
export function sessionRefusal(env: Record<string, string | undefined>): string | null {
  const marked = ['CLAUNES_AGENTS_SESSION', 'CLAUDECODE'].filter((n) => (n === 'CLAUDECODE' ? env[n] !== undefined && env[n] !== '' : env[n] === '1'))
  if (marked.length === 0) return null
  return `refusing: ${marked.join(' and ')} is set (this runs inside a Claunes session, a terminal tab of the app or a Claude Code session). Run this probe from a normal Terminal window, by waldo.`
}

/**
 * Slice 151a (extended by 151d): the pure and file-making helpers of `probe-remote-control.ts` (a test imports them). No login, no spawn, no network here.
 * The five routes below answer, one run each, what a headless `claude` (the SDK `query()`, as Claunes runs it) does about the Remote Control bridge.
 * Nothing here prints or keeps a prompt, an answer, a session address or a token.
 */
import { existsSync, mkdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Options } from '@anthropic-ai/claude-agent-sdk'
import { buildSessionEnv } from '../src/main/profiles/env'
import { bundledBinaryFile, bundledBinaryPackage } from '../src/main/platform/bundledBinary'
import { createRunFiles } from '../src/main/setups/runFiles'

/** The bundled `claude` of this machine, by the app's own helpers (the shared `bin` of probe-panel-common names arm64 only). */
export const claudeBinary = (): string => join(process.cwd(), 'node_modules', bundledBinaryPackage(process.platform, process.arch), bundledBinaryFile(process.platform))

export type RouteName = 'setting' | 'flag' | 'plain' | 'disabled' | 'local-false'
export const ROUTES: readonly RouteName[] = ['setting', 'flag', 'plain', 'disabled', 'local-false']

/** The run id of the probe's run file: `<scratch>/run/probe-rc/settings.json`. */
export const RUN_ID = 'probe-rc'
export const DEFAULT_HOLD_SECONDS = 90
export const MAX_HOLD_SECONDS = 600
export const PROMPT = 'Reply with the word ok.'

export interface RouteInput {
  /** The folder the session runs in; the run file goes under `<scratch>/run`. */
  scratch: string
  /** The config dir of the `Test-*` account (`CLAUDE_CONFIG_DIR`). */
  configDir: string
  /** The variables `buildSessionEnv` may keep (HOME, PATH, LANG); default `process.env`. */
  base?: Record<string, string | undefined>
}

/**
 * The SDK options of one route (decision 80: a setting travels in a 0600 run file made by `createRunFiles`, whose PATH goes in `settings`; the object would
 * become a command-line argument). `sessionSetupOptions` is not used: it also loads a profile's setup, which the probe does not need. Writes the run file for
 * `setting` and `disabled`. Route `local-false` instead writes `<scratch>/.claude/settings.local.json` (`{"remoteControlAtStartup":false}`, no secret in it; slice 151d,
 * question D). Every route reads the setting sources of a real session (`['project', 'local']`, `src/main/setups/options.ts`). `removeRouteFiles` takes the files away again.
 */
export function routeOptions(route: RouteName, input: RouteInput): Options {
  const settings: Record<string, unknown> | undefined =
    route === 'setting' ? { remoteControlAtStartup: true } : route === 'disabled' ? { disableRemoteControl: true } : undefined
  if (route === 'local-false') {
    mkdirSync(join(input.scratch, '.claude'), { recursive: true })
    writeFileSync(localSettingsFile(input.scratch), LOCAL_FALSE_CONTENT)
  }
  const written = settings ? createRunFiles({ root: runRoot(input.scratch) }).write(RUN_ID, { settings }) : undefined
  const base = input.base ?? process.env
  return {
    cwd: input.scratch,
    pathToClaudeCodeExecutable: claudeBinary(),
    env: buildSessionEnv({ base: { HOME: base['HOME'], PATH: base['PATH'], LANG: 'en_US.UTF-8' }, configDir: input.configDir }),
    settingSources: ['project', 'local'],
    ...(written?.settings ? { settings: written.settings } : {}),
    ...(route === 'flag' ? { extraArgs: { 'remote-control': null } } : {}),
    persistSession: false
  }
}

const runRoot = (scratch: string): string => join(scratch, 'run')

/** The local settings of route `local-false`: where a session with the source `local` reads it. */
export const localSettingsFile = (scratch: string): string => join(scratch, '.claude', 'settings.local.json')
const LOCAL_FALSE_CONTENT = JSON.stringify({ remoteControlAtStartup: false })

/**
 * Takes the files of `routeOptions` away: the run file (the folder `<scratch>/run/probe-rc`) and the local settings of route `local-false`, only when they still hold what the
 * probe wrote (a later route in the same scratch folder must not run with `false` in it), then the folder `.claude` when that is empty. Never throws.
 */
export function removeRouteFiles(scratch: string): void {
  createRunFiles({ root: runRoot(scratch) }).remove(RUN_ID)
  try {
    const file = localSettingsFile(scratch)
    if (existsSync(file) && readFileSync(file, 'utf8') === LOCAL_FALSE_CONTENT) {
      rmSync(file, { force: true })
      rmdirSync(join(scratch, '.claude'))
    }
  } catch {
    // the folder is not empty, or already gone: nothing more to take away
  }
}

export type ParsedArgs = { mode: 'live'; scratch?: string; route: RouteName; holdSeconds: number } | { mode: 'fixture' } | { error: string }

const USAGE = `usage: remote-control.mjs --live [<scratch>] [--route ${ROUTES.join('|')}] [--hold <0-${MAX_HOLD_SECONDS}>] (PROBE_CONFIG_DIR set) | --fixture`

/** `--live [<scratch>] [--route <name>] [--hold <seconds>]` or `--fixture`; anything else is `{ error }`. */
export function parseArgs(argv: readonly string[]): ParsedArgs {
  const [mode, ...rest] = argv
  if (mode === '--fixture') return rest.length === 0 ? { mode: 'fixture' } : { error: USAGE }
  if (mode !== '--live') return { error: USAGE }
  let scratch: string | undefined
  let route: RouteName = 'setting'
  let holdSeconds = DEFAULT_HOLD_SECONDS
  let i = 0
  if (rest[0] !== undefined && !rest[0].startsWith('--')) scratch = rest[i++]
  while (i < rest.length) {
    const flag = rest[i++]
    const value = rest[i++]
    if (flag === '--route') {
      if (!ROUTES.includes(value as RouteName)) return { error: `unknown route ${JSON.stringify(value ?? null)}; the routes are ${ROUTES.join(', ')}` }
      route = value as RouteName
    } else if (flag === '--hold') {
      if (value === undefined || !/^\d+$/.test(value) || Number(value) > MAX_HOLD_SECONDS) return { error: `--hold takes whole seconds from 0 to ${MAX_HOLD_SECONDS}` }
      holdSeconds = Number(value)
    } else {
      return { error: USAGE }
    }
  }
  return { mode: 'live', ...(scratch !== undefined ? { scratch } : {}), route, holdSeconds }
}

export interface Summary {
  /** The `subtype` of every system message, in order. */
  subtypes: string[]
  /** NAMES (never values) of init fields that contain `remote` or `bridge`. */
  initFieldNamesWithRemoteOrBridge: string[]
  /** `type` or `type/subtype` of each message after the first `result`, with a count (what the stream does with a phone-sent turn). Names only. */
  typesAfterResult: Record<string, number>
  /** The first `result` was not an error. */
  resultOk: boolean
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
export const REMOTE_FIELD = /remote|bridge/i

/** What the probe prints about a list of SDK messages: types, subtypes and field names, never a text. */
export function summarise(messages: readonly unknown[]): Summary {
  const subtypes: string[] = []
  const fields = new Set<string>()
  const typesAfterResult: Record<string, number> = {}
  let resultSeen = false
  let resultOk = false
  for (const message of messages) {
    if (!isRecord(message)) continue
    const type = String(message['type'])
    const subtype = typeof message['subtype'] === 'string' ? message['subtype'] : undefined
    if (resultSeen) {
      const key = subtype !== undefined ? `${type}/${subtype}` : type
      typesAfterResult[key] = (typesAfterResult[key] ?? 0) + 1
    }
    if (type === 'system') {
      subtypes.push(String(message['subtype']))
      if (message['subtype'] === 'init') for (const name of Object.keys(message)) if (REMOTE_FIELD.test(name)) fields.add(name)
    }
    if (type === 'result' && !resultSeen) {
      resultSeen = true
      resultOk = message['is_error'] !== true
    }
  }
  return { subtypes, initFieldNamesWithRemoteOrBridge: [...fields], typesAfterResult, resultOk }
}

/** A copy of an SDK message without any text: `type`, `subtype`, `is_error`, and the remote-ish field names of an init message (value `true`). */
export function reduceMessage(message: unknown): Record<string, unknown> {
  if (!isRecord(message)) return { type: 'unknown' }
  const out: Record<string, unknown> = { type: message['type'] }
  if (typeof message['subtype'] === 'string') out['subtype'] = message['subtype']
  if (typeof message['is_error'] === 'boolean') out['is_error'] = message['is_error']
  if (message['type'] === 'system' && message['subtype'] === 'init') for (const name of Object.keys(message)) if (REMOTE_FIELD.test(name)) out[name] = true
  return out
}

/**
 * A short text that is safe to print about a failure: whitespace collapsed, urls, `sk-` tokens and long opaque strings (32+ characters of token alphabet, so
 * session ids and keys; a path keeps its slashes and stays readable) replaced, cut at `max` characters. For stderr only, never for the A2 line.
 */
export function scrubDiagnostic(text: string, max = 300): string {
  const clean = text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/https?:\/\/\S+/gi, '<url>')
    .replace(/\b(?:sk|pk)-[A-Za-z0-9_-]{8,}/g, '<token>')
    .replace(/[A-Za-z0-9_+=-]{32,}/g, '<opaque>')
  return clean.length > max ? `${clean.slice(0, max)}…` : clean
}

/** The scrubbed `subtype: text` of an error `result` message (`is_error: true`), `undefined` for every other message: a success result never has its text printed. */
export function errorResultText(message: unknown): string | undefined {
  if (!isRecord(message) || message['type'] !== 'result' || message['is_error'] !== true) return undefined
  const errors = Array.isArray(message['errors']) ? message['errors'].filter((e): e is string => typeof e === 'string').join('; ') : ''
  const parts = [typeof message['subtype'] === 'string' ? message['subtype'] : '', typeof message['result'] === 'string' ? message['result'] : '', errors].filter(Boolean)
  return scrubDiagnostic(parts.join(': '))
}

/** Why a live run is refused in this environment, or `undefined`. A live run uses the real HOME, PATH and keychain, so a Claunes or Claude Code session must not start one. */
export function sessionRefusal(env: Record<string, string | undefined>): string | undefined {
  const marked = [env['CLAUNES_AGENTS_SESSION'] === '1' ? 'CLAUNES_AGENTS_SESSION' : '', env['CLAUDECODE'] ? 'CLAUDECODE' : ''].filter(Boolean)
  return marked.length > 0 ? `refusing: ${marked.join(' and ')} is set. Run this probe from a normal Terminal window, by hand.` : undefined
}

/** The number of lines with `caffeinate` in the text of `pmset -g assertions`. */
export const countCaffeinate = (text: string): number => text.split('\n').filter((line) => line.includes('caffeinate')).length

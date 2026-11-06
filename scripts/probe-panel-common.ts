/**
 * Shared helpers of the slice 17a probes (`scripts/probe-panel-*.ts`). Not a probe itself; it is bundled into each one.
 * Nothing here reads a token, a login or the real `~/.claude`, `~/.claunes`, `~/.clauth`: every path is checked against them first.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, relative, resolve, sep } from 'node:path'
import type { Options } from '@anthropic-ai/claude-agent-sdk'
import { buildSessionEnv } from '../src/main/profiles/env'

/** The bundled `claude` binary of the SDK (macOS arm64), as every other probe uses it. */
export const bin = join(process.cwd(), 'node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude')

/** Throws when `p` is, is inside or contains one of the real locations (the overlap test of `probe-usage.ts`). */
export function refuseReal(p: string): string {
  const abs = resolve(p)
  for (const real of [join(homedir(), '.claude'), join(homedir(), '.claunes'), join(homedir(), '.clauth')]) {
    if (abs === real || abs.startsWith(real + sep) || real.startsWith(abs + sep)) throw new Error(`refusing ${abs}: it overlaps ${real}`)
  }
  return abs
}

export interface Fixture {
  root: string
  /** Stands in for an account's config dir (`CLAUDE_CONFIG_DIR`). Empty: no login. */
  account: string
  home: string
  cwd: string
  options: Options
}

/** A scratch folder with an empty account dir, a HOME and a cwd. Wipes `root` first. */
export function makeFixture(rootArg: string): Fixture {
  const root = refuseReal(rootArg)
  rmSync(root, { recursive: true, force: true })
  const account = join(root, 'account')
  const home = join(root, 'home')
  const cwd = join(root, 'cwd')
  for (const d of [account, home, cwd]) mkdirSync(d, { recursive: true })
  const options: Options = {
    cwd,
    pathToClaudeCodeExecutable: bin,
    env: buildSessionEnv({ base: { HOME: home, PATH: '/usr/bin:/bin' }, configDir: account }),
    settingSources: []
  }
  return { root, account, home, cwd, options }
}

/** A prompt that never yields: the process starts and answers control requests, and no model call is made. */
export function neverPrompt(): AsyncIterable<never> {
  return (async function* () {
    await new Promise(() => {})
  })()
}

export interface Timed<T> {
  ms: number
  /** `answered` = resolved, `rejected` = threw, `pending` = nothing within `limitMs`. */
  outcome: 'answered' | 'rejected' | 'pending'
  value?: T
  error?: string
}

/** Runs a call and reports how it ended within `limitMs`. A pending call is left running; `settled` tells when it ends later. */
export async function timed<T>(call: () => Promise<T>, limitMs: number, onLate?: (late: { ms: number; outcome: 'answered' | 'rejected'; error?: string }) => void): Promise<Timed<T>> {
  const started = Date.now()
  const pending = Symbol('pending')
  const run = call().then(
    (value) => ({ kind: 'ok' as const, value }),
    (e: unknown) => ({ kind: 'err' as const, error: e instanceof Error ? e.message.slice(0, 240) : String(e).slice(0, 240) })
  )
  const first = await Promise.race([run, new Promise<typeof pending>((r) => setTimeout(() => r(pending), limitMs))])
  if (first === pending) {
    void run.then((r) => onLate?.({ ms: Date.now() - started, outcome: r.kind === 'ok' ? 'answered' : 'rejected', ...(r.kind === 'err' ? { error: r.error } : {}) }))
    return { ms: limitMs, outcome: 'pending' }
  }
  return first.kind === 'ok' ? { ms: Date.now() - started, outcome: 'answered', value: first.value } : { ms: Date.now() - started, outcome: 'rejected', error: first.error }
}

/** sha-256 of every file under `dir` (relative path -> hash). A missing dir answers `{}`. */
export function hashTree(dir: string): Record<string, string> {
  const out: Record<string, string> = {}
  if (!existsSync(dir)) return out
  const walk = (d: string): void => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name)
      const s = statSync(p)
      if (s.isDirectory()) walk(p)
      else out[relative(dir, p)] = createHash('sha256').update(readFileSync(p)).digest('hex').slice(0, 16)
    }
  }
  walk(dir)
  return out
}

/** Lines that say what changed between two `hashTree` answers. */
export function diffTrees(before: Record<string, string>, after: Record<string, string>): string[] {
  const lines: string[] = []
  for (const k of Object.keys(after)) {
    if (!(k in before)) lines.push(`added    ${k}`)
    else if (before[k] !== after[k]) lines.push(`changed  ${k}`)
  }
  for (const k of Object.keys(before)) if (!(k in after)) lines.push(`removed  ${k}`)
  return lines
}

export const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

let failed = 0
/** Prints PASS/FAIL. A failed `fatal` check makes the exit code 1. */
export function check(name: string, ok: boolean, detail = '', fatal = true): void {
  if (!ok && fatal) failed += 1
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
export const exitCode = (): number => (failed === 0 ? 0 : 1)

/** Replaces the scratch root in a text so output holds no machine paths. */
export const scrub = (text: string, root: string): string => text.split(root).join('<scratch>').split(homedir()).join('~')

/**
 * Shared helpers of the slice 17a probes (`scripts/probe-panel-*.ts`). Not a probe itself; it is bundled into each one.
 * Nothing here reads a token, a login or the real `~/.claude`, `~/.claunes`, `~/.clauth`: every path is checked against them first.
 */
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import type { Options } from '@anthropic-ai/claude-agent-sdk'
import { buildSessionEnv } from '../src/main/profiles/env'

/** The bundled `claude` binary of the SDK (macOS arm64), as every other probe uses it. */
export const bin = join(process.cwd(), 'node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude')

/** A fixture root that holds this file was made by a probe; only such a folder (or an empty one) may be wiped and reused. */
export const FIXTURE_MARKER = '.probe-panel-fixture'

/** macOS volumes are case-insensitive by default, so every comparison of paths is case-folded. */
const fold = (p: string): string => p.toLowerCase()
const within = (child: string, parent: string): boolean => {
  const c = fold(child)
  const p = fold(parent)
  return c === p || c.startsWith(p.endsWith(sep) ? p : p + sep)
}

/** `realpath` of the longest existing prefix of `p` (symlinks resolved, also when `p` itself does not exist yet) plus the missing rest. A dangling symlink is refused. */
export function realResolve(p: string): string {
  let cur = resolve(p)
  const rest: string[] = []
  for (;;) {
    let exists = true
    try {
      lstatSync(cur)
    } catch {
      exists = false
    }
    if (exists) {
      let real: string
      try {
        real = realpathSync.native(cur)
      } catch {
        throw new Error(`refusing ${p}: ${cur} is a symlink that leads nowhere`)
      }
      return join(real, ...rest.reverse())
    }
    const parent = dirname(cur)
    if (parent === cur) return join(cur, ...rest.reverse())
    rest.push(basename(cur))
    cur = parent
  }
}

/** Where a probe may work (`scratchRoots`) and what it must never touch (`real`). Parameters so a self-test can use stand-ins. */
export interface Where {
  scratchRoots: string[]
  real: string[]
}
export function defaultWhere(): Where {
  const home = homedir()
  const real = ['.claude', '.claunes', '.clauth', '.claude.json'].map((n) => join(home, n))
  return {
    // `os.tmpdir()` and `/tmp` (macOS: /private/tmp), each resolved.
    scratchRoots: [...new Set([tmpdir(), '/tmp'].map(realResolve))],
    real: [...new Set([...real, ...real.map(realResolve)])]
  }
}

/**
 * Returns the resolved path of `p` when it is STRICTLY inside a scratch root (the temp dir) after symlinks are resolved and
 * compared case-folded, and neither is, is inside, nor contains one of the real locations (`~/.claude`, `~/.claunes`, `~/.clauth`,
 * `~/.claude.json`). Throws otherwise. Never writes or deletes anything. Used for every path of every probe, also on the manual paths.
 */
export function checkScratchPath(p: string, where: Where = defaultWhere()): string {
  const real = realResolve(p)
  if (!where.scratchRoots.some((r) => fold(real) !== fold(r) && within(real, r))) throw new Error(`refusing ${p}: it is not strictly inside the temp dir (${where.scratchRoots.join(', ')}); resolved to ${real}`)
  for (const r of where.real) if (within(real, r) || within(r, real)) throw new Error(`refusing ${p}: it overlaps ${r}`)
  return real
}

/**
 * `checkScratchPath` plus: an existing root must be a real directory (not a symlink) that is empty or holds `FIXTURE_MARKER`.
 * A non-empty folder without the marker is refused, so a probe can never wipe a folder it did not create. Writes nothing.
 */
export function checkFixtureRoot(p: string, where: Where = defaultWhere()): string {
  const real = checkScratchPath(p, where)
  let st
  try {
    st = lstatSync(resolve(p))
  } catch {
    return real // does not exist yet: fine
  }
  if (st.isSymbolicLink()) throw new Error(`refusing ${p}: it is a symlink`)
  if (!st.isDirectory()) throw new Error(`refusing ${p}: it is not a directory`)
  const entries = readdirSync(real)
  if (entries.length > 0 && !entries.includes(FIXTURE_MARKER)) throw new Error(`refusing ${p}: it is not empty and was not made by a probe (no ${FIXTURE_MARKER})`)
  return real
}

/** For the manual paths (a config dir and a work dir the probe does not wipe): the same check, nothing else. */
export const refuseReal = (p: string): string => checkScratchPath(p)

/**
 * The manual probes use the real HOME, PATH and keychain, so a session must not run them. Refuses when `CLAUNES_AGENTS_SESSION=1`
 * (set by `buildSessionEnv`: a Claunes session's process and its Bash tool, and the shell of an app terminal tab; the rule of
 * `scripts/deploy.sh:56`) or when `CLAUDECODE` is set (Claude Code sets it for the commands its Bash tool runs, so a plain `claude`
 * session in a terminal is refused too). A Terminal window in which waldo types the command carries neither.
 */
export function refuseInSession(): void {
  const marked = ['CLAUNES_AGENTS_SESSION', 'CLAUDECODE'].filter((n) => (n === 'CLAUDECODE' ? process.env[n] !== undefined && process.env[n] !== '' : process.env[n] === '1'))
  if (marked.length > 0) {
    throw new Error(`refusing: ${marked.join(' and ')} is set (this runs inside a Claunes session, a terminal tab of the app or a Claude Code session). Run this probe from a normal Terminal window, by waldo.`)
  }
}

export interface Fixture {
  root: string
  /** Stands in for an account's config dir (`CLAUDE_CONFIG_DIR`). Empty: no login. */
  account: string
  home: string
  cwd: string
  /** Holds the stub `security` and its call log. Not part of what the probes compare. */
  stubs: string
  stubLog: string
  options: Options
}

/**
 * A scratch folder with an empty account dir, a HOME, a cwd and a STUB `security` first on PATH. The CLI runs `security` through
 * PATH for its secure storage (docs/SDK-FACTS.md, "Account extensions (slice 19a)"); the stub exits 44 (item not found), so the
 * CLI falls back to a plaintext `<account>/.credentials.json` and the real keychain is never called (decision 114). It logs the
 * sub-command only (`$1`), never the arguments, which could hold a value. Wipes `root` first, after `checkFixtureRoot`.
 */
export function makeFixture(rootArg: string, where?: Where): Fixture {
  const root = checkFixtureRoot(rootArg, where)
  // The root is spliced into `PATH` (`<root>/stubs:/usr/bin:/bin`) and into the stub script: a colon would split PATH and let the real
  // `security` come first, a quote or a line break would break the script.
  if (/['":\n\r]/.test(root)) throw new Error(`refusing ${root}: a colon, a quote or a line break in the path`)
  rmSync(root, { recursive: true, force: true })
  const account = join(root, 'account')
  const home = join(root, 'home')
  const cwd = join(root, 'cwd')
  const stubs = join(root, 'stubs')
  for (const d of [account, home, cwd, stubs]) mkdirSync(d, { recursive: true })
  writeFileSync(join(root, FIXTURE_MARKER), 'made by scripts/probe-panel-*.ts; safe to delete\n')
  const stubLog = join(stubs, 'security-calls.log')
  writeFileSync(join(stubs, 'security'), `#!/bin/sh\necho "$1" >> '${stubLog}'\nexit 44\n`, { mode: 0o755 })
  const options: Options = {
    cwd,
    pathToClaudeCodeExecutable: bin,
    env: buildSessionEnv({ base: { HOME: home, PATH: `${stubs}:/usr/bin:/bin`, TMPDIR: join(root, 'tmp') }, configDir: account }),
    settingSources: []
  }
  mkdirSync(join(root, 'tmp'), { recursive: true })
  const path = options.env?.['PATH'] ?? ''
  if (path.split(':')[0] !== stubs) throw new Error('the stub security is not first on PATH')
  return { root, account, home, cwd, stubs, stubLog, options }
}

/** How often the stub `security` was called, by sub-command (the log holds `$1` only). */
export function stubCalls(fx: Fixture): { total: number; bySub: Record<string, number> } {
  const bySub: Record<string, number> = {}
  const lines = existsSync(fx.stubLog) ? readFileSync(fx.stubLog, 'utf8').split('\n').filter(Boolean) : []
  for (const l of lines) bySub[l] = (bySub[l] ?? 0) + 1
  return { total: lines.length, bySub }
}
/** Fatal when the stub was never called: the CLI may have stopped using PATH for `security`, and then the stub protects nothing. */
export function checkStubUsed(fx: Fixture): void {
  const c = stubCalls(fx)
  check('the stub security was called at least once (the CLI still reaches `security` through PATH)', c.total > 0, `${c.total} call(s)`)
}
export function printStub(fx: Fixture, label: string): number {
  const c = stubCalls(fx)
  console.log(`stub security (${label}): ${c.total} call(s)${c.total ? ' ' + JSON.stringify(c.bySub) : ''}; the real /usr/bin/security is behind it on PATH and the stub never forwards`)
  return c.total
}

/** Files the CLI writes for its own housekeeping, and the stub's log: not what a probe is looking for. */
export const isNoise = (line: string): boolean => /^(account\/(sessions|plugins\/store)\/|stubs\/|tmp\/)|\/Library\/Caches\//.test(line.split(/\s+/).slice(1).join(' '))

/** Structure of a JSON value: paths and types, NEVER a string or number value. A key after `|` (a hash) is shown as `<hash>`. */
export function describeShape(node: unknown, path = '$', depth = 0): string[] {
  if (Array.isArray(node)) return [`${path}: array(${node.length})`]
  if (isObject(node)) {
    const out = [`${path}: object{${Object.keys(node).map(maskKey).join(', ')}}`]
    if (depth < 3) {
      for (const [k, v] of Object.entries(node)) {
        if (isObject(v) || Array.isArray(v)) out.push(...describeShape(v, `${path}.${maskKey(k)}`, depth + 1))
        else out.push(`${path}.${maskKey(k)}: ${v === null ? 'null' : typeof v}`)
      }
    }
    return out
  }
  return [`${path}: ${node === null ? 'null' : typeof node}`]
}
const maskKey = (k: string): string => (k.includes('|') ? `${k.split('|')[0]}|<hash>` : k)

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

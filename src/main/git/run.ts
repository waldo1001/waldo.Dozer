import { spawn } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import { posix, win32 } from 'node:path'
import { loginShellPathNow } from '../profiles/loginShell'

/** Slice 57 (P1, amends decision 486): the user's git, hardened, for the open space and the diff window only. */
export type GitResult = { kind: 'ok'; stdout: Buffer; truncated: boolean } | { kind: 'missing' } | { kind: 'failed'; reason: string; exitCode?: number }

const REASON_MAX = 200

/**
 * Switches off everything in a repo's own config that makes git run a program (fsmonitor, hooks, pager) and the optional index writes.
 * Residual risk accepted in P1: a repo-local `filter.<name>.clean` (e.g. git-lfs) can still run during `status`.
 */
export const HARDEN: readonly string[] = [
  '-c', 'core.fsmonitor=false',
  '-c', 'core.untrackedCache=false',
  '-c', 'core.hooksPath=/dev/null',
  '-c', 'color.ui=false',
  '-c', 'core.quotePath=false',
  '-c', 'core.pager=cat',
  '--no-optional-locks'
]

function isExecutable(file: string): boolean {
  try {
    if (!statSync(file).isFile()) return false
    accessSync(file, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/**
 * First `git` on `path`. Windows: PATH entries split on `;` (a `C:\` entry holds a colon) and the file is `git.exe`; elsewhere `:` and `git`.
 * `platform` and `executable` are for tests.
 */
export function findGit(path: string | undefined, platform: NodeJS.Platform = process.platform, executable: (file: string) => boolean = isExecutable): string | undefined {
  const windows = platform === 'win32'
  const joinPath = windows ? win32.join : posix.join
  const name = windows ? 'git.exe' : 'git'
  for (const dir of (path ?? '').split(windows ? ';' : ':')) {
    if (dir && executable(joinPath(dir, name))) return joinPath(dir, name)
  }
  return undefined
}

function firstLine(text: string): string | undefined {
  return text
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.length > 0)
}

/**
 * B1. `git` through execve (no shell) with exactly this environment: PATH, HOME, USER, LANG, TMPDIR when set, plus four fixed variables.
 * stdout is capped at `maxBytes` (then SIGKILL, `ok` with `truncated`); stderr keeps its first non-empty line only. Never rejects, never throws.
 * `deps.git` (an executable path) and `deps.path` (the PATH to look `git` up in) are for tests.
 */
export function runGit(cwd: string, args: string[], opts: { timeoutMs: number; maxBytes: number }, deps: { git?: string; path?: string } = {}): Promise<GitResult> {
  return new Promise((resolve) => {
    const path = deps.path ?? loginShellPathNow() ?? process.env['PATH']
    const exe = deps.git !== undefined ? (isExecutable(deps.git) ? deps.git : undefined) : findGit(path)
    if (exe === undefined) return resolve({ kind: 'missing' })
    const env: Record<string, string> = {}
    if (path) env['PATH'] = path
    for (const key of ['HOME', 'USER', 'LANG', 'TMPDIR']) {
      const value = process.env[key]
      if (value !== undefined) env[key] = value
    }
    env['GIT_TERMINAL_PROMPT'] = '0'
    env['GIT_OPTIONAL_LOCKS'] = '0'
    env['GIT_PAGER'] = 'cat'
    env['LC_ALL'] = 'C'

    let settled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const settle = (result: GitResult): void => {
      if (settled) return
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      resolve(result)
    }
    let child
    try {
      child = spawn(exe, [...HARDEN, ...args], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (error) {
      return resolve({ kind: 'failed', reason: String(error instanceof Error ? error.message : error).slice(0, REASON_MAX) })
    }
    timer = setTimeout(() => {
      child.kill('SIGKILL')
      settle({ kind: 'failed', reason: 'timed out' })
    }, opts.timeoutMs)

    const chunks: Buffer[] = []
    let size = 0
    child.stdout.on('data', (chunk: Buffer) => {
      if (settled) return
      chunks.push(chunk)
      size += chunk.length
      if (size > opts.maxBytes) {
        child.kill('SIGKILL')
        settle({ kind: 'ok', stdout: Buffer.concat(chunks), truncated: true })
      }
    })
    let stderr = ''
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < 4096) stderr += chunk.toString('utf8')
    })
    child.on('error', (error: NodeJS.ErrnoException) => {
      settle(error.code === 'ENOENT' ? { kind: 'missing' } : { kind: 'failed', reason: error.message.slice(0, REASON_MAX) })
    })
    child.on('close', (code) => {
      if (code === 0) settle({ kind: 'ok', stdout: Buffer.concat(chunks), truncated: false })
      else settle({ kind: 'failed', reason: (firstLine(stderr) ?? `git exited with code ${code ?? 'unknown'}`).slice(0, REASON_MAX), ...(code === null ? {} : { exitCode: code }) })
    })
  })
}

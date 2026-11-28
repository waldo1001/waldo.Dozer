import { spawn } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import { posix, win32 } from 'node:path'
import { WINDOWS_KEPT_ENV_NAMES } from '../profiles/env'

export const GH_LOOKUP_MS = 30_000
export const GH_DOWNLOAD_MS = 900_000

const REASON_MAX = 200
const OUTPUT_MAX = 1_000_000

/**
 * B5: the environment of `gh`, and nothing else. Claunes never reads, logs or passes a token: `gh` uses its own login.
 * `loginPath` is the login shell's PATH (else the process PATH).
 */
export function updateGhEnv(loginPath: string | undefined, base: NodeJS.ProcessEnv, platform: NodeJS.Platform): Record<string, string> {
  const env: Record<string, string> = {}
  if (platform === 'win32') {
    // Slice 118 B7: the Windows system names of the session env, the PATH and the flags; never a token.
    for (const key of WINDOWS_KEPT_ENV_NAMES) {
      const value = base[key]
      if (value !== undefined) env[key] = value
    }
    const winPath = base['PATH'] ?? base['Path']
    if (winPath) env['PATH'] = winPath
    env['GH_PROMPT_DISABLED'] = '1'
    env['GH_NO_UPDATE_NOTIFIER'] = '1'
    env['NO_COLOR'] = '1'
    return env
  }
  for (const key of ['HOME', 'USER', 'LOGNAME', 'LANG', 'TMPDIR']) {
    const value = base[key]
    if (value !== undefined) env[key] = value
  }
  const path = loginPath || base['PATH']
  if (path) env['PATH'] = path
  env['GH_PROMPT_DISABLED'] = '1'
  env['GH_NO_UPDATE_NOTIFIER'] = '1'
  env['NO_COLOR'] = '1'
  return env
}

/** `reason` is for the status only; the log gets `exitCode` (B5: only the tag and the exit code are logged). */
export type GhResult = { kind: 'ok'; stdout: string } | { kind: 'missing' } | { kind: 'failed'; reason: string; exitCode?: number }

function isExecutable(file: string): boolean {
  try {
    if (!statSync(file).isFile()) return false
    accessSync(file, constants.X_OK)
    return true
  } catch {
    return false
  }
}

function isFile(file: string): boolean {
  try {
    return statSync(file).isFile()
  } catch {
    return false
  }
}

/**
 * A bare name is looked up in the PATH of the given environment; a path is used as it is. On win32 (slice 118 B7) the PATH is split on `;`,
 * a name with `\`, `/` or a drive letter is used as given, and a bare name is tried as `<dir>\<name>.exe` (`.exe` only). `exists` is for tests.
 */
export function resolveExecutable(name: string, path: string | undefined, platform: NodeJS.Platform, exists?: (file: string) => boolean): string | undefined {
  if (platform === 'win32') {
    const ok = exists ?? isFile
    if (/[\\/]/.test(name) || /^[A-Za-z]:/.test(name)) return ok(name) ? name : undefined
    for (const dir of (path ?? '').split(';')) {
      if (dir && ok(win32.join(dir, `${name}.exe`))) return win32.join(dir, `${name}.exe`)
    }
    return undefined
  }
  const ok = exists ?? isExecutable
  if (name.includes('/')) return ok(name) ? name : undefined
  for (const dir of (path ?? '').split(':')) {
    if (dir && ok(posix.join(dir, name))) return posix.join(dir, name)
  }
  return undefined
}

function firstLine(text: string): string | undefined {
  return text
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.length > 0)
}

/** B4-B6. Runs `gh` through execve (no shell) with the given environment; never rejects. Only the exit code and the first stderr line are kept. */
export function runGh(args: string[], opts: { gh: string; env: Record<string, string>; timeoutMs: number; cwd: string; platform: NodeJS.Platform }): Promise<GhResult> {
  return new Promise((resolve) => {
    const exe = resolveExecutable(opts.gh, opts.env['PATH'], opts.platform)
    if (!exe) return resolve({ kind: 'missing' })
    let settled = false
    const settle = (result: GhResult): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(result)
    }
    let child
    try {
      child = spawn(exe, args, { env: opts.env, cwd: opts.cwd, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    } catch (error) {
      return resolve({ kind: 'failed', reason: String(error instanceof Error ? error.message : error).slice(0, REASON_MAX) })
    }
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      settle({ kind: 'failed', reason: 'timed out' })
    }, opts.timeoutMs)
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk: Buffer) => {
      if (stdout.length < OUTPUT_MAX) stdout += chunk.toString('utf8')
    })
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < OUTPUT_MAX) stderr += chunk.toString('utf8')
    })
    child.on('error', (error: NodeJS.ErrnoException) => {
      settle(error.code === 'ENOENT' ? { kind: 'missing' } : { kind: 'failed', reason: error.message.slice(0, REASON_MAX) })
    })
    child.on('close', (code) => {
      if (code === 0) settle({ kind: 'ok', stdout })
      else settle({ kind: 'failed', reason: (firstLine(stderr) ?? `gh exited with code ${code ?? 'unknown'}`).slice(0, REASON_MAX), ...(code === null ? {} : { exitCode: code }) })
    })
  })
}

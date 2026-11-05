import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { createRequire } from 'node:module'
import { resolveBundledBinary } from './bundledBinary'

const require = createRequire(__filename)

export interface CliResult {
  code: number | null
  stdout: string
  stderr: string
}

export interface CliRunner {
  /** Runs the bundled `claude` with the given env (already scrubbed) and waits for it. Never throws on non-zero exit. */
  run(args: string[], env: Record<string, string>, options?: { timeoutMs?: number; cwd?: string }): Promise<CliResult>
  /** Starts a long-running command (e.g. auth login) and returns the process for the caller to watch. stdin is a pipe: the caller writes to it (a pasted login code) or leaves it open. */
  start(args: string[], env: Record<string, string>, options?: { cwd?: string }): ChildProcess
}

export function bundledClaudePath(): string {
  return resolveBundledBinary((request) => require.resolve(request))
}

export const cliRunner: CliRunner = {
  run(args, env, options = {}) {
    return new Promise((resolve) => {
      execFile(
        bundledClaudePath(),
        args,
        { env, cwd: options.cwd, timeout: options.timeoutMs ?? 60_000, maxBuffer: 16 * 1024 * 1024 },
        (error, stdout, stderr) => {
          const code = error && 'code' in error && typeof error.code === 'number' ? error.code : error ? null : 0
          resolve({ code, stdout: String(stdout), stderr: String(stderr) })
        }
      )
    })
  },
  start(args, env, options = {}) {
    return spawn(bundledClaudePath(), args, { env, cwd: options.cwd, stdio: ['pipe', 'pipe', 'pipe'] })
  }
}

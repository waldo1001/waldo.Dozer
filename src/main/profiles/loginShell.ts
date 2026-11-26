import { execFile } from 'node:child_process'

let cached: Promise<string | undefined> | undefined
let resolved: string | undefined

/** Runs the user's login shell once and returns its PATH, or undefined when that fails or takes over 5 s. */
export function captureLoginShellPath(shell: string | undefined = process.env['SHELL'] || '/bin/zsh'): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(shell, ['-ilc', 'echo -n "$PATH"'], { timeout: 5000, env: { HOME: process.env['HOME'] ?? '', USER: process.env['USER'] ?? '', SHELL: shell } }, (error, stdout) => {
      const value = String(stdout).trim()
      resolve(error || !value ? undefined : value)
    })
  })
}

/** Cached for the life of the app (slice 06 passes this to buildSessionEnv as loginShellPath). */
export function getLoginShellPath(): Promise<string | undefined> {
  // Windows: a GUI app inherits the user's PATH; a login shell (Git Bash when SHELL is set) would answer with a POSIX-style PATH no lookup can use.
  cached ??= process.platform === 'win32' ? Promise.resolve(undefined) : captureLoginShellPath().then((value) => (resolved = value))
  return cached
}

/** Synchronous view for callers that cannot await (slice 03). Starts the capture; undefined until it has finished. */
export function loginShellPathNow(): string | undefined {
  void getLoginShellPath()
  return resolved
}

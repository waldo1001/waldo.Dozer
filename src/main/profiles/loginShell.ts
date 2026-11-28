import { execFile } from 'node:child_process'

let cached: Promise<string | undefined> | undefined
let resolved: string | undefined

/** Runs the user's login shell once and returns its PATH, or undefined when that fails or takes over 5 s. */
export function captureLoginShellPath(
  shell: string | undefined = process.env['SHELL'] || '/bin/zsh',
  platform: NodeJS.Platform = process.platform
): Promise<string | undefined> {
  // Slice 116 (B6, P7): Windows has no login shell to ask; callers use the app's own PATH.
  if (platform === 'win32') return Promise.resolve(undefined)
  return new Promise((resolve) => {
    execFile(shell, ['-ilc', 'echo -n "$PATH"'], { timeout: 5000, env: { HOME: process.env['HOME'] ?? '', USER: process.env['USER'] ?? '', SHELL: shell } }, (error, stdout) => {
      const value = String(stdout).trim()
      resolve(error || !value ? undefined : value)
    })
  })
}

/** Cached for the life of the app (slice 06 passes this to buildSessionEnv as loginShellPath). */
export function getLoginShellPath(): Promise<string | undefined> {
  cached ??= captureLoginShellPath().then((value) => (resolved = value))
  return cached
}

/** Synchronous view for callers that cannot await (slice 03). Starts the capture; undefined until it has finished. */
export function loginShellPathNow(): string | undefined {
  void getLoginShellPath()
  return resolved
}

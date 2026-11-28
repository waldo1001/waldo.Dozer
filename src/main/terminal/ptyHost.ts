import { createRequire } from 'node:module'

const require = createRequire(__filename)

/** The part of node-pty's `IPty` this app uses. Tests inject a fake through `SpawnPty`. */
export interface PtyLike {
  readonly pid: number
  /** The foreground process name (`zsh` or `-zsh` while idle, the command's name while one runs). */
  readonly process: string
  write(data: string): void
  resize(cols: number, rows: number): void
  kill(signal?: string): void
  onData(cb: (data: string) => void): { dispose(): void }
  onExit(cb: (e: { exitCode: number; signal?: number }) => void): { dispose(): void }
}

export type SpawnPty = (
  file: string,
  args: string[],
  opts: { name: string; cols: number; rows: number; cwd: string; env: Record<string, string> }
) => PtyLike

/**
 * The only place that loads node-pty. It is required on the first spawn, so a missing native build cannot stop the app from
 * starting: the terminal tab reports the error instead (docs/SDK-FACTS.md, "Terminal (slice 24a)").
 */
export const realSpawnPty: SpawnPty = (file, args, opts) => {
  const nodePty = require('node-pty') as typeof import('node-pty')
  // Slice 116 (P12): on Windows the bundled ConPTY (the packaging slice ships build/Release/conpty/ unpacked).
  return nodePty.spawn(file, args, process.platform === 'win32' ? { ...opts, useConptyDll: true } : opts)
}

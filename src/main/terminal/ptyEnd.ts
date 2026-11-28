import type { PtyLike } from './ptyHost'

const ended = new WeakSet<object>()

/**
 * Slice 116 (B5): node-pty throws on `kill(signal)` on Windows, where one `kill()` ends the shell; a later SIGKILL request does nothing more
 * (a second `kill()` would only start another console-list helper). Elsewhere the signal goes through.
 */
export function endPty(pty: Pick<PtyLike, 'kill'>, platform: NodeJS.Platform, signal: 'SIGHUP' | 'SIGKILL'): void {
  if (platform !== 'win32') return pty.kill(signal)
  if (signal === 'SIGKILL' && ended.has(pty)) return
  ended.add(pty)
  pty.kill()
}

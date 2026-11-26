import { chmodSync, readdirSync, rmSync, lstatSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Removes a temp tree that holds a git repository. Git marks its objects and packs read-only, which Windows refuses to unlink (EPERM);
 * the read-only bit is cleared first, then the tree goes. Elsewhere the plain `rmSync` is enough and runs alone. Temp dirs only.
 */
export function rmGitTree(path: string): void {
  if (process.platform === 'win32') clearReadOnly(path)
  rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
}

function clearReadOnly(path: string): void {
  let stat
  try {
    stat = lstatSync(path)
  } catch {
    return
  }
  if (stat.isSymbolicLink()) return
  try {
    chmodSync(path, 0o666)
  } catch {
    // best effort: rmSync below reports what is left
  }
  if (stat.isDirectory()) for (const name of readdirSync(path)) clearReadOnly(join(path, name))
}

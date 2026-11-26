import { lstatSync, realpathSync } from 'node:fs'
import { parse, sep } from 'node:path'
import { resolveDeep } from '../platform/homeGuard'

export const TRASH_REFUSED = 'This folder cannot be moved to the Trash.'

export interface TrashGuardDeps {
  home: string
  /** `claunesHome()`, `~/.claude`, `~/.codex`, `~/.copilot`, `~/.clauth`, the chat folder: the folder, what lies inside it and what contains it are refused. */
  protectedDirs: string[]
  /** The app bundle (`CLAUNES_AGENTS_APP`) and `process.execPath`: the path itself and what contains it are refused. */
  appPaths: string[]
  realpath?: (p: string) => string
  lstat?: (p: string) => { isDirectory(): boolean } | null
}

function defaultLstat(path: string): { isDirectory(): boolean } | null {
  try {
    return lstatSync(path)
  } catch {
    return null
  }
}

/**
 * Slice 90 (B4, P16): null when a space folder may go to the Trash, else the one refusal text. Both sides go through `resolveDeep` and are
 * compared lowercased on whole path segments (`.claude-work` is not inside `.claude`). A symlink and a file are never trashed.
 */
export function trashRefusal(path: string, deps: TrashGuardDeps): string | null {
  const realpath = deps.realpath ?? realpathSync.native
  const lstat = deps.lstat ?? defaultLstat
  const resolve = (p: string): string => resolveDeep(p, realpath).toLowerCase()
  const inside = (child: string, parent: string): boolean => child.startsWith(parent.endsWith(sep) ? parent : parent + sep)
  const target = resolve(path)
  if (target === parse(target).root.toLowerCase()) return TRASH_REFUSED
  const home = resolve(deps.home)
  if (target === home || inside(home, target)) return TRASH_REFUSED
  for (const dir of deps.protectedDirs) {
    const d = resolve(dir)
    if (target === d || inside(target, d) || inside(d, target)) return TRASH_REFUSED
  }
  for (const app of deps.appPaths) {
    const a = resolve(app)
    if (target === a || inside(a, target)) return TRASH_REFUSED
  }
  const stat = lstat(path)
  if (stat !== null && !stat.isDirectory()) return TRASH_REFUSED
  return null
}

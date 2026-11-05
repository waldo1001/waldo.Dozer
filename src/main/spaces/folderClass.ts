import { statSync } from 'node:fs'

/** Decision 112: what a folder is to the Spaces sidebar. */
export type FolderClass = { kind: 'repo' } | { kind: 'worktree'; parent: string } | { kind: 'other' }

export interface ClassifyDeps {
  hasGitDir(path: string): boolean
  tempRoots: readonly string[]
}

const WORKTREE = /^(.+)\/\.claude\/worktrees\/[^/]+$/

/** `<parent>/.claude/worktrees/<name>`, exactly one segment after `worktrees`; null otherwise. Lexical, the folder may be gone. */
export function claudeWorktreeParent(path: string): string | null {
  const match = WORKTREE.exec(path)
  return match ? match[1]! : null
}

/** Equal to or under a temp root, or a `.cache` path segment. Lexical, case-sensitive, symlinks are not resolved. */
export function isTempOrCache(path: string, tempRoots: readonly string[]): boolean {
  if (tempRoots.some((root) => path === root || path.startsWith(`${root}/`))) return true
  return path.split('/').some((segment) => segment === '.cache')
}

/** B2. `path` is normalised. Only `hasGitDir` touches the filesystem, and only after the lexical rules. */
export function classifyFolder(path: string, deps: ClassifyDeps): FolderClass {
  const parent = claudeWorktreeParent(path)
  if (parent !== null) return { kind: 'worktree', parent }
  if (isTempOrCache(path, deps.tempRoots)) return { kind: 'other' }
  if (deps.hasGitDir(path)) return { kind: 'repo' }
  return { kind: 'other' }
}

/** `<path>/.git` is a directory (a symlink is followed); false on any error. A `.git` file is not a repo root. */
export function hasGitDirectory(path: string): boolean {
  try {
    return statSync(`${path === '/' ? '' : path}/.git`).isDirectory()
  } catch {
    return false
  }
}

/** B3: the fixed temp roots plus the OS temp dir, without duplicates; a broken TMPDIR (empty, `/` or the home folder) adds nothing. */
export function defaultTempRoots(tmp: string, home: string): string[] {
  const roots = ['/private/tmp', '/tmp', '/private/var/folders', '/var/folders']
  const extra = tmp.length > 1 ? tmp.replace(/\/+$/, '') : tmp
  const homeDir = home.length > 1 ? home.replace(/\/+$/, '') : home
  if (extra !== '' && extra !== '/' && extra !== homeDir && !roots.includes(extra)) roots.push(extra)
  return roots
}

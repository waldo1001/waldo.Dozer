import { basename } from 'node:path'

/**
 * Slice 17b (decisions 134-136): where a path may be read from. Pure over real paths (after `fs.realpath`), so a link cannot lead out.
 * `refused` outranks everything: the token rule beats reach.
 */
export type PathClass = 'project' | 'granted' | 'refused' | 'outside'

export interface BoundaryContext {
  /** Real path of the session's project folder. */
  projectReal: string
  /** Real paths the chat mentioned (decision 134, 154). */
  grants: ReadonlySet<string>
  /** Real paths of the locations of decision 136 (each root also in its unresolved form, so a missing one still matches). */
  refusedRoots: readonly string[]
}

/** `child` is `parent` or below it, by whole path segments. */
export function isInside(child: string, parent: string): boolean {
  if (parent === '/') return child.startsWith('/')
  return child === parent || child.startsWith(parent + '/')
}

export function classifyPath(realPath: string, context: BoundaryContext): PathClass {
  if (basename(realPath) === '.credentials.json' || context.refusedRoots.some((root) => isInside(realPath, root))) return 'refused'
  if (isInside(realPath, context.projectReal)) return 'project'
  if (context.grants.has(realPath)) return 'granted'
  return 'outside'
}

/** Decision 135: a file that runs when opened (an execute bit, or one of these types) gets Reveal only. */
const LAUNCHABLE_EXTENSIONS: ReadonlySet<string> = new Set(
  ['.app', '.command', '.tool', '.terminal', '.sh', '.zsh', '.bash', '.pkg', '.mpkg', '.dmg', '.scpt', '.workflow', '.webloc', '.inetloc', '.fileloc', '.jar', '.url']
)

export function isOpenable(stat: { mode: number }, name: string): { openable: boolean; reason: string | null } {
  const dot = name.lastIndexOf('.')
  const ext = dot >= 0 ? name.slice(dot).toLowerCase() : ''
  if ((stat.mode & 0o111) !== 0) return { openable: false, reason: 'This file is executable, so opening it would run it. Use Reveal.' }
  if (LAUNCHABLE_EXTENSIONS.has(ext)) return { openable: false, reason: `A ${ext} file runs when opened. Use Reveal.` }
  return { openable: true, reason: null }
}

import { realpathSync } from 'node:fs'
import { isAbsolute, join, relative, sep } from 'node:path'
import type { ClaunesApi, SpaceDiff } from '../../shared/contracts'
import { spaceChanges } from '../git/changes'
import { spaceDiff } from '../git/diff'
import { openDiffWindow } from '../git/diffWindow'
import { openFolderInVsCode } from '../files/vscode'
import { spacesService } from '../spaces/instance'
import { registerGroup } from './registry'

interface GitDeps {
  spaces: () => Array<{ path: string; name?: string; branch?: string | null }>
  changes: typeof spaceChanges
  diff?: (path: string) => Promise<SpaceDiff>
  openWindow?: (path: string, name: string, branch: string | null) => void
  open?: (file: string) => Promise<void>
}

/** The paths a diff lists, uncommitted and in commits. */
function pathsOf(diff: SpaceDiff): Set<string> {
  const paths = new Set<string>()
  if ('error' in diff) return paths
  for (const file of diff.uncommitted) paths.add(file.path)
  for (const commit of diff.notPushed) for (const file of commit.files) paths.add(file.path)
  return paths
}

/** B12: the real path of `file` when it exists and stays inside the real path of the space, else null. That checked path is what gets opened. */
function insideSpace(path: string, file: string): string | null {
  try {
    const root = realpathSync(path)
    const real = realpathSync(join(path, file))
    const rel = relative(root, real)
    return rel === '' || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel) ? null : real
  } catch {
    return null
  }
}

/** B2: every git handler accepts a path only when it is a listed space (the chat folder is never one). Nothing runs for anything else. */
export function gitHandlers(deps: GitDeps): ClaunesApi['git'] {
  const lastDiff = new Map<string, Set<string>>()
  const guard = (path: unknown): string => {
    if (typeof path !== 'string' || !deps.spaces().some((space) => space.path === path)) throw new Error('Not a space: the path is not in the Spaces list')
    return path
  }
  return {
    changes: async (path) => deps.changes(guard(path)),
    diff: async (path) => {
      const space = guard(path)
      const result = await (deps.diff ?? ((p) => spaceDiff(p)))(space)
      lastDiff.set(space, pathsOf(result))
      return result
    },
    openDiffWindow: async (path) => {
      const space = guard(path)
      const entry = deps.spaces().find((candidate) => candidate.path === space)
      ;(deps.openWindow ?? ((p, name, branch) => openDiffWindow(p, name, branch)))(space, entry?.name ?? space, entry?.branch ?? null)
    },
    // P5: the only action; the file must be one the last diff of this space listed and must stay inside the space.
    openFile: async (path, file) => {
      const space = guard(path)
      if (typeof file !== 'string' || !lastDiff.get(space)?.has(file)) throw new Error('Not a changed file')
      const joined = insideSpace(space, file)
      if (joined === null) throw new Error('Not a changed file')
      await (deps.open ?? ((target) => openFolderInVsCode(target)))(joined)
    }
  }
}

export function registerGit(): void {
  registerGroup('git', gitHandlers({ spaces: () => spacesService().list(), changes: (path) => spaceChanges(path) }))
}

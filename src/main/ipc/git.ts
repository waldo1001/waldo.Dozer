import type { ClaunesApi } from '../../shared/contracts'
import { spaceChanges } from '../git/changes'
import { spacesService } from '../spaces/instance'
import { registerGroup } from './registry'

/** B2: every git handler accepts a path only when it is a listed space (the chat folder is never one). Nothing runs for anything else. */
export function gitHandlers(deps: { spaces: () => Array<{ path: string }>; changes: typeof spaceChanges }): ClaunesApi['git'] {
  const guard = (path: unknown): string => {
    if (typeof path !== 'string' || !deps.spaces().some((space) => space.path === path)) throw new Error('Not a space: the path is not in the Spaces list')
    return path
  }
  return {
    changes: async (path) => deps.changes(guard(path))
  }
}

export function registerGit(): void {
  registerGroup('git', gitHandlers({ spaces: () => spacesService().list(), changes: (path) => spaceChanges(path) }))
}

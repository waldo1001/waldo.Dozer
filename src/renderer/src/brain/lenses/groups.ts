import type { Space } from '../../../../shared/contracts'
import { isChatPath } from '../../../../shared/chat'
import { splitFavorites } from '../../spaces/favorites'
import { duplicateNames, pathHint } from '../../spaces/model'

/** P14: at most this many space lobes; the rest join `other`. */
export const MAX_SPACE_GROUPS = 8

const SPACE = 'space:'

/** B4.1: the group of a session: `chats`, `space:<path>` (the space itself or one of its worktrees) or `other`. */
export function groupOf(s: { projectPath: string }, spaces: readonly Pick<Space, 'path' | 'worktreePaths'>[], chatFolder: string): string {
  if (isChatPath(s.projectPath, chatFolder)) return 'chats'
  const space = spaces.find((sp) => sp.path === s.projectPath || (sp.worktreePaths ?? []).includes(s.projectPath))
  return space ? `${SPACE}${space.path}` : 'other'
}

/** The sidebar order (P14, P15): favorites, the other visible spaces in list order, then hidden spaces in list order. */
function sidebarOrder(spaces: readonly Space[]): Space[] {
  const { favorites, others } = splitFavorites(spaces, '')
  return [...favorites, ...others.filter((s) => !s.hidden), ...others.filter((s) => s.hidden)]
}

/**
 * B4.2, B4.3: the groups of the ids given, in lobe order: the spaces among them in sidebar order (the first 8), then `other`
 * (when an id is `other` or a space fell past the cap) and `chats`. `label` is the first line of the lobe.
 */
export function orderGroups(ids: ReadonlySet<string>, spaces: readonly Space[]): { id: string; label: string }[] {
  const dupes = duplicateNames(spaces)
  const wanted = sidebarOrder(spaces).filter((s) => ids.has(`${SPACE}${s.path}`))
  const kept = wanted.slice(0, MAX_SPACE_GROUPS)
  const out = kept.map((s) => ({ id: `${SPACE}${s.path}`, label: dupes.has(s.name) ? `${s.name} · ${pathHint(s.path)}` : s.name }))
  if (ids.has('other') || wanted.length > kept.length) out.push({ id: 'other', label: 'Other spaces' })
  if (ids.has('chats')) out.push({ id: 'chats', label: 'Chats' })
  return out
}

/** The caller's fold: a group id that is not `chats`, `other` or kept becomes `other`. */
export function foldGroup(id: string, kept: ReadonlySet<string>): string {
  return id === 'chats' || id === 'other' || kept.has(id) ? id : 'other'
}

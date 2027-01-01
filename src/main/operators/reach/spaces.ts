import type { Operator, Space } from '../../../shared/contracts'
import { COMPUTER_NAME_MAX, OPERATOR_SPACES_MAX, pathKey, REMOTE_PATH_MAX, sameSpace, showableRemote, spacesOf } from '../../../shared/operatorReach'

/** Slice 212 (B1.2): the checks of `addSpace`, pure, so the service and the `add_space` tool (before and after its card) give the same texts. */
export const NOT_A_SPACE = 'That folder is not one of your spaces.'

export function checkAddSpace(operator: Pick<Operator, 'name' | 'spaces'>, path: unknown, spaces: readonly Pick<Space, 'path' | 'hidden'>[]): { ok: true; path: string } | { ok: false; error: string } {
  const wanted = typeof path === 'string' && path !== '' ? pathKey(path) : undefined
  const found = wanted === undefined ? undefined : spaces.find((s) => !s.hidden && pathKey(s.path) === wanted)
  if (!found) return { ok: false, error: NOT_A_SPACE }
  const list = spacesOf(operator)
  const no = checkRoom(operator.name, list, found.path)
  return no ? { ok: false, error: no } : { ok: true, path: found.path }
}

/** The duplicate and the limit of 20, which both kinds of space count in. */
function checkRoom(name: string, list: ReturnType<typeof spacesOf>, path: string, computer?: string): string | null {
  if (list.some((s) => sameSpace(s, path, computer))) return `${name} already has this space.`
  return list.length >= OPERATOR_SPACES_MAX ? `An operator can have ${OPERATOR_SPACES_MAX} spaces at most.` : null
}

/**
 * Slice 258g (B10.1): a space on another computer. Whether it exists there is the caller's check (`links:target`); here only that the name and
 * the path can be shown as they are, the duplicate and the limit.
 */
export function checkRemoteSpace(operator: Pick<Operator, 'name' | 'spaces'>, path: unknown, computer: string): { ok: true; path: string } | { ok: false; error: string } {
  if (!showableRemote(computer, COMPUTER_NAME_MAX) || !showableRemote(path, REMOTE_PATH_MAX)) return { ok: false, error: NOT_A_SPACE }
  const no = checkRoom(operator.name, spacesOf(operator), pathKey(path), computer)
  return no ? { ok: false, error: no } : { ok: true, path }
}

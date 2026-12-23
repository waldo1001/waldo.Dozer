import type { Operator, Space } from '../../../shared/contracts'
import { OPERATOR_SPACES_MAX, pathKey, spacesOf } from '../../../shared/operatorReach'

/** Slice 212 (B1.2): the checks of `addSpace`, pure, so the service and the `add_space` tool (before and after its card) give the same texts. */
export const NOT_A_SPACE = 'That folder is not one of your spaces.'

export function checkAddSpace(operator: Pick<Operator, 'name' | 'spaces'>, path: unknown, spaces: readonly Pick<Space, 'path' | 'hidden'>[]): { ok: true; path: string } | { ok: false; error: string } {
  const wanted = typeof path === 'string' && path !== '' ? pathKey(path) : undefined
  const found = wanted === undefined ? undefined : spaces.find((s) => !s.hidden && pathKey(s.path) === wanted)
  if (!found) return { ok: false, error: NOT_A_SPACE }
  const list = spacesOf(operator)
  if (list.some((s) => pathKey(s.path) === pathKey(found.path))) return { ok: false, error: `${operator.name} already has this space.` }
  if (list.length >= OPERATOR_SPACES_MAX) return { ok: false, error: `An operator can have ${OPERATOR_SPACES_MAX} spaces at most.` }
  return { ok: true, path: found.path }
}

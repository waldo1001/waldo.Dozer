import type { DozerApi } from '../../shared/contracts'
import { dismissMoveNotice, readMoveNotice } from '../platform/moveNotice'
import { paths } from '../platform/paths'
import { registerGroup } from './registry'

/** Slice 190e (P9): the two calls of the notice after the move. Local: a window showing another Mac has this Mac's own notice. */
export function appHandlers(deps: { home: () => string } = { home: () => paths.home() }): DozerApi['app'] {
  return {
    moveNotice: async () => readMoveNotice(deps.home()),
    dismissMoveNotice: async () => {
      dismissMoveNotice(deps.home())
    }
  }
}

export function registerApp(): void {
  registerGroup('app', appHandlers())
}

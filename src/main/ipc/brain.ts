import type { ClaunesApi } from '../../shared/contracts'
import { buildBrainSnapshot } from '../brain/snapshot'
import { getDb } from '../db'
import { makeLinkGrants } from '../sessionLinks/grants'
import { sessionManager } from '../sessions/singleton'
import { registerGroup } from './registry'

/** Slice 97 (B3): the `brain` group. Read only: it builds what the screen cannot get from the summaries. */
export function registerBrain(): void {
  const api: ClaunesApi['brain'] = {
    snapshot: async () => {
      const manager = sessionManager()
      return buildBrainSnapshot({
        grants: makeLinkGrants(getDb()),
        summaries: () => manager.list(),
        pending: (id) => manager.brainPending(id),
        events: (id) => manager.brainEvents(id)
      })
    }
  }
  registerGroup('brain', api)
}

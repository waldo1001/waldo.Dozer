import type { ClaunesApi } from '../../shared/contracts'
import { buildBrainSnapshot } from '../brain/snapshot'
import { getDb } from '../db'
import { makeLinkGrants } from '../sessionLinks/grants'
import { getStateHistory, sessionManager } from '../sessions/singleton'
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
        events: (id) => manager.brainEvents(id),
        lastActivity: (id) => manager.brainLastActivity(id),
        now: () => Date.now()
      })
    },
    // Slice 169a: state changes since `since` plus the state each session had then (24 h kept).
    history: async (since) => {
      return getStateHistory().list(String(since))
    }
  }
  registerGroup('brain', api)
}

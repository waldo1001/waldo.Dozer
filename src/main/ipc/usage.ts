import { sessionManager } from '../sessions/singleton'
import { getUsageMeter, getUsageSamples } from '../usage/instance'
import { registerGroup } from './registry'

const checkAccountId = (accountId: unknown): string => {
  if (typeof accountId !== 'string' || accountId.length === 0) throw new Error('accountId must be a non-empty string')
  return accountId
}

export function registerUsage(): void {
  registerGroup('usage', {
    get: async (accountId) => getUsageMeter().get(checkAccountId(accountId)),
    // Slice 49: what the account and profile screens show; never calls the SDK.
    // Slice 169a: the figures of the current window, oldest first; memory only.
    samples: async (accountId) => getUsageSamples().list(checkAccountId(accountId)),
    status: async (accountId) => getUsageMeter().status(checkAccountId(accountId)),
    // Slice 49: resolves at once; the answer arrives as `usage:status`.
    fetch: async (accountId, reason) => {
      const id = checkAccountId(accountId)
      if (reason !== 'open' && reason !== 'refresh') throw new Error('reason must be open or refresh')
      sessionManager() // builds the manager if nothing did yet; that is where the runless ask is wired (singleton.ts)
      getUsageMeter().fetch(id, reason)
    }
  })
}

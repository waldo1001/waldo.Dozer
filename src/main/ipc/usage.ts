import { getUsageMeter } from '../usage/instance'
import { registerGroup } from './registry'

export function registerUsage(): void {
  registerGroup('usage', {
    get: async (accountId) => {
      if (typeof accountId !== 'string' || accountId.length === 0) throw new Error('accountId must be a non-empty string')
      return getUsageMeter().get(accountId)
    }
  })
}

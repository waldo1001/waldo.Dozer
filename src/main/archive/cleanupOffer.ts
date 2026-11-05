import type { CleanupOffer } from '../../shared/contracts'

/**
 * Decision 31 (raise `cleanupPeriodDays` to 365) is retired by decisions 62 and 63: it never applied to `~/.claude`
 * (a source only, decision 65), and an account's own user settings are not read by a session (`settingSources` is
 * `['project', 'local']`), so there is nothing to offer and Claunes writes to no config dir. The contract methods stay
 * (it is add-only): the list is always empty, and answering is refused.
 */
export const cleanupOffers = (): CleanupOffer[] => []

export class CleanupError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CleanupError'
  }
}

const RETIRED = 'The cleanupPeriodDays offer no longer exists; Claunes does not change settings in any config dir.'

export function applyCleanup(_profileId: string): never {
  throw new CleanupError(RETIRED)
}

export function dismissCleanup(_profileId: string): never {
  throw new CleanupError(RETIRED)
}

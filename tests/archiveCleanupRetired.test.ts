import { describe, expect, it } from 'vitest'
import { applyCleanup, cleanupOffers, dismissCleanup } from '../src/main/archive/cleanupOffer'

describe('cleanupPeriodDays offer (decision 31, retired by 62 and 63)', () => {
  it('offers nothing', () => {
    expect(cleanupOffers()).toEqual([])
  })
  it('refuses Apply and No thanks, so no config dir is ever written', () => {
    expect(() => applyCleanup('p1')).toThrow(/no longer exists/)
    expect(() => dismissCleanup('p1')).toThrow(/no longer exists/)
  })
})

import { describe, expect, it } from 'vitest'
import { parseUsageFold, USAGE_FOLD_KEY } from '../src/renderer/src/usage/usageFold'

describe('parseUsageFold (slice 33 B3)', () => {
  it('12. only {"folded":true} folds', () => {
    expect(USAGE_FOLD_KEY).toBe('claunes.usageSection')
    expect(parseUsageFold(null)).toBe(false)
    expect(parseUsageFold('not json')).toBe(false)
    expect(parseUsageFold('[]')).toBe(false)
    expect(parseUsageFold('{"folded":"x"}')).toBe(false)
    expect(parseUsageFold('{"folded":true}')).toBe(true)
    expect(parseUsageFold('{"folded":false}')).toBe(false)
  })
})

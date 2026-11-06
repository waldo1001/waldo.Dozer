import { describe, expect, it } from 'vitest'
import { RAIN_GLYPHS, stepRain } from '../src/renderer/src/theme/matrixRain'

describe('stepRain (slice 37c B18)', () => {
  it('5. moves every column one row; a column at the bottom row keeps falling unless the dice say restart', () => {
    expect(stepRain([0, 9], 10, () => 0.5)).toEqual([1, 10])
    expect(stepRain([10], 10, () => 0.01)).toEqual([0])
    expect(stepRain([10], 10, () => 0.5)).toEqual([11])
  })

  it('6. does not change its input', () => {
    const columns = [3, 12]
    stepRain(columns, 10, () => 0.01)
    expect(columns).toEqual([3, 12])
  })
})

describe('RAIN_GLYPHS (slice 37c B18, P31)', () => {
  it('7. every character is half-width katakana U+FF66..U+FF9D or a digit, and all ten digits are present', () => {
    for (const ch of RAIN_GLYPHS) {
      const code = ch.codePointAt(0) as number
      expect((code >= 0xff66 && code <= 0xff9d) || (code >= 0x30 && code <= 0x39), `U+${code.toString(16)}`).toBe(true)
    }
    for (const digit of '0123456789') expect(RAIN_GLYPHS).toContain(digit)
    expect(RAIN_GLYPHS).toContain('ｦ')
    expect(RAIN_GLYPHS).toContain('ﾝ')
  })
})

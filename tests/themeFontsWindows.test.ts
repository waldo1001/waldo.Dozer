import { describe, expect, it } from 'vitest'
import { FONT_ANDALE, FONT_MENLO, FONT_MONO, FONT_POPPINS, FONT_UI } from '../src/shared/themes'

const names = (stack: string): string[] => stack.split(',').map((n) => n.trim().replace(/^"|"$/g, ''))
const WINDOWS = ['Segoe UI Variable', 'Segoe UI', 'Cascadia Mono', 'Consolas']

describe('font stacks (slice 119a, B5, P5)', () => {
  it('equal the spec exactly', () => {
    expect(FONT_UI).toBe('-apple-system, BlinkMacSystemFont, "Segoe UI Variable", "Segoe UI", sans-serif')
    expect(FONT_MONO).toBe('ui-monospace, SFMono-Regular, Menlo, "Cascadia Mono", Consolas, monospace')
    expect(FONT_POPPINS).toBe('"Poppins", -apple-system, BlinkMacSystemFont, "Segoe UI Variable", "Segoe UI", sans-serif')
    expect(FONT_MENLO).toBe('Menlo, "Cascadia Mono", Consolas, monospace')
    expect(FONT_ANDALE).toBe('"Andale Mono", Menlo, "Cascadia Mono", Consolas, monospace')
  })
  it('every Mac name comes before the first Windows name, the generic family last', () => {
    for (const stack of [FONT_UI, FONT_MONO, FONT_POPPINS, FONT_MENLO, FONT_ANDALE]) {
      const list = names(stack)
      const firstWin = list.findIndex((n) => WINDOWS.includes(n))
      expect(firstWin).toBeGreaterThan(0)
      expect(list.slice(firstWin, -1).every((n) => WINDOWS.includes(n))).toBe(true)
      expect(['sans-serif', 'monospace']).toContain(list[list.length - 1])
    }
  })
})

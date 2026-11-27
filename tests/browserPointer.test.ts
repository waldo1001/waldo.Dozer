import { afterEach, describe, expect, it, vi } from 'vitest'
import { POINTER_GLIDE_MS, REMOVE_POINTER, pointerColors, pointerScript } from '../src/main/browser/pointer'
import { BUILTIN_RECIPES } from '../src/shared/themeRecipe'
import { resolvePalette } from '../src/shared/themes'

// Slice 120b, B5: the pointer script and its colours.

afterEach(() => vi.useRealTimers())

const none = { theme: 'dark' as const, customThemes: [], customTheme: null }

describe('pointerColors (T9)', () => {
  it('T9: the accent and the text colour of the theme; a custom theme\'s recipe accent; an unknown theme reads as system', () => {
    const dark = resolvePalette('dark', false)
    expect(pointerColors(none, false)).toEqual({ fill: dark.accent, outline: dark.text })
    const custom = { id: 'abcdefgh', name: 'Pink', created: '2026-11-26T00:00:00.000Z', recipe: { ...BUILTIN_RECIPES.dark, accent: '#ff00aa' } }
    expect(pointerColors({ theme: 'dark', customThemes: [custom], customTheme: 'abcdefgh' }, false).fill).toBe('#ff00aa')
    const system = resolvePalette('system', true)
    expect(pointerColors({ theme: 'nope' as never, customThemes: [], customTheme: null }, true)).toEqual({ fill: system.accent, outline: system.text })
  })
})

describe('pointerScript (T10, T11)', () => {
  it('T10: holds the colours (JSON-quoted) and the numbers literally and has no syntax error', () => {
    const script = pointerScript(10, 20, { fill: '#123456', outline: '"x' })
    expect(script).toContain(JSON.stringify('#123456'))
    expect(script).toContain(JSON.stringify('"x'))
    expect(script).toMatch(/\b10\b/)
    expect(script).toMatch(/\b20\b/)
    expect(() => new Function('window', 'document', `return ${script}`)).not.toThrow()
  })

  class El {
    style = { cssText: '' }
    children: El[] = []
    attrs: Record<string, string> = {}
    removed = false
    constructor(readonly tag: string, private readonly owner?: El) {}
    attachShadow(): El { return new El('shadow') }
    appendChild(child: El): El { this.children.push(child); return child }
    setAttribute(name: string, value: string): void { this.attrs[name] = value }
    remove(): void { this.removed = true }
  }
  const stubDocument = () => {
    const documentElement = new El('html')
    return { documentElement, createElement: (tag: string) => new El(tag), createElementNS: (_ns: string, tag: string) => new El(tag) }
  }

  it('T11: two runs against one page make one host, with pointer-events none and the top z-index; the glide is awaited; the host goes after the linger', async () => {
    vi.useFakeTimers()
    const document = stubDocument()
    const window: Record<symbol, unknown> = {}
    const run = (x: number, y: number) => (new Function('window', 'document', `return ${pointerScript(x, y, { fill: '#111111', outline: '#eeeeee' })}`)(window, document) as Promise<unknown>)
    let done = false
    const first = run(5, 6).then(() => (done = true))
    await vi.advanceTimersByTimeAsync(POINTER_GLIDE_MS - 1)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await first
    const second = run(50, 60)
    await vi.advanceTimersByTimeAsync(POINTER_GLIDE_MS)
    await second
    expect(document.documentElement.children).toHaveLength(1)
    const host = document.documentElement.children[0]!
    expect(host.style.cssText).toContain('pointer-events: none')
    expect(host.style.cssText).toContain('z-index: 2147483647')
    await vi.advanceTimersByTimeAsync(5000)
    expect(host.removed).toBe(true)
    expect(window[Symbol.for('claunes.pointer')]).toBeUndefined()
  })

  it('REMOVE_POINTER is a valid expression that removes the stored pointer', () => {
    const key = Symbol.for('claunes.pointer')
    let removed = 0
    const window: Record<symbol, unknown> = { [key]: { remove: () => void (removed += 1) } }
    new Function('window', REMOVE_POINTER)(window)
    expect(removed).toBe(1)
    expect(window[key]).toBeUndefined()
  })
})

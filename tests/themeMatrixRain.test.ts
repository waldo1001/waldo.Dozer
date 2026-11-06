import { afterEach, describe, expect, it, vi } from 'vitest'
import { RAIN_GLYPHS, startRain, stepRain } from '../src/renderer/src/theme/matrixRain'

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

describe('startRain sizing (slice 37c FIX 2)', () => {
  afterEach(() => vi.unstubAllGlobals())

  function setup(dpr: number) {
    let observed: (() => void) | undefined
    const ctx = { setTransform: () => undefined, fillRect: () => undefined, fillText: () => undefined } as Record<string, unknown>
    const canvas = { width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement
    const host = { clientWidth: 280, clientHeight: 140 } as unknown as HTMLElement
    const win = { devicePixelRatio: dpr }
    vi.stubGlobal('window', win)
    vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { observed = cb } observe() {} disconnect() {} })
    vi.stubGlobal('requestAnimationFrame', () => 1)
    vi.stubGlobal('cancelAnimationFrame', () => undefined)
    return { canvas, host, win, fire: () => observed?.() }
  }

  it('18. sizes the canvas at mount (a hidden window delivers no observer callback) and at devicePixelRatio', () => {
    const h = setup(2)
    const stop = startRain(h.canvas, h.host)
    expect([h.canvas.width, h.canvas.height]).toEqual([560, 280])
    stop()
  })

  it('19. an observer callback with the same size and the same ratio leaves the canvas alone; a new ratio resizes it', () => {
    const h = setup(1)
    const stop = startRain(h.canvas, h.host)
    expect(h.canvas.width).toBe(280)
    h.canvas.width = 1 // a marker: a resize would overwrite it
    h.fire()
    expect(h.canvas.width).toBe(1)
    h.win.devicePixelRatio = 2
    h.fire()
    expect(h.canvas.width).toBe(560)
    stop()
  })
})

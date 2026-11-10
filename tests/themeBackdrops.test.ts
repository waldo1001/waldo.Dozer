import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { startCanvasBackdrop, type CanvasBackdropSpec } from '../src/renderer/src/theme/backdrops/canvasLoop'
import { seedPoints, stepPoints, type Point } from '../src/renderer/src/theme/backdrops/constellation'
import { LIFE_RESEED_STILL, lifeStep, seedLife, stepLife } from '../src/renderer/src/theme/backdrops/life'
import { seedStars, stepStars } from '../src/renderer/src/theme/backdrops/starfield'
import { BUILTIN_RECIPES, parseRecipe } from '../src/shared/themeRecipe'

const SRC = join(__dirname, '..', 'src', 'renderer', 'src')

describe('stepStars (slice 58d B27)', () => {
  it('lowers z by 0.004 and restarts a star at z <= 0.02 at z = 1 with a new x and y; the input is unchanged', () => {
    const stars = [
      { x: 0.5, y: -0.5, z: 0.5 },
      { x: 0.1, y: 0.1, z: 0.02 }
    ]
    const copy = JSON.parse(JSON.stringify(stars))
    const out = stepStars(stars, () => 0.75)
    expect(out[0]?.z).toBeCloseTo(0.496, 10)
    expect([out[0]?.x, out[0]?.y]).toEqual([0.5, -0.5])
    expect(out[1]?.z).toBe(1)
    expect([out[1]?.x, out[1]?.y]).toEqual([0.5, 0.5]) // random 0.75 → 0.75 * 2 - 1
    expect(stars).toEqual(copy)
  })

  it('seedStars makes the count asked, z in 0.02..1, x and y in -1..1', () => {
    const stars = seedStars(30, () => 0.3)
    expect(stars).toHaveLength(30)
    for (const s of stars) {
      expect(s.z).toBeGreaterThanOrEqual(0.02)
      expect(s.z).toBeLessThanOrEqual(1)
      expect(Math.abs(s.x)).toBeLessThanOrEqual(1)
      expect(Math.abs(s.y)).toBeLessThanOrEqual(1)
    }
  })
})

describe('stepPoints (slice 58d B27)', () => {
  it('keeps every point inside 0..w and 0..h and flips the velocity at an edge', () => {
    const points: Point[] = [
      { x: 99.9, y: 50, vx: 0.3, vy: 0 },
      { x: 0.1, y: 0.1, vx: -0.3, vy: -0.2 },
      { x: 50, y: 49.9, vx: 0.1, vy: 0.3 }
    ]
    const out = stepPoints(points, 100, 50)
    for (const p of out) {
      expect(p.x).toBeGreaterThanOrEqual(0)
      expect(p.x).toBeLessThanOrEqual(100)
      expect(p.y).toBeGreaterThanOrEqual(0)
      expect(p.y).toBeLessThanOrEqual(50)
    }
    expect(out[0]?.vx).toBe(-0.3)
    expect([out[1]?.vx, out[1]?.vy]).toEqual([0.3, 0.2])
    expect([out[2]?.vx, out[2]?.vy]).toEqual([0.1, -0.3])
    expect(points[0]?.vx).toBe(0.3)
  })

  it('seedPoints: a speed of at most 0.3 px per frame (both axes together), positions inside the canvas', () => {
    const points = seedPoints(20, 200, 100, () => 0.99)
    expect(points).toHaveLength(20)
    for (const p of points) {
      expect(Math.hypot(p.vx, p.vy)).toBeLessThanOrEqual(0.3)
      expect(p.x).toBeLessThanOrEqual(200)
      expect(p.y).toBeLessThanOrEqual(100)
    }
  })
})

describe('life (slice 58d B27)', () => {
  const cells = (cols: number, rows: number, alive: [number, number][]): Uint8Array => {
    const g = new Uint8Array(cols * rows)
    for (const [c, r] of alive) g[r * cols + c] = 1
    return g
  }
  const alive = (g: Uint8Array, cols: number): [number, number][] => [...g].flatMap((v, i) => (v ? [[i % cols, Math.floor(i / cols)] as [number, number]] : []))

  it('stepLife on a blinker returns the rotated blinker', () => {
    const horizontal = cells(5, 5, [[1, 2], [2, 2], [3, 2]])
    const vertical = stepLife(horizontal, 5, 5)
    expect(alive(vertical, 5)).toEqual([[2, 1], [2, 2], [2, 3]])
    expect(alive(stepLife(vertical, 5, 5), 5)).toEqual([[1, 2], [2, 2], [3, 2]])
    expect(alive(horizontal, 5)).toEqual([[1, 2], [2, 2], [3, 2]]) // input unchanged
  })

  it('a cell with 4 neighbours dies (B3/S23)', () => {
    const plus = cells(5, 5, [[2, 2], [1, 2], [3, 2], [2, 1], [2, 3]])
    expect(stepLife(plus, 5, 5)[2 * 5 + 2]).toBe(0)
  })

  it('a glider on a 6x6 torus returns to its shape after 24 steps', () => {
    const glider = cells(6, 6, [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]])
    let g = glider
    for (let i = 0; i < 24; i++) g = stepLife(g, 6, 6)
    expect(alive(g, 6)).toEqual(alive(glider, 6)) // 4 steps move it (1,1); 24 steps wrap the torus exactly
  })

  it('seedLife with a fixed random fills 25 % of the cells, give or take one', () => {
    for (const r of [0.0, 0.5, 0.999]) {
      const grid = seedLife(12, 8, () => r)
      const n = grid.reduce((a, b) => a + b, 0)
      expect(Math.abs(n - 24), `random ${r}`).toBeLessThanOrEqual(1)
    }
  })

  it('reseeds when the population falls below 3 % of the cells', () => {
    const state = { cols: 20, rows: 20, grid: cells(20, 20, [[3, 3]]), still: 0 }
    const next = lifeStep(state, () => 0.5)
    const n = next.grid.reduce((a, b) => a + b, 0)
    expect(n).toBe(100)
    expect(next.still).toBe(0)
  })

  it('reseeds after 20 unchanged generations (a block never changes), and not before', () => {
    // Blocks on a grid: 16 blocks of 4 cells = 64 of 400 = 16 %, all still lifes.
    const still: [number, number][] = []
    for (let bx = 0; bx < 4; bx++) for (let by = 0; by < 4; by++) for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) still.push([bx * 5 + dx, by * 5 + dy])
    let state = { cols: 20, rows: 20, grid: cells(20, 20, still), still: 0 }
    const before = state.grid.slice()
    for (let i = 0; i < LIFE_RESEED_STILL - 1; i++) {
      state = lifeStep(state, () => 0.5)
      expect([...state.grid]).toEqual([...before])
    }
    expect(state.still).toBe(LIFE_RESEED_STILL - 1)
    state = lifeStep(state, () => 0.5)
    expect(state.still).toBe(0)
    expect([...state.grid]).not.toEqual([...before])
    expect(state.grid.reduce((a, b) => a + b, 0)).toBe(100)
  })
})

describe('aurora.css (slice 58d B27, B28)', () => {
  const css = readFileSync(join(SRC, 'theme', 'backdrops', 'aurora.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

  it('every animation sits under html[data-motion=on]; the duration is 60s', () => {
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: (m[1] as string).trim(), body: m[2] as string }))
    const animated = rules.filter((r) => /animation:/.test(r.body))
    expect(animated.length).toBeGreaterThanOrEqual(1)
    for (const r of animated) {
      expect(r.selector, r.selector).toMatch(/^html\[data-motion='on'\] \.theme-aurora$/)
      expect(r.body).toMatch(/60s ease-in-out infinite alternate/)
      expect(r.body).toContain('theme-aurora-drift')
    }
    expect(css).toContain('@keyframes theme-aurora-drift')
  })

  it('three radial gradients of 30 % accent, tool-skill and tool-mcp on 200 % size; the still frame sits at 50 % 50 %', () => {
    expect(css.match(/radial-gradient\(/g)).toHaveLength(3)
    for (const v of ['--accent', '--tool-skill', '--tool-mcp']) expect(css).toContain(`color-mix(in srgb, var(${v}) 30%, transparent)`)
    expect(css).toContain('background-size: 200% 200%')
    expect(css).toMatch(/background-position:\s*50% 50%/)
  })

  it('opacity 0.18 in the sidebar and 0.35 in empty places', () => {
    expect(css).toMatch(/\.theme-backdrop\[data-place='sidebar'\] \.theme-aurora,\s*\.theme-backdrop\[data-place='chat'\] \.theme-aurora\s*\{\s*opacity:\s*0\.18;/)
    expect(css).toMatch(/\.theme-backdrop\[data-place='empty'\] \.theme-aurora\s*\{\s*opacity:\s*0\.35;/)
  })
})

describe('BackdropId (slice 58d B29)', () => {
  it('parseRecipe accepts the four new ids and still rejects an unknown one', () => {
    for (const backdrop of ['aurora', 'starfield', 'constellation', 'life']) expect(parseRecipe({ ...BUILTIN_RECIPES.dark, backdrop }), backdrop).not.toBeNull()
    expect(parseRecipe({ ...BUILTIN_RECIPES.dark, backdrop: 'fireworks' })).toBeNull()
  })
})

describe('startCanvasBackdrop (slice 58d B26)', () => {
  afterEach(() => vi.unstubAllGlobals())

  function setup() {
    const ctx = { setTransform: () => undefined }
    const canvas = { width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement
    const host = { clientWidth: 100, clientHeight: 60 } as unknown as HTMLElement
    vi.stubGlobal('window', { devicePixelRatio: 1 })
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    const raf = vi.fn(() => 1)
    vi.stubGlobal('requestAnimationFrame', raf)
    vi.stubGlobal('cancelAnimationFrame', () => undefined)
    return { canvas, host, raf }
  }
  const counting = (stillSteps: number) => {
    const calls = { init: 0, step: 0, draw: 0 }
    const spec: CanvasBackdropSpec<number> = {
      frameMs: 66,
      stillSteps,
      init: () => (calls.init++, 0),
      step: (s) => (calls.step++, s + 1),
      draw: () => void calls.draw++
    }
    return { spec, calls }
  }

  it('with moving effects off, a mount draws stillSteps steps and schedules no frame', () => {
    const h = setup()
    const { spec, calls } = counting(3)
    const stop = startCanvasBackdrop(h.canvas, h.host, spec)
    expect(calls).toEqual({ init: 1, step: 3, draw: 3 })
    expect(h.raf).not.toHaveBeenCalled()
    expect([h.canvas.width, h.canvas.height]).toEqual([100, 60])
    stop()
  })

  it('with stillSteps 0 the first state is drawn once, without a step', () => {
    const h = setup()
    const { spec, calls } = counting(0)
    const stop = startCanvasBackdrop(h.canvas, h.host, spec)
    expect(calls).toEqual({ init: 1, step: 0, draw: 1 })
    stop()
  })
})

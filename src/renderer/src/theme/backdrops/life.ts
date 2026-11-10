import type { CanvasBackdropSpec } from './canvasLoop'

/** Slice 58d B27: Conway's Game of Life (B3/S23) on a torus of 10 px cells. */
export interface LifeState {
  cols: number
  rows: number
  grid: Uint8Array
  /** Generations in a row that left the grid unchanged. */
  still: number
}

const CELL = 10
const FILL = 0.25
const MIN_POPULATION = 0.03
/** 20 unchanged generations reseed the grid. */
export const LIFE_RESEED_STILL = 20

/** One generation. Pure; the input is not changed. */
export function stepLife(grid: Uint8Array, cols: number, rows: number): Uint8Array {
  const next = new Uint8Array(cols * rows)
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let n = 0
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue
          n += grid[((r + dr + rows) % rows) * cols + ((c + dc + cols) % cols)] as number
        }
      }
      const alive = grid[r * cols + c] === 1
      next[r * cols + c] = n === 3 || (alive && n === 2) ? 1 : 0
    }
  }
  return next
}

/** Exactly round(25 % of the cells), spread by a partial shuffle driven by `random`. */
export function seedLife(cols: number, rows: number, random: () => number): Uint8Array {
  const total = cols * rows
  const order = Array.from({ length: total }, (_, i) => i)
  const count = Math.round(total * FILL)
  for (let i = 0; i < count; i++) {
    const j = i + Math.min(total - i - 1, Math.floor(random() * (total - i)))
    const tmp = order[i] as number
    order[i] = order[j] as number
    order[j] = tmp
  }
  const grid = new Uint8Array(total)
  for (let i = 0; i < count; i++) grid[order[i] as number] = 1
  return grid
}

/** One generation of a state, with the reseed rule: population under 3 % of the cells, or 20 generations without a change. */
export function lifeStep(state: LifeState, random: () => number): LifeState {
  const { cols, rows } = state
  const grid = stepLife(state.grid, cols, rows)
  const same = grid.every((v, i) => v === state.grid[i])
  const still = same ? state.still + 1 : 0
  const population = grid.reduce((a, b) => a + b, 0)
  if (population < cols * rows * MIN_POPULATION || still >= LIFE_RESEED_STILL) return { cols, rows, grid: seedLife(cols, rows, random), still: 0 }
  return { cols, rows, grid, still }
}

export const lifeSpec: CanvasBackdropSpec<LifeState> = {
  frameMs: 250,
  stillSteps: 40,
  init(w, h, random) {
    const cols = Math.max(1, Math.ceil(w / CELL))
    const rows = Math.max(1, Math.ceil(h / CELL))
    return { cols, rows, grid: seedLife(cols, rows, random), still: 0 }
  },
  step: (state, _w, _h, random) => lifeStep(state, random),
  draw(ctx, state, w, h, palette) {
    ctx.clearRect(0, 0, w, h)
    ctx.fillStyle = palette.accent
    for (let r = 0; r < state.rows; r++) for (let c = 0; c < state.cols; c++) if (state.grid[r * state.cols + c]) ctx.fillRect(c * CELL, r * CELL, CELL - 1, CELL - 1)
  }
}

import { startCanvasBackdrop, type CanvasBackdropSpec } from './backdrops/canvasLoop'

/** Slice 37c B18, P31: half-width katakana U+FF66 to U+FF9D, then the digits. */
export const RAIN_GLYPHS: string = (() => {
  let out = ''
  for (let code = 0xff66; code <= 0xff9d; code++) out += String.fromCodePoint(code)
  return out + '0123456789'
})()

const CELL = 14
const FRAME_MS = 66
const STILL_STEPS = 40
const RESTART_CHANCE = 0.025
const FADE_ALPHA = 0.12
const FONT = '14px "Hiragino Sans", Menlo, monospace'

/**
 * Moves every column one row down. A column past the bottom row restarts at the top with chance 0.025, otherwise it keeps
 * falling (it draws nothing off screen). Pure; the input is not changed.
 */
export function stepRain(columns: number[], rows: number, random: () => number): number[] {
  return columns.map((row) => (row >= rows && random() < RESTART_CHANCE ? 0 : row + 1))
}

interface RainState {
  columns: number[]
  rows: number
}

/** The rain as a canvas backdrop (slice 58d B26): same cell, frame time, fade, glyphs and still frame as before the loop was extracted. */
const rainSpec: CanvasBackdropSpec<RainState> = {
  frameMs: FRAME_MS,
  stillSteps: STILL_STEPS,
  init(width, height, random) {
    const rows = Math.ceil(height / CELL)
    return { rows, columns: Array.from({ length: Math.ceil(width / CELL) }, () => Math.floor(random() * rows)) }
  },
  step: (state, _width, _height, random) => ({ rows: state.rows, columns: stepRain(state.columns, state.rows, random) }),
  draw(ctx, state, width, height, palette) {
    ctx.globalAlpha = FADE_ALPHA
    ctx.fillStyle = palette.bg
    ctx.fillRect(0, 0, width, height)
    ctx.globalAlpha = 1
    ctx.fillStyle = palette.accent
    ctx.font = FONT
    ctx.textBaseline = 'top'
    state.columns.forEach((row, index) => {
      if (row < state.rows) ctx.fillText(RAIN_GLYPHS.charAt(Math.floor(Math.random() * RAIN_GLYPHS.length)), index * CELL, row * CELL)
    })
  }
}

/**
 * Draws the rain on `canvas`, sized to `host`. 15 frames a second through `requestAnimationFrame` while moving effects are on;
 * with them off no frame is scheduled: a canvas that mounts off draws 40 steps once, one that was running keeps its last frame.
 * Returns the teardown.
 */
export function startRain(canvas: HTMLCanvasElement, host: HTMLElement): () => void {
  return startCanvasBackdrop(canvas, host, rainSpec)
}

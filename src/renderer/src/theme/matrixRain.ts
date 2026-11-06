import { isMotionOn, onMotionChange } from './motion'
import { currentPalette } from './runtime'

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

/**
 * Draws the rain on `canvas`, sized to `host`. 15 frames a second through `requestAnimationFrame` while moving effects are on;
 * with them off no frame is scheduled: a canvas that mounts off draws 40 steps once, one that was running keeps its last frame.
 * Returns the teardown.
 */
export function startRain(canvas: HTMLCanvasElement, host: HTMLElement): () => void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return () => undefined
  let columns: number[] = []
  let rows = 0
  let width = 0
  let height = 0
  let ratio = 0
  let frame = 0
  let last = 0

  function drawStep(): void {
    if (!ctx || width === 0) return
    const palette = currentPalette()
    ctx.globalAlpha = FADE_ALPHA
    ctx.fillStyle = palette.bg
    ctx.fillRect(0, 0, width, height)
    ctx.globalAlpha = 1
    ctx.fillStyle = palette.accent
    ctx.font = FONT
    ctx.textBaseline = 'top'
    columns = stepRain(columns, rows, Math.random)
    columns.forEach((row, index) => {
      if (row < rows) ctx.fillText(RAIN_GLYPHS.charAt(Math.floor(Math.random() * RAIN_GLYPHS.length)), index * CELL, row * CELL)
    })
  }

  function drawStill(): void {
    for (let i = 0; i < STILL_STEPS; i++) drawStep()
  }

  function tick(time: number): void {
    frame = requestAnimationFrame(tick)
    if (time - last < FRAME_MS) return
    last = time
    drawStep()
  }

  function sync(): void {
    if (isMotionOn()) {
      if (frame === 0) frame = requestAnimationFrame(tick)
    } else if (frame !== 0) {
      cancelAnimationFrame(frame)
      frame = 0
    }
  }

  function resize(): void {
    const w = host.clientWidth
    const h = host.clientHeight
    const dpr = window.devicePixelRatio || 1
    if (w === 0 || h === 0 || (w === width && h === height && dpr === ratio)) return
    width = w
    height = h
    ratio = dpr
    canvas.width = Math.ceil(w * dpr)
    canvas.height = Math.ceil(h * dpr)
    ctx?.setTransform(dpr, 0, 0, dpr, 0, 0)
    rows = Math.ceil(h / CELL)
    columns = Array.from({ length: Math.ceil(w / CELL) }, () => Math.floor(Math.random() * rows))
    if (!isMotionOn()) drawStill()
  }

  const observer = new ResizeObserver(resize)
  observer.observe(host)
  // A hidden window delivers no ResizeObserver callback (it renders no frames): size and draw the first time at mount as well.
  resize()
  const off = onMotionChange(sync)
  sync()
  return () => {
    observer.disconnect()
    off()
    if (frame !== 0) cancelAnimationFrame(frame)
    frame = 0
  }
}

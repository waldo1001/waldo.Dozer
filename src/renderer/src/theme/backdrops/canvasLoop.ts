import type { Palette } from '../../../../shared/themes'
import { isMotionOn, onMotionChange } from '../motion'
import { currentPalette } from '../runtime'

/**
 * Slice 58d B26: the loop every canvas backdrop runs on (the matrix rain since slice 37c, then starfield, constellation and Game of Life).
 * `init` makes the state for a size (called at mount and at every resize), `step` moves it one frame, `draw` paints it with the palette read
 * for that frame. `stillSteps` is the number of steps painted once while moving effects are off; 0 paints the first state without a step.
 */
export interface CanvasBackdropSpec<S> {
  frameMs: number
  stillSteps: number
  init(width: number, height: number, random: () => number): S
  step(state: S, width: number, height: number, random: () => number): S
  draw(ctx: CanvasRenderingContext2D, state: S, width: number, height: number, palette: Palette): void
}

/**
 * Draws `spec` on `canvas`, sized to `host`, through `requestAnimationFrame` throttled to `frameMs` while moving effects are on. With them off
 * no frame is scheduled: a canvas that mounts off paints the still frame once, one that was running keeps its last frame. Returns the teardown.
 */
export function startCanvasBackdrop<S>(canvas: HTMLCanvasElement, host: HTMLElement, spec: CanvasBackdropSpec<S>): () => void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return () => undefined
  let state: S | undefined
  let width = 0
  let height = 0
  let ratio = 0
  let frame = 0
  let last = 0

  function drawStep(): void {
    if (!ctx || width === 0 || state === undefined) return
    state = spec.step(state, width, height, Math.random)
    spec.draw(ctx, state, width, height, currentPalette())
  }

  function drawStill(): void {
    if (spec.stillSteps === 0) {
      if (ctx && state !== undefined && width !== 0) spec.draw(ctx, state, width, height, currentPalette())
      return
    }
    for (let i = 0; i < spec.stillSteps; i++) drawStep()
  }

  function tick(time: number): void {
    frame = requestAnimationFrame(tick)
    if (time - last < spec.frameMs) return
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
    state = spec.init(w, h, Math.random)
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

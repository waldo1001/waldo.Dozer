/** Slice 176 B6: the shared frame loop of the Lines and Planets pictures: about 15 frames a second while motion is on, one still picture otherwise. */
export interface FrameLoop {
  /** Paints once and, with motion on, keeps painting. */
  start(): void
  /** Paints once now (a size, a theme or a data change), moving or not as the gate says. */
  repaint(): void
  stop(): void
}

export interface FrameLoopDeps {
  paint(tSeconds: number, moving: boolean): void
  isMotionOn(): boolean
  /** Fires when the answer of the motion gate changes; returns the unsubscribe. */
  onMotionChange(cb: (on: boolean) => void): () => void
  raf(cb: (ts: number) => void): number
  caf(id: number): void
}

/** At most one paint per this many milliseconds (15 fps). */
export const FRAME_MS = 66

export function createFrameLoop(deps: FrameLoopDeps): FrameLoop {
  let running = false
  let handle: number | null = null
  let off: (() => void) | null = null
  let lastTs = 0
  let lastPaint = 0

  const paint = (moving: boolean): void => deps.paint(lastTs / 1000, moving)

  const cancel = (): void => {
    if (handle !== null) deps.caf(handle)
    handle = null
  }

  const schedule = (): void => {
    handle = deps.raf((ts) => {
      handle = null
      if (!running || !deps.isMotionOn()) return
      lastTs = ts
      if (ts - lastPaint >= FRAME_MS) {
        lastPaint = ts
        paint(true)
      }
      schedule()
    })
  }

  return {
    start() {
      if (running) return
      running = true
      lastPaint = lastTs
      off = deps.onMotionChange((on) => {
        if (!running) return
        cancel()
        paint(on)
        if (on) {
          lastPaint = lastTs
          schedule()
        }
      })
      const moving = deps.isMotionOn()
      paint(moving)
      if (moving) schedule()
    },
    repaint() {
      if (running) paint(deps.isMotionOn())
    },
    stop() {
      running = false
      cancel()
      off?.()
      off = null
    }
  }
}

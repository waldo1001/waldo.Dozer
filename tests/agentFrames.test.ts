import { describe, expect, it } from 'vitest'
import { createFrameLoop } from '../src/renderer/src/brain/lenses/frames'

// Slice 176 B6: the shared 15 fps loop. A fake raf the test ticks by hand.
function setup(initialMotion = true) {
  let motion = initialMotion
  const listeners = new Set<(on: boolean) => void>()
  let next = 1
  const queue = new Map<number, (ts: number) => void>()
  const painted: Array<{ t: number; moving: boolean }> = []
  const cancelled: number[] = []
  const loop = createFrameLoop({
    paint: (t, moving) => void painted.push({ t, moving }),
    isMotionOn: () => motion,
    onMotionChange: (cb) => {
      listeners.add(cb)
      return () => void listeners.delete(cb)
    },
    raf: (cb) => {
      const id = next++
      queue.set(id, cb)
      return id
    },
    caf: (id) => {
      cancelled.push(id)
      queue.delete(id)
    }
  })
  /** Runs the pending callback, if any, at `ts` ms. */
  const tick = (ts: number): boolean => {
    const first = [...queue.entries()][0]
    if (!first) return false
    queue.delete(first[0])
    first[1](ts)
    return true
  }
  const setMotion = (on: boolean): void => {
    motion = on
    for (const cb of [...listeners]) cb(on)
  }
  return { loop, painted, tick, queue, cancelled, setMotion, listeners }
}

describe('createFrameLoop', () => {
  it('motion on, ticks 16 ms apart for one second: at most 16 paints, and more than a handful', () => {
    const h = setup()
    h.loop.start()
    const afterStart = h.painted.length
    expect(afterStart).toBe(1)
    for (let ts = 16; ts <= 1000; ts += 16) h.tick(ts)
    expect(h.painted.length).toBeLessThanOrEqual(16)
    expect(h.painted.length).toBeGreaterThan(8)
    expect(h.painted.every((p) => p.moving)).toBe(true)
  })
  it('motion off: one paint, not moving, and no frame is asked for', () => {
    const h = setup(false)
    h.loop.start()
    expect(h.painted).toEqual([{ t: 0, moving: false }])
    expect(h.queue.size).toBe(0)
    h.loop.repaint()
    expect(h.painted).toHaveLength(2)
    expect(h.painted[1]!.moving).toBe(false)
    expect(h.queue.size).toBe(0)
  })
  it('motion turned off: the loop stops, with one last still paint', () => {
    const h = setup()
    h.loop.start()
    h.tick(100)
    h.tick(200)
    const before = h.painted.length
    h.setMotion(false)
    expect(h.queue.size).toBe(0)
    expect(h.painted.length).toBe(before + 1)
    expect(h.painted[h.painted.length - 1]!.moving).toBe(false)
    expect(h.tick(300)).toBe(false)
  })
  it('motion turned on again: the loop runs again', () => {
    const h = setup(false)
    h.loop.start()
    h.setMotion(true)
    expect(h.queue.size).toBe(1)
    const before = h.painted.length
    h.tick(1000)
    expect(h.painted.length).toBe(before + 1)
    expect(h.painted[h.painted.length - 1]!.moving).toBe(true)
  })
  it('repaint paints once now, with motion on too', () => {
    const h = setup()
    h.loop.start()
    const before = h.painted.length
    h.loop.repaint()
    expect(h.painted.length).toBe(before + 1)
  })
  it('stop ends it: the frame is cancelled, the listener removed, nothing paints later', () => {
    const h = setup()
    h.loop.start()
    h.loop.stop()
    expect(h.cancelled.length).toBe(1)
    expect(h.listeners.size).toBe(0)
    expect(h.tick(500)).toBe(false)
    h.setMotion(true)
    expect(h.queue.size).toBe(0)
  })
  it('hands the painter time in seconds, rising', () => {
    const h = setup()
    h.loop.start()
    h.tick(1000)
    h.tick(2000)
    const t = h.painted.map((p) => p.t)
    expect(t[t.length - 1]).toBeCloseTo(2, 5)
    expect(t[t.length - 1]!).toBeGreaterThan(t[t.length - 2]!)
  })
})

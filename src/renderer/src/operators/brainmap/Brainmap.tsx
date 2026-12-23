import { useEffect, useMemo, useRef, useState } from 'react'
import type { MemoryNote } from '../../../../shared/contracts'
import { DRAG_CLICK_PX, initialZoom, panBy, wheelFactor, zoomAt, type BrainZoom } from '../../brain/zoom'
import { currentPalette, onThemeChange } from '../../theme/runtime'
import { drawMap, projected, type MapView } from './draw'
import { graphOf } from './graph'
import { layoutOf, nodeAt } from './layout'
import './brainmap.css'

/** A dot is this many pixels easier to hit than it is drawn. */
const HIT_SLACK = 4

export interface BrainmapProps {
  notes: readonly MemoryNote[]
  /** A click on a dot: the file of that note. */
  onOpen(file: string): void
}

/** Slice 211c (B8.5): the empty sentence without notes, else the map. */
export function BrainmapView({ notes, onOpen }: BrainmapProps): React.JSX.Element {
  if (notes.length === 0) return <p className="muted">Notes appear here as dots, joined where one links to another.</p>
  return <MapStage notes={notes} onOpen={onOpen} />
}
export const Brainmap = BrainmapView

/** B8.3, B8.4: one canvas that follows the size of the tab and the theme; wheel and pinch zoom, drag pans, a press that hardly moved opens the note. */
function MapStage({ notes, onOpen }: BrainmapProps): React.JSX.Element {
  const stage = useRef<HTMLDivElement | null>(null)
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [zoom, setZoom] = useState<BrainZoom>(initialZoom)
  const [palette, setPalette] = useState(currentPalette)
  const live = useRef({ size, zoom })
  live.current = { size, zoom }
  const drag = useRef<{ x: number; y: number; startX: number; startY: number; moved: number } | null>(null)

  const graph = useMemo(() => graphOf(notes), [notes])
  const nodes = useMemo(() => layoutOf(graph), [graph])

  useEffect(() => onThemeChange(setPalette), [])

  useEffect(() => {
    const el = stage.current
    if (!el) return undefined
    const measure = (): void => setSize({ w: el.clientWidth, h: el.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Wheel and pinch (a wheel with ctrlKey) zoom around the pointer; native and not passive so preventDefault works.
  useEffect(() => {
    const el = stage.current
    if (!el) return undefined
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault()
      const { w, h } = live.current.size
      if (!w || !h) return
      const rect = el.getBoundingClientRect()
      setZoom(zoomAt(live.current.zoom, wheelFactor(event.deltaY), event.clientX - rect.left, event.clientY - rect.top, w, h))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  useEffect(() => {
    const cv = canvas.current
    if (!cv || !size.w || !size.h) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const pw = Math.round(size.w * dpr)
    const ph = Math.round(size.h * dpr)
    if (cv.width !== pw || cv.height !== ph) {
      cv.width = pw
      cv.height = ph
    }
    const ctx = cv.getContext('2d')
    if (!ctx) return
    drawMap(ctx, nodes, graph.edges, { ...size, zoom }, palette, dpr, Date.now())
  }, [nodes, graph, size, zoom, palette])

  const local = (event: React.PointerEvent): { x: number; y: number } => {
    const rect = stage.current!.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }
  const onPointerDown = (event: React.PointerEvent): void => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture?.(event.pointerId)
    drag.current = { x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, moved: 0 }
  }
  const onPointerMove = (event: React.PointerEvent): void => {
    const d = drag.current
    if (!d) return
    const { w, h } = live.current.size
    d.moved = Math.max(d.moved, Math.hypot(event.clientX - d.startX, event.clientY - d.startY))
    const dx = event.clientX - d.x
    const dy = event.clientY - d.y
    d.x = event.clientX
    d.y = event.clientY
    if (d.moved >= DRAG_CLICK_PX && w && h) setZoom((z) => panBy(z, dx, dy, w, h))
  }
  const onPointerUp = (event: React.PointerEvent): void => {
    const d = drag.current
    drag.current = null
    if (!d || d.moved >= DRAG_CLICK_PX) return
    const view: MapView = { ...live.current.size, zoom: live.current.zoom }
    const p = local(event)
    const hit = nodeAt(projected(nodes, view), p.x, p.y, HIT_SLACK)
    if (hit) onOpen(hit.file)
  }

  return (
    <div className="bm-stage" ref={stage} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={() => (drag.current = null)}>
      <canvas aria-hidden="true" ref={canvas} />
    </div>
  )
}

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import type { SessionId } from '../../../shared/contracts'
import { currentPalette, onThemeChange } from '../theme/runtime'
import { api } from '../lib/api'
import { useOverview } from '../overview/OverviewProvider'
import { BrainCard } from './BrainCard'
import { BrainPanel } from './BrainPanel'
import { BrainTags, type DetailLevel } from './BrainTags'
import { BrainChat } from './BrainChat'
import { chooseView } from './actions'
import { doneTracker } from './doneStore'
import { drawFrame, type FrameView, type ScreenPoint } from './frame'
import { build, syncLayout, type LayoutModel } from './layout'
import { RUNTIME_COLOR, sparkKey, toBrainModel, type BrainModelInput, type BrainNeuron } from './model'
import { brainUiReducer, cardPosition, initialBrainUi, type BrainUi } from './uiState'
import { useBrainData } from './useBrainData'
import { centred, clampZoom, detailLevel, DRAG_CLICK_PX, initialZoom, panBy, ZOOM_STEP, zoomAt, zoomLabel, wheelFactor, type BrainZoom } from './zoom'
import './brain.css'

export interface BrainScreenHandlers {
  onHover(id: SessionId): void
  onLeave(id: SessionId): void
  onOpen(id: SessionId): void
  onClose(): void
  onToggleNeeds(): void
  onChooseView(is3d: boolean): void
  onOpenSession(id: SessionId): void
  onPointerDown(event: React.PointerEvent): void
  onPointerMove(event: React.PointerEvent): void
  onPointerUp(): void
  onZoomIn(): void
  onZoomOut(): void
  onZoomReset(): void
}

export interface BrainScreenViewProps {
  model: BrainModelInput
  ui: BrainUi
  handlers: BrainScreenHandlers
  /** Hit area per neuron in px; the running screen sets them every frame, this is the first paint. */
  sizes: Record<SessionId, number>
  /** `sparkKey`s whose wait is active. */
  waiting: ReadonlySet<string>
  light?: boolean
  stageRef?: React.Ref<HTMLDivElement>
  canvasRef?: React.Ref<HTMLCanvasElement>
  /** Slice 105a: the zoom label (`zoomLabel`) and the detail level of the tags. */
  zoomPercent: string
  level: DetailLevel
  /** Slice 105b: the chat inside the open panel; absent (static tests) = an empty area. */
  renderChat?: (n: BrainNeuron) => React.ReactNode
}

const MIN_HIT = 36

function BrainIcon(): React.JSX.Element {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <circle cx="5" cy="6" r="2.2" />
      <circle cx="15" cy="5" r="1.6" />
      <circle cx="11" cy="15" r="2.6" />
      <path d="M6.6 7.6 9.6 12.8M14.4 6.5 12 12.6M7.2 5.8 13.4 5.1" />
    </svg>
  )
}

function Legend({ light }: { light: boolean }): React.JSX.Element {
  const rt = (k: 'claude' | 'codex' | 'copilot'): string => RUNTIME_COLOR[k][light ? 'light' : 'dark']
  return (
    <>
      <div className="brain-legend">
        <span className="brain-muted">Runtime</span>
        <span className="brain-key"><span className="brain-dot" style={{ background: rt('claude') }} />Claude</span>
        <span className="brain-key"><span className="brain-dot" style={{ background: rt('codex') }} />Codex</span>
        <span className="brain-key"><span className="brain-dot" style={{ background: rt('copilot') }} />Copilot</span>
      </div>
      <div className="brain-legend">
        <span className="brain-muted">State</span>
        <span className="brain-key"><span className="brain-swatch lg-working" />working</span>
        <span className="brain-key"><span className="brain-swatch lg-waiting" />waiting for you</span>
        <span className="brain-key"><span className="brain-swatch lg-idle" />idle</span>
        <span className="brain-key"><span className="brain-swatch lg-done" />done</span>
        <span className="brain-key"><span className="brain-swatch lg-error" />error</span>
        <span className="brain-key"><span className="brain-swatch lg-interrupted" />interrupted</span>
        <span className="brain-key"><span className="brain-swatch lg-unread" />unread result</span>
      </div>
      <div className="brain-legend">
        <span className="brain-muted">Synapse</span>
        <span className="brain-key"><span className="brain-line brain-line-thick" />parent to child</span>
        <span className="brain-key"><span className="brain-line" />reads or waits on</span>
      </div>
    </>
  )
}

/** Slice 105b B5.6 (P5): Escape closes the panel unless something handled it or the focus is in a text field. */
export function escapeCloses(event: { defaultPrevented: boolean }, active: Element | null): boolean {
  if (event.defaultPrevented) return false
  if (!active) return true
  const tag = active.tagName.toLowerCase()
  if (tag === 'textarea' || tag === 'input') return false
  return !active.closest('[contenteditable]')
}

/** B5, B7: the screen without state or effects; `BrainScreen` feeds it. */
export function BrainScreenView({ model, ui, handlers, sizes, waiting, light = false, stageRef, canvasRef, zoomPercent, level, renderChat }: BrainScreenViewProps): React.JSX.Element {
  const hover = ui.openId === null && ui.hoverId !== null ? model.neurons.find((n) => n.id === ui.hoverId) : undefined
  const open = ui.openId !== null ? model.neurons.find((n) => n.id === ui.openId) : undefined
  const percent = Number.parseInt(zoomPercent, 10)
  return (
    <section className="brain" aria-label="Agents">
      <header className="brain-top">
        <BrainIcon />
        <h1>Agents</h1>
        <span className="brain-muted">{`${model.neurons.length} agents · ${model.accounts.length} accounts`}</span>
        <div className="brain-grow" />
        <button type="button" className={`brain-needs${ui.needsOnly ? ' on' : ''}`} aria-pressed={ui.needsOnly} onClick={handlers.onToggleNeeds}>
          <span className="brain-needs-dot" />
          <span>Needs me only</span>
          <span className="brain-needs-count">{model.needsCount}</span>
        </button>
        <div className="brain-zoom" role="group" aria-label="Zoom">
          <button type="button" aria-label="Zoom out" disabled={percent <= 100} onClick={handlers.onZoomOut}>
            −
          </button>
          <button type="button" aria-label="Reset zoom" onClick={handlers.onZoomReset}>
            {zoomPercent}
          </button>
          <button type="button" aria-label="Zoom in" disabled={percent >= 600} onClick={handlers.onZoomIn}>
            +
          </button>
        </div>
        <div className="brain-seg" role="radiogroup" aria-label="View">
          <button type="button" role="radio" aria-checked={!ui.is3d} className={ui.is3d ? '' : 'on'} onClick={() => handlers.onChooseView(false)}>
            2D
          </button>
          <button type="button" role="radio" aria-checked={ui.is3d} className={ui.is3d ? 'on' : ''} onClick={() => handlers.onChooseView(true)}>
            3D
          </button>
        </div>
      </header>
      <div className="brain-stage" data-brain-stage="1" ref={stageRef} onPointerDown={handlers.onPointerDown} onPointerMove={handlers.onPointerMove} onPointerUp={handlers.onPointerUp} onPointerLeave={handlers.onPointerUp}>
        <canvas aria-hidden="true" ref={canvasRef} />
        {model.neurons.map((n) => {
          const d = Math.max(MIN_HIT, Math.round(sizes[n.id] ?? MIN_HIT))
          return (
            <button
              key={n.id}
              type="button"
              className="brain-neuron"
              data-session={n.id}
              aria-label={n.aria}
              style={{ width: d, height: d, margin: `${-Math.round(d / 2)}px 0 0 ${-Math.round(d / 2)}px` }}
              onClick={() => handlers.onOpen(n.id)}
              onMouseEnter={() => handlers.onHover(n.id)}
              onMouseLeave={() => handlers.onLeave(n.id)}
              onFocus={() => handlers.onHover(n.id)}
              onBlur={() => handlers.onLeave(n.id)}
            >
              {n.look === 'waiting' && level === 0 ? <span className="brain-wait-label">{`${n.title} · needs you`}</span> : null}
            </button>
          )
        })}
        <BrainTags model={model} level={level} />
        {model.neurons.length === 0 ? <p className="brain-empty">No open sessions. Start one with Cmd+N.</p> : null}
        {hover ? <BrainCard neuron={hover} model={model} waiting={waiting} light={light} x={ui.hx} y={ui.hy} /> : null}
        {open ? <BrainPanel neuron={open} model={model} waiting={waiting} light={light} chat={renderChat?.(open)} handlers={handlers} /> : null}
      </div>
      <footer className="brain-foot">
        <Legend light={light} />
        <div className="brain-grow" />
        <span className="brain-muted">{ui.is3d ? 'Drag to turn · pinch or scroll to zoom · click to chat' : 'Pinch or scroll to zoom · drag to move · click to chat'}</span>
      </footer>
    </section>
  )
}

/** Slice 97b: the Agent Brain screen (route `{ kind: 'brain' }`). */
export function BrainScreen(): React.JSX.Element {
  const { summaries, accounts, profiles, authByAccount, selectSession } = useOverview()
  const data = useBrainData(accounts)
  const [ui, dispatch] = useReducer(brainUiReducer, initialBrainUi)
  const [palette, setPalette] = useState(currentPalette)
  const [now, setNow] = useState(() => Date.now())
  const [waiting, setWaiting] = useState<ReadonlySet<string>>(() => new Set())
  const [is3d, setIs3d] = useState(false)
  const is3dTouched = useRef(false)
  // Slice 105a B2.1: the zoom lives in a ref for the frame loop; the label and the detail level in state, set only when they change.
  const zoom = useRef<BrainZoom>(initialZoom)
  const [zoomPercent, setZoomPercent] = useState(zoomLabel(1))
  const [level, setLevel] = useState<DetailLevel>(0)
  const pan = useRef<{ sx: number; sy: number; lx: number; ly: number; moved: boolean } | null>(null)
  const dragged = useRef(false)

  useEffect(() => onThemeChange(setPalette), [])
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000)
    return () => window.clearInterval(timer)
  }, [])
  // The remembered choice arrives once; a click before that wins.
  useEffect(() => {
    if (data.brain3d !== null && !is3dTouched.current) setIs3d(data.brain3d)
  }, [data.brain3d])

  const model = useMemo(
    () => toBrainModel({ summaries, accounts, profiles, authByAccount, usage: data.usage, snapshot: data.snapshot, doneSeenAt: doneTracker.seen(), now }),
    [summaries, accounts, profiles, authByAccount, data.usage, data.snapshot, now]
  )
  const light = palette.scheme === 'light'
  const uiNow: BrainUi = { ...ui, is3d }

  // The layout: settled once when the screen opens, afterwards only synced (B6.8).
  const layout = useRef<LayoutModel | null>(null)
  if (layout.current === null) layout.current = build(model)
  const synced = useRef(model)
  useEffect(() => {
    if (synced.current === model) return
    synced.current = model
    syncLayout(layout.current!, model, layout.current!.anim.el)
  }, [model])

  // Sparks (B6.6): reads in a ref for the frame loop, active waits in state for the card text.
  const reads = useRef<Array<{ readerId: SessionId; targetId: SessionId; at: number }>>([])
  useEffect(
    () =>
      api.on('brain:spark', (spark) => {
        const key = sparkKey(spark.readerId, spark.targetId)
        if (spark.kind === 'read') {
          reads.current = [...reads.current.filter((r) => performance.now() - r.at < 1500), { readerId: spark.readerId, targetId: spark.targetId, at: performance.now() }]
          return
        }
        setWaiting((current) => {
          const next = new Set(current)
          if (spark.kind === 'wait-start') next.add(key)
          else next.delete(key)
          return next
        })
      }),
    []
  )

  const stageSize = (): { w: number; h: number } => ({ w: stage.current?.clientWidth || 1000, h: stage.current?.clientHeight || 600 })
  const setZoom = useCallback((next: BrainZoom): void => {
    zoom.current = next
    setZoomPercent(zoomLabel(next.z))
    setLevel(detailLevel(next.z))
  }, [])
  /** 2D: the clamped zoom; 3D: always centred (B2.3). */
  const effectiveZoom = (is3d: boolean, w: number, h: number): BrainZoom => (is3d ? centred(zoom.current.z, w, h) : clampZoom(zoom.current, w, h))

  // The frame loop: one canvas, real buttons moved onto their neurons.
  const stage = useRef<HTMLDivElement | null>(null)
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const scr = useRef<Record<string, ScreenPoint>>({})
  const drag = useRef<{ x: number; base: number } | null>(null)
  const base = useRef(0)
  const live = useRef({ ui: uiNow, light, palette, waiting })
  live.current = { ui: uiNow, light, palette, waiting }
  useEffect(() => {
    let raf = 0
    const tick = (ts: number): void => {
      raf = requestAnimationFrame(tick)
      const st = stage.current
      const cv = canvas.current
      const M = layout.current
      if (!st || !cv || !M) return
      const W = st.clientWidth
      const H = st.clientHeight
      if (!W || !H) return
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const pw = Math.round(W * dpr)
      const ph = Math.round(H * dpr)
      if (cv.width !== pw || cv.height !== ph) {
        cv.width = pw
        cv.height = ph
      }
      const ctx = cv.getContext('2d')
      if (!ctx) return
      const l = live.current
      reads.current = reads.current.filter((r) => ts - r.at < 1500)
      const view: FrameView = {
        width: W,
        height: H,
        dpr,
        light: l.light,
        is3d: l.ui.is3d,
        needsOnly: l.ui.needsOnly,
        hoverId: l.ui.hoverId,
        paused: l.ui.hoverId !== null || l.ui.openId !== null || drag.current !== null,
        base: base.current,
        fontUi: l.palette.fontUi,
        fontMono: l.palette.fontMono,
        waiting: l.waiting,
        reads: reads.current,
        bg: l.palette.bg,
        zoom: effectiveZoom(l.ui.is3d, W, H)
      }
      if (!view.is3d) zoom.current = view.zoom!
      scr.current = drawFrame(ctx, M, view, ts)
      for (const el of Array.from(st.querySelectorAll<HTMLElement>('[data-session]'))) {
        const q = scr.current[el.getAttribute('data-session') ?? '']
        if (!q) continue
        const d = Math.max(MIN_HIT, Math.round(q.r * 2 + 12))
        el.style.width = `${d}px`
        el.style.height = `${d}px`
        el.style.margin = `${-Math.round(d / 2)}px 0 0 ${-Math.round(d / 2)}px`
        el.style.transform = `translate(${q.x.toFixed(1)}px,${q.y.toFixed(1)}px)`
        if (view.is3d) el.style.zIndex = String(2000 - Math.round(q.d))
        else el.style.zIndex = ''
      }
      // The detail tags (B3.3): under the neuron, same z-index, the hovered one on top.
      for (const el of Array.from(st.querySelectorAll<HTMLElement>('[data-tag]'))) {
        const id = el.getAttribute('data-tag') ?? ''
        const q = scr.current[id]
        const node = M.by[id]
        if (!q || !node || (view.is3d && q.d > 0)) {
          el.style.display = 'none'
          continue
        }
        el.style.display = ''
        el.style.opacity = String(Math.max(0, Math.min(1, node.vis * node.p.f)))
        el.style.transform = `translate(${q.x.toFixed(1)}px,${(q.y + q.r + 6).toFixed(1)}px) translateX(-50%)`
        if (view.hoverId === id) el.style.zIndex = '5000'
        else if (view.is3d) el.style.zIndex = String(2000 - Math.round(q.d))
        else el.style.zIndex = ''
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])

  // B2.4: wheel and pinch (a wheel with ctrlKey) zoom around the pointer; native and not passive so preventDefault works.
  useEffect(() => {
    const st = stage.current
    if (!st) return
    const onWheel = (event: WheelEvent): void => {
      if (event.target instanceof Element && event.target.closest('.brain-panel')) return
      event.preventDefault()
      const { w, h } = stageSize()
      const is3d = live.current.ui.is3d
      const rect = st.getBoundingClientRect()
      const px = is3d ? w / 2 : event.clientX - rect.left
      const py = is3d ? h / 2 : event.clientY - rect.top
      setZoom(zoomAt(effectiveZoom(is3d, w, h), wheelFactor(event.deltaY), px, py, w, h))
    }
    st.addEventListener('wheel', onWheel, { passive: false })
    return () => st.removeEventListener('wheel', onWheel)
  }, [])

  // Escape closes the panel (B7.1).
  useEffect(() => {
    if (ui.openId === null) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && escapeCloses(event, document.activeElement)) dispatch({ type: 'close' })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ui.openId])
  // A neuron that left while its panel or card was up closes them.
  useEffect(() => {
    if (ui.openId !== null && !model.neurons.some((n) => n.id === ui.openId)) dispatch({ type: 'close' })
  }, [model, ui.openId])

  const handlers = useMemo<BrainScreenHandlers>(
    () => ({
      onHover: (id) => {
        const st = stage.current
        const pos = cardPosition(scr.current[id], st?.clientWidth ?? 1000, st?.clientHeight ?? 600)
        dispatch({ type: 'hover', id, ...pos })
      },
      onLeave: (id) => dispatch({ type: 'leave', id }),
      onOpen: (id) => {
        // A drag that ended on a neuron is not a click (P17).
        if (dragged.current) {
          dragged.current = false
          return
        }
        dispatch({ type: 'open', id })
      },
      onClose: () => dispatch({ type: 'close' }),
      onToggleNeeds: () => dispatch({ type: 'toggleNeeds' }),
      onChooseView: (next) => {
        is3dTouched.current = true
        setIs3d(next)
        void chooseView(api, next).catch(() => setIs3d(!next))
      },
      onOpenSession: (id) => selectSession(id),
      onPointerDown: (event) => {
        if (event.target instanceof Element && event.target.closest('.brain-panel')) return
        dragged.current = false
        if (live.current.ui.is3d) drag.current = { x: event.clientX, base: base.current }
        else pan.current = { sx: event.clientX, sy: event.clientY, lx: event.clientX, ly: event.clientY, moved: false }
      },
      onPointerMove: (event) => {
        if (drag.current) base.current = drag.current.base + (event.clientX - drag.current.x) * 0.006
        const p = pan.current
        if (!p) return
        if (!p.moved && Math.hypot(event.clientX - p.sx, event.clientY - p.sy) <= DRAG_CLICK_PX) return
        p.moved = true
        dragged.current = true
        const { w, h } = stageSize()
        setZoom(panBy(effectiveZoom(false, w, h), event.clientX - p.lx, event.clientY - p.ly, w, h))
        p.lx = event.clientX
        p.ly = event.clientY
      },
      onPointerUp: () => {
        drag.current = null
        pan.current = null
      },
      onZoomIn: () => {
        const { w, h } = stageSize()
        setZoom(zoomAt(effectiveZoom(live.current.ui.is3d, w, h), ZOOM_STEP, w / 2, h / 2, w, h))
      },
      onZoomOut: () => {
        const { w, h } = stageSize()
        setZoom(zoomAt(effectiveZoom(live.current.ui.is3d, w, h), 1 / ZOOM_STEP, w / 2, h / 2, w, h))
      },
      onZoomReset: () => setZoom(initialZoom)
    }),
    [selectSession, setZoom]
  )
  // Slice 105b B5.2: the open agent's chat; keyed by session so switching remounts it (draft, focus, error line).
  const renderChat = useCallback(
    (n: BrainNeuron): React.ReactNode => <BrainChat key={n.id} sessionId={n.id} title={n.title} codex={n.runtime === 'codex'} unread={n.unread} />,
    []
  )

  return <BrainScreenView model={model} ui={uiNow} handlers={handlers} sizes={{}} waiting={waiting} light={light} stageRef={stage} canvasRef={canvas} zoomPercent={zoomPercent} level={level} renderChat={renderChat} />
}

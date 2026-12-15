import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { AccountId, SessionId } from '../../../../../shared/contracts'
import { isMotionOn, onMotionChange } from '../../../theme/motion'
import { api } from '../../../lib/api'
import { metaLine, RUNTIME_NAME, type BrainNeuron } from '../../model'
import { accountColor, accountIndex } from '../colors'
import { createFrameLoop, type FrameLoop } from '../frames'
import { fitsLine, heldButtons } from '../held/held'
import { useHeld } from '../held/useHeld'
import { HeaderTools } from '../HeaderTools'
import type { LensProps } from '../lens'
import { toQuota } from '../quota/quota'
import { useSamples } from '../quota/useSamples'
import { LensTooltip } from '../Tooltip'
import { paintPlanets } from './paint'
import { layoutSystems, planetGroups, starOf, TURN_S, type Grouping, type PlanetSystem } from './planets'
import { buildScene, type PlanetScene, type StarView } from './scene'
import { centred, clampZoom, detailLevel, DRAG_CLICK_PX, initialZoom, panBy, wheelFactor, ZOOM_STEP, zoomAt, zoomLabel, type BrainZoom } from './zoom'
import './planets.css'

const TAU = Math.PI * 2
const MIN_HIT = 36
const DEFAULT_W = 1280
const DEFAULT_H = 700
/** The card of a held session is 190 wide with 10 px of padding each side: this is left for its command. */
const CARD_TEXT_W = 170

let measureCtx: CanvasRenderingContext2D | null | undefined
/** The width of `text` in `font`: a canvas in the app, 7.2 px a character where there is none (static markup). */
function measureText(text: string, font: string): number {
  if (measureCtx === undefined) measureCtx = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
  if (!measureCtx) return text.length * 7.2
  measureCtx.font = font
  return measureCtx.measureText(text).width
}

const shortAge = (ageMs: number): string => {
  const minutes = Math.max(0, Math.floor(ageMs / 60_000))
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h`
}

/** The planet's own button is at least 36 px. */
const hitOf = (r: number): number => Math.max(MIN_HIT, Math.round(r * 2 + 10))

interface Live {
  props: LensProps
  systems: readonly PlanetSystem[]
  stars: ReadonlyMap<string, StarView>
  ages: ReadonlyMap<SessionId, number>
  size: { w: number; h: number }
  slot: ReadonlyMap<AccountId, number>
  grouping: Grouping
}

/**
 * Slice 178: the Planets tab. An account (or a space) is a star, a session a planet, and its place says what it does; only working planets
 * move and what waits for you stops in front of the star with a card. One canvas for the picture, real buttons over every planet.
 */
export function PlanetsLens(props: LensProps & { width?: number; height?: number }): React.JSX.Element {
  const { model, summaries, accounts, spaces, chatFolder, palette, toolsEl, planetsGroup, is3d, onChooseView, onChooseGroup, now, onOpen } = props
  const held = useHeld(props)
  const fixedSize = props.width !== undefined
  const [size, setSize] = useState({ w: props.width ?? DEFAULT_W, h: props.height ?? DEFAULT_H })
  const [z, setZ] = useState(1)
  const [tip, setTip] = useState<{ x: number; y: number; id: SessionId } | null>(null)
  const zoom = useRef<BrainZoom>(initialZoom)
  const stage = useRef<HTMLDivElement | null>(null)
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const loop = useRef<FrameLoop | null>(null)
  const reads = useRef<Array<{ readerId: SessionId; targetId: SessionId; at: number }>>([])
  const hover = useRef<SessionId | null>(null)
  const drag = useRef<{ sx: number; sy: number; lx: number; ly: number; base: number; moved: boolean } | null>(null)
  const dragged = useRef(false)
  const base = useRef(0)
  const orbitT = useRef(0)
  const spin = useRef(0)
  const lastT = useRef(0)

  const groups = useMemo(
    () => planetGroups({ grouping: planetsGroup, neurons: model.neurons, accounts, summaries, spaces, chatFolder }),
    [planetsGroup, model.neurons, accounts, summaries, spaces, chatFolder]
  )
  const ages = useMemo(() => new Map(held.items.map((i) => [i.id, i.ageMs])), [held.items])
  const systems = useMemo(
    () => layoutSystems({ neurons: model.neurons, groups: groups.groups, groupOfId: groups.groupOfId, ages, width: size.w, height: size.h }),
    [model.neurons, groups, ages, size]
  )
  const slot = useMemo(() => accountIndex(accounts), [accounts])
  const accountIds = useMemo(() => accounts.filter((a) => a.deletedAt === null).map((a) => a.id), [accounts])
  const samples = useSamples(accountIds)
  const quota = useMemo(() => toQuota({ accounts, model, samples, now }), [accounts, model, samples, now])
  const stars = useMemo(() => {
    const out = new Map<string, StarView>()
    for (const g of systems) {
      const byAccount = planetsGroup === 'account'
      const card = byAccount && g.accountId !== null ? quota.find((c) => c.accountId === g.accountId) : undefined
      const star = starOf({ card, runtime: byAccount ? RUNTIME_NAME[g.members[0]!.runtime] : null, count: g.members.length })
      out.set(g.id, { ...star, name: g.label, count: g.members.length })
    }
    return out
  }, [systems, quota, planetsGroup])

  const live = useRef<Live>({ props, systems, stars, ages, size, slot, grouping: planetsGroup })
  live.current = { props, systems, stars, ages, size, slot, grouping: planetsGroup }

  /** Moves the buttons and cards onto the scene; the canvas has just been painted from it. */
  const place = useCallback((scene: PlanetScene): void => {
    const st = stage.current
    if (!st) return
    for (const el of Array.from(st.querySelectorAll<HTMLElement>('[data-session]'))) {
      const p = scene.byId.get(el.getAttribute('data-session') ?? '')
      if (!p) continue
      const d = hitOf(p.r)
      el.style.width = `${d}px`
      el.style.height = `${d}px`
      el.style.transform = `translate(${(p.x - d / 2).toFixed(1)}px,${(p.y - d / 2).toFixed(1)}px)`
      el.style.zIndex = String(300 + Math.round(p.depth / 10))
    }
    for (const el of Array.from(st.querySelectorAll<HTMLElement>('[data-card]'))) {
      const c = scene.cards.get(el.getAttribute('data-card') ?? '')
      if (!c) continue
      el.style.transform = `translate(${c.x.toFixed(1)}px,${c.y.toFixed(1)}px)`
      el.style.visibility = c.hidden ? 'hidden' : ''
      el.style.zIndex = '600'
    }
  }, [])

  const paint = (t: number, moving: boolean): void => {
    const L = live.current
    const cv = canvas.current
    if (!cv) return
    const { w, h } = L.size
    const dpr = Math.min(typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1, 2)
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr)
      cv.height = Math.round(h * dpr)
    }
    const ctx = cv.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    const dt = moving ? Math.min(0.1, Math.max(0, t - lastT.current)) : 0
    lastT.current = t
    const p = L.props
    // B3: everything stops on hover; the 3D turn also while dragging and with the chat open.
    if (dt > 0 && hover.current === null) {
      orbitT.current += dt
      if (p.is3d && drag.current === null && !p.chatOpen) spin.current += dt
    }
    const view = {
      is3d: p.is3d,
      angle: 0.42 + base.current + (spin.current * TAU) / TURN_S,
      orbitT: orbitT.current,
      zoom: p.is3d ? centred(zoom.current.z, w, h) : clampZoom(zoom.current, w, h),
      width: w,
      height: h
    }
    if (!p.is3d) zoom.current = view.zoom
    reads.current = reads.current.filter((r) => t * 1000 - r.at < 1500)
    const scene = buildScene({
      systems: L.systems,
      neurons: p.model.neurons,
      links: p.model.links,
      grouping: L.grouping,
      palette: p.palette,
      accountSlot: L.slot,
      stars: L.stars,
      view,
      level: detailLevel(zoom.current.z),
      needsOnly: p.needsOnly,
      hoveredId: hover.current,
      waiting: p.waiting,
      reads: reads.current,
      ages: L.ages,
      measure: (s) => measureText(s, `600 12px ${p.palette.fontUi}`),
      now: p.now
    })
    paintPlanets(ctx, scene, t, moving)
    place(scene)
  }
  const paintRef = useRef(paint)
  paintRef.current = paint

  // The frame loop: 15 frames a second while motion is on, one still picture otherwise; it ends with the tab.
  useEffect(() => {
    const frames = createFrameLoop({
      paint: (t, moving) => paintRef.current(t, moving),
      isMotionOn,
      onMotionChange,
      raf: (cb) => requestAnimationFrame(cb),
      caf: (id) => cancelAnimationFrame(id)
    })
    loop.current = frames
    frames.start()
    return () => {
      frames.stop()
      loop.current = null
    }
  }, [])
  // A size, theme, grouping or data change paints again at once, also while motion is off.
  useEffect(() => {
    loop.current?.repaint()
  })

  // One spark per read (decision 1129); the waits come in through `waiting`.
  useEffect(
    () =>
      api.on('brain:spark', (spark) => {
        if (spark.kind !== 'read') return
        const at = performance.now()
        reads.current = [...reads.current.filter((r) => at - r.at < 1500), { readerId: spark.readerId, targetId: spark.targetId, at }]
      }),
    []
  )

  // The size of the stage.
  useEffect(() => {
    const st = stage.current
    if (!st || fixedSize || typeof ResizeObserver === 'undefined') return
    const measure = (): void => setSize((prev) => (prev.w === st.clientWidth && prev.h === st.clientHeight ? prev : { w: st.clientWidth || DEFAULT_W, h: st.clientHeight || DEFAULT_H }))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(st)
    return () => ro.disconnect()
  }, [fixedSize])

  const effective = (three: boolean, w: number, h: number): BrainZoom => (three ? centred(zoom.current.z, w, h) : clampZoom(zoom.current, w, h))
  const setZoom = useCallback((next: BrainZoom): void => {
    zoom.current = next
    setZ(next.z)
    loop.current?.repaint()
  }, [])

  // B7: wheel and pinch (a wheel with ctrlKey) zoom round the pointer; native and not passive so preventDefault works.
  useEffect(() => {
    const st = stage.current
    if (!st) return
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault()
      const { w, h } = live.current.size
      const three = live.current.props.is3d
      const rect = st.getBoundingClientRect()
      const px = three ? w / 2 : event.clientX - rect.left
      const py = three ? h / 2 : event.clientY - rect.top
      setZoom(zoomAt(effective(three, w, h), wheelFactor(event.deltaY), px, py, w, h))
    }
    st.addEventListener('wheel', onWheel, { passive: false })
    return () => st.removeEventListener('wheel', onWheel)
  }, [setZoom])

  const step = (factor: number): void => {
    const { w, h } = size
    setZoom(zoomAt(effective(is3d, w, h), factor, w / 2, h / 2, w, h))
  }
  const onPointerDown = (event: React.PointerEvent): void => {
    if (event.target instanceof Element && event.target.closest('[data-card]')) return
    dragged.current = false
    drag.current = { sx: event.clientX, sy: event.clientY, lx: event.clientX, ly: event.clientY, base: base.current, moved: false }
  }
  const onPointerMove = (event: React.PointerEvent): void => {
    const d = drag.current
    if (!d) return
    if (!d.moved && Math.hypot(event.clientX - d.sx, event.clientY - d.sy) <= DRAG_CLICK_PX) return
    d.moved = true
    dragged.current = true
    const { w, h } = size
    if (is3d) base.current = d.base + (event.clientX - d.sx) * 0.006
    else zoom.current = panBy(effective(false, w, h), event.clientX - d.lx, event.clientY - d.ly, w, h)
    d.lx = event.clientX
    d.ly = event.clientY
    loop.current?.repaint()
  }
  const onPointerUp = (): void => {
    drag.current = null
  }
  const hoverOn = (n: BrainNeuron, x: number, y: number): void => {
    hover.current = n.id
    setTip({ x: x + 14, y: y + 14, id: n.id })
    loop.current?.repaint()
  }
  const hoverOff = (id: SessionId): void => {
    if (hover.current !== id) return
    hover.current = null
    setTip(null)
    loop.current?.repaint()
  }
  const open = (id: SessionId): void => {
    // A drag that ended on a planet is not a click.
    if (dragged.current) {
      dragged.current = false
      return
    }
    onOpen(id)
  }

  const tipNeuron = tip ? model.neurons.find((n) => n.id === tip.id) : undefined
  const ringKeys = planetsGroup === 'space' ? model.accounts.filter((a) => model.neurons.some((n) => n.accountId === a.id)) : []
  const heldCards = systems.flatMap((g) => g.held.map((n) => ({ n, full: g.fullCards })))
  const percent = Math.round(z * 100)

  return (
    <div className="brain-planets">
      <HeaderTools toolsEl={toolsEl}>
        <div className="brain-seg" role="group" aria-label="Group by">
          <button type="button" aria-pressed={planetsGroup === 'account'} className={planetsGroup === 'account' ? 'on' : ''} onClick={() => onChooseGroup?.('account')}>
            Accounts
          </button>
          <button type="button" aria-pressed={planetsGroup === 'space'} className={planetsGroup === 'space' ? 'on' : ''} onClick={() => onChooseGroup?.('space')}>
            Spaces
          </button>
        </div>
        <div className="brain-zoom" role="group" aria-label="Zoom">
          <button type="button" aria-label="Zoom out" disabled={percent <= 100} onClick={() => step(1 / ZOOM_STEP)}>
            −
          </button>
          <button type="button" aria-label="Reset zoom" onClick={() => setZoom(initialZoom)}>
            {zoomLabel(z)}
          </button>
          <button type="button" aria-label="Zoom in" disabled={percent >= 600} onClick={() => step(ZOOM_STEP)}>
            +
          </button>
        </div>
        <div className="brain-seg" role="radiogroup" aria-label="View">
          <button type="button" role="radio" aria-checked={!is3d} className={is3d ? '' : 'on'} onClick={() => onChooseView(false)}>
            2D
          </button>
          <button type="button" role="radio" aria-checked={is3d} className={is3d ? 'on' : ''} onClick={() => onChooseView(true)}>
            3D
          </button>
        </div>
      </HeaderTools>
      <div className="brain-planets-stage" data-planets-stage="1" ref={stage} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerLeave={onPointerUp}>
        <canvas aria-hidden="true" ref={canvas} />
        {model.neurons.map((n) => (
          <button
            key={n.id}
            type="button"
            className="brain-planet"
            data-session={n.id}
            aria-label={n.aria}
            style={{ width: hitOf(n.r), height: hitOf(n.r) }}
            onClick={() => open(n.id)}
            onMouseEnter={(e) => hoverOn(n, e.clientX, e.clientY)}
            onMouseMove={(e) => setTip((prev) => (prev && prev.id === n.id ? { ...prev, x: e.clientX + 14, y: e.clientY + 14 } : prev))}
            onMouseLeave={() => hoverOff(n.id)}
            onFocus={(e) => {
              const r = e.currentTarget.getBoundingClientRect()
              hoverOn(n, r.right, r.bottom)
            }}
            onBlur={() => hoverOff(n.id)}
          />
        ))}
        {heldCards.map(({ n, full }) => {
          const item = held.items.find((i) => i.id === n.id)
          if (!item) return null
          const age = shortAge(item.ageMs)
          const state = n.kind === 'Out of usage' ? 'limit' : item.kind === 'Error' ? 'error' : 'waiting'
          if (!full)
            return (
              <button key={n.id} type="button" className={`brain-planet-line ${state}`} data-card={n.id} onClick={() => onOpen(n.id)}>
                <span className="brain-pcard-title">{item.title}</span>
                <b>{age}</b>
              </button>
            )
          const whole = held.wholeOf(n.id)
          const ask = item.kind === 'Permission' && whole !== null ? whole : item.text
          const fits = whole !== null && fitsLine(whole, CARD_TEXT_W, (s) => measureText(s, `12px ${palette.fontMono}`))
          const error = held.errors[n.id]
          return (
            <div key={n.id} className={`brain-pcard ${state}`} data-card={n.id}>
              <span className="brain-pcard-row">
                <button type="button" className="brain-pcard-title" onClick={() => onOpen(n.id)}>
                  {item.title}
                </button>
                <b>{age}</b>
              </span>
              {error ? (
                <span className="brain-pcard-text brain-pcard-error" role="alert" onClick={() => held.clearError(n.id)}>
                  {error}
                </span>
              ) : (
                <span className="brain-pcard-text" title={ask}>
                  {ask}
                </span>
              )}
              <span className="brain-pcard-row brain-pcard-buttons">
                {heldButtons(item, whole, fits).map((b) => (
                  <button key={b} type="button" className="brain-pcard-act" disabled={held.isDisabled(item, b)} onClick={() => held.act(n.id, b)}>
                    {b}
                  </button>
                ))}
              </span>
            </div>
          )
        })}
        {model.neurons.length === 0 ? <p className="brain-empty">No open sessions. Start one with Cmd+N.</p> : null}
      </div>
      <footer className="brain-planets-foot">
        <span>Orbits, inner to outer: working, idle, done</span>
        <span>Moons: tasks</span>
        {ringKeys.map((a) => (
          <span key={a.id} className="brain-key">
            <span className="brain-ring" style={{ borderColor: accountColor(a.id, slot, palette) }} />
            {a.label}
          </span>
        ))}
        <span className="brain-key">
          <span className="brain-unread" />
          unread
        </span>
        <div className="brain-grow" />
        <span className="brain-muted">{is3d ? 'Drag to turn · pinch or scroll to zoom · click to chat' : 'Pinch or scroll to zoom · drag to move · click to chat'}</span>
      </footer>
      {tip && tipNeuron ? <LensTooltip x={tip.x} y={tip.y} lines={[tipNeuron.title, metaLine(tipNeuron), tipNeuron.text]} /> : null}
      {held.dialog}
    </div>
  )
}

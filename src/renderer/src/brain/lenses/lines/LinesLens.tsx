import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { AccountId, SessionId } from '../../../../../shared/contracts'
import { providerOf } from '../../../../../shared/provider'
import { isMotionOn, onMotionChange } from '../../../theme/motion'
import { metaLine, RUNTIME_NAME, type BrainNeuron, type Runtime } from '../../model'
import { stateNote } from '../agentState'
import { accountIndex } from '../colors'
import { clock } from '../format'
import { createFrameLoop, type FrameLoop } from '../frames'
import { fitsLine, heldButtons } from '../held/held'
import { useHeld } from '../held/useHeld'
import type { LensProps } from '../lens'
import { toQuota } from '../quota/quota'
import { useSamples } from '../quota/useSamples'
import { LensTooltip } from '../Tooltip'
import { cellKey, HEAD, isHeld, layoutLines, linesGroups, minuteX, type LineTrain } from './lines'
import { paintLines, STILL_T } from './paint'
import { usageAhead, type UsageAhead } from './usageAhead'
import './lines.css'

const EMPTY = 'No open sessions. Start one with Cmd+N.'
const HOVER_MS = 300
const DONE_FADE_MS = 600_000
/** The width a held train takes from its inner line: 10 px padding and a 1.5 px border on each side (`.lines-train.waiting` in lines.css). */
const HELD_INSET = 2 * 10 + 2 * 1.5

/** The width of a line of mono text; the canvas knows the font, a server render guesses. */
let measureCanvas: CanvasRenderingContext2D | null | undefined
function measurer(font: string): (s: string) => number {
  if (measureCanvas === undefined) measureCanvas = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
  const ctx = measureCanvas
  if (!ctx) return (s) => s.length * 7.2
  ctx.font = font
  return (s) => ctx.measureText(s).width
}

/** `<n>m`, from 60 minutes `<n>h`, rounded down. */
const waitText = (ageMs: number): string => {
  const minutes = Math.max(0, Math.floor(ageMs / 60_000))
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h`
}

/** Slice 179: the Lines tab. An account is a railway line, a space a platform, a session a train, the usage the track ahead. `width` and `height` are for tests. */
export function LinesLens(props: LensProps & { width?: number; height?: number }): React.JSX.Element {
  const { model, summaries, accounts, spaces, chatFolder, palette, needsOnly, now, onOpen } = props
  const held = useHeld(props)
  const root = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const loop = useRef<FrameLoop | null>(null)
  const [measured, setMeasured] = useState<{ width: number; height: number } | null>(null)
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set())
  const [tip, setTip] = useState<{ n: BrainNeuron; x: number; y: number } | null>(null)
  const hover = useRef<ReturnType<typeof setTimeout> | null>(null)
  const fixed = props.width !== undefined && props.height !== undefined

  useLayoutEffect(() => {
    const el = root.current
    if (fixed || !el) return
    const measure = (): void => {
      const width = Math.round(el.clientWidth)
      const height = Math.round(el.clientHeight)
      setMeasured((m) => (m && m.width === width && m.height === height ? m : { width, height }))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [fixed])

  useEffect(
    () => () => {
      if (hover.current) clearTimeout(hover.current)
    },
    []
  )

  const size = fixed ? { width: props.width!, height: props.height! } : measured
  const index = useMemo(() => accountIndex(accounts), [accounts])
  const accountIds = useMemo(() => [...index.keys()], [index])
  const samples = useSamples(accountIds)
  const cards = useMemo(() => toQuota({ accounts, model, samples, now }), [accounts, model, samples, now])
  const { groupOfId, groups } = useMemo(() => linesGroups(model.neurons, summaries, spaces, chatFolder), [model.neurons, summaries, spaces, chatFolder])
  const layout = useMemo(
    () => layoutLines({ neurons: model.neurons, groupOfId, groups, accountIds, width: size?.width ?? 0, height: size?.height ?? 0, unfolded }),
    [model.neurons, groupOfId, groups, accountIds, size?.width, size?.height, unfolded]
  )
  const ahead = useMemo(() => {
    const map = new Map<AccountId, UsageAhead>()
    for (const row of layout.rows) map.set(row.accountId, usageAhead(cards.find((c) => c.accountId === row.accountId), model.accounts.find((a) => a.id === row.accountId)?.arcs[0], now))
    return map
  }, [layout.rows, cards, model.accounts, now])
  const railOf = (id: AccountId): string => (index.has(id) ? palette.agents.accounts[index.get(id)!]! : palette.muted)

  const animated = layout.trains.some((t) => t.state === 'working' || t.state === 'waiting' || t.state === 'error')
  const paintRef = useRef<(t: number, moving: boolean) => void>(() => undefined)
  paintRef.current = (t, moving) => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx) return
    const dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    paintLines(ctx, layout, { t: moving ? t : STILL_T, moving, palette, railOf, ahead, links: model.links, needsOnly })
  }
  useEffect(() => {
    if (!animated) return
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
  }, [animated])
  useLayoutEffect(() => {
    if (loop.current) loop.current.repaint()
    else paintRef.current(STILL_T, false)
  }, [layout, palette, needsOnly, ahead, model.links, animated])

  const dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1
  const mono = `12px ${palette.fontMono}`
  const neuronOf = new Map(model.neurons.map((n) => [n.id, n]))
  const itemOf = (id: SessionId): (typeof held.items)[number] | undefined => held.items.find((i) => i.id === id)
  const runtimeOf = (accountId: AccountId): Runtime | null => {
    const n = model.neurons.find((x) => x.accountId === accountId)
    if (n) return n.runtime
    const provider = providerOf(accounts.find((a) => a.id === accountId))
    return provider === 'codex' ? 'codex' : provider === 'copilot' ? 'copilot' : 'claude'
  }

  const startTip = (n: BrainNeuron, e: React.MouseEvent): void => {
    const at = { x: e.clientX + 14, y: e.clientY + 14 }
    if (hover.current) clearTimeout(hover.current)
    hover.current = setTimeout(() => setTip({ n, ...at }), HOVER_MS)
  }
  const stopTip = (): void => {
    if (hover.current) clearTimeout(hover.current)
    hover.current = null
    setTip(null)
  }
  const tipProps = (n: BrainNeuron): { onMouseEnter(e: React.MouseEvent): void; onMouseLeave(): void } => ({ onMouseEnter: (e) => startTip(n, e), onMouseLeave: stopTip })

  const train = (q: LineTrain): React.JSX.Element => {
    const dim = needsOnly && !(q.neuron?.needsMe ?? false)
    const style: React.CSSProperties = { left: q.x, top: q.y, width: q.w, height: q.h }
    const base = `lines-train ${q.state}${q.tight ? ' tight' : ''}${q.folded ? ' dotonly' : ''}${dim ? ' dim' : ''}`
    if (q.kind === 'parked') {
      const titles = q.parkedIds.map((id) => neuronOf.get(id)?.title ?? '')
      return (
        <button key={q.id} type="button" className={`${base} parked`} style={style} aria-label={`Show ${titles.join(', ')}`} onClick={() => setUnfolded((s) => new Set(s).add(cellKey(layout.rows[q.row]!.accountId, layout.cols[q.col]!.id)))}>
          <span className="lines-g idle" />
          <span className="lines-cut">{`${q.parkedIds.length} parked`}</span>
        </button>
      )
    }
    const n = q.neuron!
    const unread = n.unread ? ' unread' : ''
    if (!isHeld(q.state)) {
      const fade = n.doneAt === null ? 1 : 1 - 0.65 * Math.min(1, Math.max(0, (now - n.doneAt) / DONE_FADE_MS))
      const note = stateNote(n, now)
      return (
        <button
          key={q.id}
          type="button"
          className={`${base}${unread}`}
          style={{ ...style, ['--fade' as string]: q.state === 'done' ? fade : 1 }}
          aria-label={n.aria}
          onClick={() => onOpen(n.id)}
          {...tipProps(n)}
        >
          <span className={`lines-g ${q.state}`} />
          {q.folded ? null : (
            <>
              <span className="lines-cut">{n.title}</span>
              {q.state === 'working' && n.tasks > 0 ? <span className="lines-wag" style={{ width: Math.min(5, n.tasks) * 7 }} /> : null}
              {q.state === 'working' && q.w <= 160 ? null : <span className="lines-note">{note}</span>}
            </>
          )}
        </button>
      )
    }
    // Held: the title, the wait, the command or text, the buttons.
    const item = itemOf(n.id)
    const whole = n.whole
    const line = whole ?? n.text
    const fits = whole !== null && fitsLine(whole, q.w - HELD_INSET, measurer(mono))
    const buttons = item ? heldButtons(item, whole, fits) : []
    const failure = held.errors[n.id]
    return (
      <div key={q.id} className={`${base}${unread}`} style={style} {...tipProps(n)}>
        <span className="lines-row">
          <span className={`lines-g ${q.state}`} />
          <button type="button" className="lines-cut lines-tt" aria-label={n.aria} onClick={() => onOpen(n.id)}>
            {n.title}
          </button>
          {item ? <b>{waitText(item.ageMs)}</b> : null}
        </span>
        <span className={`lines-ask${failure ? ' failed' : ''}`} title={failure ?? line}>
          {failure ?? line}
        </span>
        <span className="lines-row lines-btns">
          {item
            ? buttons.map((b) => (
                <button key={b} type="button" className="lines-act" disabled={held.isDisabled(item, b)} onClick={() => held.act(n.id, b)}>
                  {b}
                </button>
              ))
            : null}
        </span>
      </div>
    )
  }

  return (
    <div className="brain-lines" ref={root}>
      {size ? (
        <div className="lines-stage" style={{ width: layout.contentW, height: layout.contentH }}>
          <canvas ref={canvas} className="lines-canvas" aria-hidden="true" width={Math.round(layout.contentW * dpr)} height={Math.round(layout.contentH * dpr)} style={{ width: layout.contentW, height: layout.contentH }} />
          <div className="lines-head" style={{ width: layout.contentW }}>
            <div className="lines-cap" style={{ left: 5, width: layout.L - 28 }}>
              Accounts
              <i />
            </div>
            {layout.cols.length > 0 ? (
              <div className="lines-cap" style={{ left: layout.L + 12, width: layout.R - layout.L - 24 }}>
                Spaces
                <i />
              </div>
            ) : null}
            <div className="lines-cap" style={{ left: layout.R + 14, width: layout.contentW - layout.R - 28 }}>
              Usage ahead
              <i />
            </div>
            {layout.cols.map((c) => (
              <div key={c.id} className="lines-plat lines-plat-head" style={{ left: c.x + 6, width: c.w - 12 }}>
                <div className={`lines-sign${c.folded ? ' small' : ''}`} title={c.label}>
                  <span className="lines-sign-name">{c.label}</span>
                  {c.waiting > 0 ? (
                    <span className="lines-sign-held" aria-label={`${c.waiting} waiting for an answer`}>
                      <span className="lines-diamond" aria-hidden="true" />
                      {c.waiting}
                    </span>
                  ) : null}
                </div>
              </div>
            ))}
            {[0, 60, 120, 180].map((m) => (
              <span key={m} className="lines-hour" style={{ left: minuteX(layout, m) }}>
                {m === 0 ? 'now' : clock(now + m * 60_000)}
              </span>
            ))}
          </div>
          {layout.cols.map((c) => (
            <div key={c.id} className="lines-plat lines-plat-body" style={{ left: c.x + 6, width: c.w - 12, top: HEAD, height: Math.max(0, layout.contentH - HEAD - 6) }} />
          ))}
          {layout.rows.map((row) => {
            const u = ahead.get(row.accountId)
            const known = index.has(row.accountId)
            const label = model.accounts.find((a) => a.id === row.accountId)?.label ?? (known ? accounts.find((a) => a.id === row.accountId)?.label : undefined) ?? 'Unknown account'
            const runtime = runtimeOf(row.accountId)
            const right = (x: number): React.CSSProperties => ({ left: Math.min(Math.max(x, layout.R + 14), layout.contentW - 120) })
            return (
              <div key={row.accountId}>
                <div className="lines-account" style={{ top: row.mid - 37, width: layout.L - 28 - 12 - 8 }}>
                  <span className="lines-pct">{u?.percent === null || !u ? 'n/a' : `${Math.round(u.percent)}%`}</span>
                  <span className="lines-name">
                    <i style={{ background: railOf(row.accountId) }} />
                    <b title={label}>{label}</b>
                  </span>
                  {runtime ? <span className="lines-runtime">{RUNTIME_NAME[runtime]}</span> : null}
                </div>
                {u ? (
                  <>
                    <span className={`lines-ahead above${u.strong ? ' strong' : ''}`} style={{ top: row.mid - 33, ...right(u.stopAt !== null && u.stopAt > 0 ? minuteX(layout, u.stopAt) - 14 : minuteX(layout, 0)) }}>
                      {u.above}
                    </span>
                    {u.below ? (
                      <span className="lines-ahead below" style={u.resetAt !== null ? { top: row.mid + 11, ...right(minuteX(layout, u.resetAt) - 45) } : { top: row.mid + 11, right: 14, textAlign: 'right' }}>
                        {u.below}
                      </span>
                    ) : null}
                  </>
                ) : null}
              </div>
            )
          })}
          {layout.trains.map(train)}
          {model.neurons.length === 0 ? <p className="lines-empty">{EMPTY}</p> : null}
        </div>
      ) : null}
      {tip ? <LensTooltip x={tip.x} y={tip.y} lines={[tip.n.title, metaLine(tip.n), tip.n.text]} /> : null}
      {held.dialog}
    </div>
  )
}

import { useEffect, useMemo, useRef, useState } from 'react'
import type { SessionStateChange, SessionStateKind } from '../../../../../shared/contracts'
import { api } from '../../../lib/api'
import { accountColor, accountIndex, stateColors } from '../colors'
import { clock, duration } from '../format'
import type { LensProps } from '../lens'
import { LensTooltip } from '../Tooltip'
import { toTimeline, type TimelineRow, type TimelineSegment } from './timeline'
import { useHistory } from './useHistory'
import './timeline.css'

type Span = 2 | 8 | 24
const SPANS: readonly Span[] = [2, 8, 24]
const SPAN_TEXT: Record<Span, string> = { 2: '2 hours', 8: '8 hours', 24: '24 hours' }
/** Tick spacing in minutes per span. */
const TICK_MINUTES: Record<Span, number> = { 2: 30, 8: 60, 24: 180 }

const LABEL_W = 230
const RIGHT_PAD = 28
const AXIS_H = 26
const GROUP_H = 20
const ROW_H = 26
const BAR_H = 14
const FOOT_H = 22
const DEFAULT_WIDTH = 900
/** About how many characters of a 12 px title fit between the dot and the column edge. */
const TITLE_CHARS = 30

const STATE_WORDS: Record<SessionStateKind, string> = {
  working: 'working',
  waiting: 'waiting for you',
  limit: 'out of usage',
  idle: 'idle',
  error: 'error',
  interrupted: 'interrupted',
  done: 'done'
}

const cut = (text: string): string => (text.length > TITLE_CHARS ? `${text.slice(0, TITLE_CHARS - 1)}…` : text)

interface Tip {
  x: number
  y: number
  lines: string[]
}

/** The label of an account id: 'Unknown account' when the overview has none (a new or deleted account); null without an id. */
export function accountLabel(accounts: readonly { id: string; label: string }[], id: string | null): string | null {
  return id ? (accounts.find((a) => a.id === id)?.label ?? 'Unknown account') : null
}

/** The tooltip lines of one segment; the account part of the third line carries the label (decision 1950). */
export function tooltipLines(row: TimelineRow, seg: TimelineSegment, label: string | null): string[] {
  const title = row.title.replace(/^↳ /, '')
  if (seg.state === 'unknown') return [title, 'No history recorded']
  return [title, `${STATE_WORDS[seg.state]} · ${duration(seg.to - seg.from)}`, `${clock(seg.from)} - ${clock(seg.to)}${label ? ` · ${label}` : ''}`]
}

/** The Timeline tab: remembers the span, reads the history, and hands both to the view. */
export function TimelineLens(props: LensProps): React.JSX.Element {
  const [span, setSpan] = useState<Span>(8)
  const touched = useRef(false)
  useEffect(() => {
    let live = true
    void api.settings.get().then(
      (s) => {
        if (live && !touched.current) setSpan(s.timelineSpan)
      },
      () => undefined
    )
    const off = api.on('settings:changed', (s) => setSpan(s.timelineSpan))
    return () => {
      live = false
      off()
    }
  }, [])
  const changes = useHistory(span, props.now)
  const onSpan = (next: Span): void => {
    touched.current = true
    setSpan(next)
    void Promise.resolve(api.settings.update({ timelineSpan: next })).catch(() => undefined)
  }
  return <TimelineView {...props} span={span} changes={changes} onSpan={onSpan} />
}

function useWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(DEFAULT_WIDTH)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      const w = Math.floor(el.clientWidth)
      if (w > 0) setWidth(w)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return [ref, width]
}

/** Ticks on a local clock grid: multiples of the spacing since local midnight, inside `[since, now]`. */
function ticksOf(since: number, now: number, minutes: number): number[] {
  const step = minutes * 60_000
  const midnight = new Date(since)
  midnight.setHours(0, 0, 0, 0)
  const out: number[] = []
  for (let t = midnight.getTime() + Math.ceil((since - midnight.getTime()) / step) * step; t <= now; t += step) out.push(t)
  return out
}

interface TimelineViewProps extends LensProps {
  span: Span
  changes: SessionStateChange[]
  onSpan(span: Span): void
}

/** The Timeline for a given span and history: the headline, the picker, the chart and the legend. */
export function TimelineView({ summaries, accounts, profiles, spaces, chatFolder, palette, now, onOpen, span, changes, onSpan }: TimelineViewProps): React.JSX.Element {
  const since = now - span * 3_600_000
  const model = useMemo(() => toTimeline({ changes, summaries, accounts, profiles, spaces, chatFolder, since, now }), [changes, summaries, accounts, profiles, spaces, chatFolder, since, now])
  const [hostRef, width] = useWidth()
  const [tip, setTip] = useState<Tip | null>(null)
  const index = useMemo(() => accountIndex(accounts), [accounts])
  const labelOf = (id: string | null): string | null => accountLabel(accounts, id)
  const states = stateColors(palette)
  const shade = (state: SessionStateKind | 'unknown'): string => states[state]

  const picker = (
    <div
      className="brain-timeline-span"
      role="radiogroup"
      aria-label="Span"
      onKeyDown={(e) => {
        const at = SPANS.indexOf(span)
        const next = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? SPANS[Math.min(SPANS.length - 1, at + 1)] : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? SPANS[Math.max(0, at - 1)] : undefined
        if (next === undefined) return
        e.preventDefault()
        onSpan(next)
      }}
    >
      {SPANS.map((s) => (
        <button key={s} type="button" role="radio" aria-checked={s === span} tabIndex={s === span ? 0 : -1} className={s === span ? 'on' : undefined} onClick={() => onSpan(s)}>
          {`${s}h`}
        </button>
      ))}
    </div>
  )

  const rowCount = model.groups.reduce((n, g) => n + g.rows.length, 0)
  if (rowCount === 0) {
    return (
      <div className="brain-timeline">
        <div className="brain-timeline-head">
          <div className="brain-timeline-headline" />
          {picker}
        </div>
        <p className="brain-timeline-empty">{`Nothing happened in the last ${SPAN_TEXT[span]}.`}</p>
      </div>
    )
  }

  const headline = model.longest
    ? `Since ${clock(since)} agents waited on you ${duration(model.totalWait)} in total; longest single wait ${duration(model.longest.ms)} (${model.longest.title}).`
    : `No agent waited on you since ${clock(since)}.`

  const plotW = Math.max(40, width - LABEL_W - RIGHT_PAD)
  const x = (t: number): number => LABEL_W + ((t - since) / (now - since)) * plotW
  const height = AXIS_H + model.groups.reduce((h, g) => h + GROUP_H + g.rows.length * ROW_H, 0) + FOOT_H
  const ticks = ticksOf(since, now, TICK_MINUTES[span])

  const showTip = (event: React.MouseEvent, row: TimelineRow, seg: TimelineSegment): void => {
    const lines = tooltipLines(row, seg, labelOf(row.accountId))
    setTip({ x: event.clientX + 12, y: event.clientY + 12, lines })
  }

  let y = AXIS_H
  const body: React.ReactNode[] = []
  for (const g of model.groups) {
    body.push(
      <text key={`g:${g.id}`} className="brain-timeline-group" x={8} y={y + 14}>
        {g.label}
      </text>
    )
    y += GROUP_H
    for (const row of g.rows) {
      const top = y
      const mid = top + ROW_H / 2
      body.push(
        <g key={row.id} className="brain-timeline-row" role="button" tabIndex={0} aria-label={row.title} onClick={() => onOpen(row.id)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onOpen(row.id)}>
          <rect className="brain-timeline-hit" x={0} y={top} width={LABEL_W + plotW + RIGHT_PAD} height={ROW_H} />
          <circle cx={14} cy={mid} r={4} fill={row.accountId ? accountColor(row.accountId, index, palette) : 'var(--muted)'} />
          <text className="brain-timeline-title" x={26} y={mid + 4}>
            {cut(row.title)}
            <title>{row.title}</title>
          </text>
          {row.segments.map((seg, i) => {
            const x0 = x(seg.from) + 1
            const w = Math.max(1, x(seg.to) - 1 - x0)
            const hover = { onMouseEnter: (e: React.MouseEvent) => showTip(e, row, seg), onMouseMove: (e: React.MouseEvent) => showTip(e, row, seg), onMouseLeave: () => setTip(null) }
            if (seg.state === 'unknown') {
              return (
                <g key={i} {...hover}>
                  <rect x={x0} y={mid - BAR_H / 2} width={w} height={BAR_H} fill="transparent" />
                  <line x1={x0} x2={x0 + w} y1={mid} y2={mid} stroke={shade('unknown')} strokeWidth={1} strokeDasharray="4 3" />
                </g>
              )
            }
            return (
              <g key={i} {...hover}>
                <rect x={x0} y={mid - BAR_H / 2} width={w} height={BAR_H} rx={3} fill={shade(seg.state)} />
                {seg.state === 'limit' ? <rect x={x0} y={mid - BAR_H / 2} width={w} height={BAR_H} rx={3} fill="url(#brain-timeline-hatch)" /> : null}
              </g>
            )
          })}
          {row.doneAt !== null ? <line className="brain-timeline-done" x1={x(row.doneAt)} x2={x(row.doneAt)} y1={mid - BAR_H / 2} y2={mid + BAR_H / 2} strokeWidth={2} /> : null}
        </g>
      )
      y += ROW_H
    }
  }

  const rowAccounts = [...new Set(model.groups.flatMap((g) => g.rows.map((r) => r.accountId)).filter((id): id is string => id !== null))]

  return (
    <div className="brain-timeline">
      <div className="brain-timeline-head">
        <div className="brain-timeline-headline">{headline}</div>
        {picker}
      </div>
      <div className="brain-timeline-chart" ref={hostRef}>
        <svg width={width} height={height} role="group" aria-label={`Timeline of the last ${SPAN_TEXT[span]}`}>
          <defs>
            <pattern id="brain-timeline-hatch" width={6} height={6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width={3} height={6} fill={palette.bg} fillOpacity={0.55} />
            </pattern>
          </defs>
          {ticks.map((t) => (
            <g key={t}>
              <line className="brain-timeline-grid" x1={x(t)} x2={x(t)} y1={AXIS_H - 4} y2={height - FOOT_H} />
              <text className="brain-timeline-tick" x={x(t)} y={AXIS_H - 10} textAnchor="middle">
                {clock(t)}
              </text>
            </g>
          ))}
          {body}
          <line className="brain-timeline-now" x1={x(now)} x2={x(now)} y1={AXIS_H - 4} y2={height - FOOT_H + 4} strokeDasharray="4 3" />
          <text className="brain-timeline-tick" x={x(now)} y={height - 6} textAnchor="middle">
            now
          </text>
        </svg>
      </div>
      <div className="brain-timeline-legend">
        {(['working', 'waiting', 'limit', 'idle', 'error', 'interrupted'] as const).map((state) => (
          <span key={state} className="brain-timeline-key">
            <i className={state === 'limit' ? 'sw hatch' : 'sw'} style={{ backgroundColor: shade(state) }} />
            {STATE_WORDS[state]}
          </span>
        ))}
        <span className="brain-timeline-key">
          <i className="sw done" />
          done
        </span>
        <span className="brain-timeline-key">
          <i className="sw dashed" style={{ borderTopColor: shade('unknown') }} />
          no history recorded
        </span>
        <span className="brain-timeline-key brain-timeline-keyhead">Account</span>
        {rowAccounts.map((id) => (
          <span key={id} className="brain-timeline-key">
            <i className="dot" style={{ background: accountColor(id, index, palette) }} />
            {labelOf(id)}
          </span>
        ))}
      </div>
      {tip ? <LensTooltip x={tip.x} y={tip.y} lines={tip.lines} /> : null}
    </div>
  )
}

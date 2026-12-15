import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { RUNTIME_NAME, type BrainNeuron } from '../../model'
import { accountColor, accountIndex, stateColors } from '../colors'
import { shortTokens } from '../format'
import type { LensProps } from '../lens'
import { LensTooltip } from '../Tooltip'
import { textColours, toMap, type MapAccount } from './map'
import { squarify, type Rect } from './squarify'
import './map.css'

const MIN_HEIGHT = 400
const STATES = ['working', 'waiting', 'error', 'idle', 'done'] as const
const LEGEND: readonly { look: (typeof STATES)[number]; label: string }[] = [
  { look: 'working', label: 'working' },
  { look: 'waiting', label: 'needs you' },
  { look: 'error', label: 'error' },
  { look: 'idle', label: 'idle / interrupted' },
  { look: 'done', label: 'done' }
]

interface Tile {
  rect: Rect
  neuron: BrainNeuron
  groupLabel: string
}
interface Block {
  rect: Rect
  account: MapAccount
  groups: { rect: Rect; label: string }[]
  tiles: Tile[]
}

const inset = (r: Rect, left: number, top: number, right: number, bottom: number): Rect => ({ x: r.x + left, y: r.y + top, w: Math.max(0, r.w - left - right), h: Math.max(0, r.h - top - bottom) })

/** B3: accounts over the whole area, groups inside each block, sessions inside each group. */
function layout(accounts: readonly MapAccount[], width: number, height: number): Block[] {
  return squarify(
    accounts.map((a) => ({ value: a.value, item: a })),
    { x: 0, y: 0, w: width, h: height }
  ).map(({ rect, item: account }) => {
    const groups: Block['groups'] = []
    const tiles: Tile[] = []
    const groupArea = inset(rect, 6, 26, 6, 6)
    for (const g of squarify(
      account.groups.map((gr) => ({ value: gr.value, item: gr })),
      groupArea
    )) {
      groups.push({ rect: g.rect, label: g.item.label })
      const area = inset(g.rect, 2, 16, 2, 2)
      for (const t of squarify(
        g.item.sessions.map((s) => ({ value: s.value, item: s })),
        area
      ))
        tiles.push({ rect: t.rect, neuron: t.item.neuron, groupLabel: g.item.label })
    }
    return { rect, account, groups, tiles }
  })
}

const safeId = (id: string): string => id.replace(/[^A-Za-z0-9_-]/g, '_')

/**
 * Slice 173: the Map lens, a treemap of every shown session: account, then space, then session; area = tokens, colour = state.
 * `width` and `height` override the ResizeObserver (tests only).
 */
export function MapLens(props: LensProps & { width?: number; height?: number }): React.JSX.Element {
  const { model, summaries, accounts, spaces, chatFolder, palette, onOpen } = props
  const stage = useRef<HTMLDivElement>(null)
  const [measured, setMeasured] = useState<{ width: number; height: number } | null>(null)
  const [tip, setTip] = useState<{ tile: Tile; x: number; y: number } | null>(null)
  const tree = useMemo(() => toMap({ model, summaries, spaces, chatFolder }), [model, summaries, spaces, chatFolder])
  const fixed = props.width !== undefined && props.height !== undefined

  useLayoutEffect(() => {
    const el = stage.current
    if (fixed || !el) return
    const measure = (): void => {
      const width = Math.round(el.clientWidth)
      const height = Math.max(MIN_HEIGHT, Math.round(el.clientHeight))
      setMeasured((m) => (m && m.width === width && m.height === height ? m : { width, height }))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [fixed, tree.length])

  if (tree.length === 0) return <div className="brain-map brain-map-empty">No open sessions. Start one with Cmd+N.</div>

  const size = fixed ? { width: props.width!, height: Math.max(MIN_HEIGHT, props.height!) } : measured
  const states = stateColors(palette)
  const shade = (look: keyof typeof states): string => states[look]
  const index = accountIndex(accounts)
  const blocks = size ? layout(tree, size.width, size.height) : []

  return (
    <div className="brain-map">
      <div className="brain-map-stage" ref={stage}>
        {size ? (
          <svg width={size.width} height={size.height} viewBox={`0 0 ${size.width} ${size.height}`} role="group" aria-label="Map of the open sessions: area is tokens, colour is state">
            {blocks.map(({ rect, account, groups, tiles }) => {
              const colour = accountColor(account.id, index, palette)
              return (
                <g key={account.id}>
                  <rect className="map-frame" x={rect.x + 2} y={rect.y + 2} width={Math.max(0, rect.w - 4)} height={Math.max(0, rect.h - 4)} rx={6} fill="none" stroke={colour} strokeWidth={1.5} />
                  <svg x={rect.x} y={rect.y} width={Math.max(0, rect.w)} height={Math.max(0, Math.min(rect.h, 26))}>
                    <text className="map-title" x={10} y={18}>
                      {account.title}
                    </text>
                  </svg>
                  {groups.map((g) => (
                    <svg key={`${g.rect.x}:${g.label}`} x={g.rect.x} y={g.rect.y} width={Math.max(0, g.rect.w)} height={Math.max(0, Math.min(g.rect.h, 16))}>
                      <text className="map-group" x={4} y={12}>
                        {g.label}
                      </text>
                    </svg>
                  ))}
                  {tiles.map((t) => {
                    const n = t.neuron
                    const fill = shade(n.look)
                    const ink = textColours(fill)
                    const w = t.rect.w
                    const h = t.rect.h
                    const clip = `map-clip-${safeId(n.id)}`
                    return (
                      <g
                        key={n.id}
                        className="map-tile"
                        role="button"
                        tabIndex={0}
                        aria-label={n.aria}
                        onClick={() => onOpen(n.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            onOpen(n.id)
                          }
                        }}
                        onMouseMove={(e) => setTip({ tile: t, x: e.clientX + 14, y: e.clientY + 14 })}
                        onMouseLeave={() => setTip((cur) => (cur?.tile.neuron.id === n.id ? null : cur))}
                      >
                        <rect className={n.needsMe ? 'map-pulse' : undefined} x={t.rect.x + 1} y={t.rect.y + 1} width={Math.max(1, w - 2)} height={Math.max(1, h - 2)} rx={4} fill={fill} />
                        <clipPath id={clip}>
                          <rect x={t.rect.x} y={t.rect.y} width={Math.max(0, w - 6)} height={Math.max(0, h)} />
                        </clipPath>
                        <g clipPath={`url(#${clip})`}>
                          {w > 70 && h > 34 ? (
                            <>
                              <text className="map-tile-title" x={t.rect.x + 8} y={t.rect.y + 18} fill={ink.title}>
                                {n.title}
                              </text>
                              <text className="map-tile-sub" x={t.rect.x + 8} y={t.rect.y + 33} fill={ink.sub}>
                                {`${shortTokens(n.tokens)} · ${n.stateWords}`}
                              </text>
                            </>
                          ) : w > 40 && h > 18 ? (
                            <text className="map-tile-sub" x={t.rect.x + 5} y={t.rect.y + 14} fill={ink.sub}>
                              {shortTokens(n.tokens)}
                            </text>
                          ) : null}
                        </g>
                      </g>
                    )
                  })}
                </g>
              )
            })}
          </svg>
        ) : null}
        {tip ? (
          <LensTooltip
            x={tip.x}
            y={tip.y}
            lines={[
              tip.tile.neuron.title,
              `${RUNTIME_NAME[tip.tile.neuron.runtime]} · ${tip.tile.neuron.accountLabel} · ${tip.tile.neuron.stateWords}`,
              tip.tile.neuron.tokens === null ? `${tip.tile.groupLabel} · tokens: not reported` : `${tip.tile.groupLabel} · ${shortTokens(tip.tile.neuron.tokens)} tokens`
            ]}
          />
        ) : null}
      </div>
      <div className="brain-map-legend">
        {LEGEND.map((l) => (
          <span key={l.look} className="brain-key">
            <span className="map-swatch" style={{ background: shade(l.look) }} />
            {l.label}
          </span>
        ))}
        {tree.map((a) => (
          <span key={a.id} className="brain-key">
            <span className="map-swatch map-swatch-frame" style={{ borderColor: accountColor(a.id, index, palette) }} />
            {model.accounts.find((m) => m.id === a.id)?.label ?? a.title}
          </span>
        ))}
      </div>
    </div>
  )
}

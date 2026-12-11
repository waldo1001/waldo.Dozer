import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { SeasonalPackId } from '../../../shared/seasonal'
import { SEASON_ART } from './packs'
import { currentSeason, onSeasonChange } from './runtime'

const SPACING = 28
const EDGE_WIDTH = 14

export interface Bulb {
  x: number
  y: number
  color: string
  /** Seconds: `(i * 0.37) % 2.6`, so the bulbs do not blink together. */
  delay: number
}

/** Slice 165a B6.2: one bulb every 28 px of the edge's height, colours cycling, the wire zigzagging between them. */
export function edgeLayout(height: number, colors: readonly string[]): { bulbs: Bulb[]; wire: string } {
  const count = Math.floor(height / SPACING)
  const bulbs: Bulb[] = Array.from({ length: count }, (_, i) => ({
    x: i % 2 ? 4 : 10,
    y: i * SPACING + SPACING / 2,
    color: colors[i % colors.length] ?? '',
    delay: (i * 0.37) % 2.6
  }))
  const wire = count === 0 ? '' : `M7 0 ${bulbs.map((b, i) => `Q ${i % 2 ? 2 : 12} ${b.y} 7 ${(i + 1) * SPACING}`).join(' ')}`
  return { bulbs, wire }
}

function Lights({ colors, height }: { colors: readonly string[]; height: number }): React.JSX.Element {
  const { bulbs, wire } = edgeLayout(height, colors)
  return (
    <svg width={EDGE_WIDTH} height={height} viewBox={`0 0 ${EDGE_WIDTH} ${Math.max(height, 1)}`}>
      <path d={wire} stroke="var(--muted)" strokeOpacity="0.5" fill="none" strokeWidth="1" />
      {bulbs.map((b, i) => (
        <g key={i} className="season-bulb" style={{ animationDelay: `${b.delay}s` }}>
          <circle cx={b.x} cy={b.y} r="4.5" fill={b.color} opacity="0.25" />
          <circle cx={b.x} cy={b.y} r="2.4" fill={b.color} />
        </g>
      ))}
    </svg>
  )
}

/** B6.3: a 0.8 px line, 78 px long, at right: 6 px, a 7 px spider at its end. */
function Thread(): React.JSX.Element {
  return (
    <svg width={EDGE_WIDTH} height="100" viewBox={`0 0 ${EDGE_WIDTH} 100`}>
      <g className="season-spider">
        <path d="M8 0 V78" stroke="var(--muted)" strokeWidth="0.8" fill="none" />
        <g transform="translate(8 84)" fill="var(--muted)" stroke="var(--muted)" strokeWidth="1">
          <ellipse rx="3.4" ry="4" />
          <path d="M-3 -2 L-7 -5 M-3 0 L-8 0 M-3 2 L-7 6 M3 -2 L7 -5 M3 0 L8 0 M3 2 L7 6" fill="none" />
        </g>
      </g>
    </svg>
  )
}

export interface SeasonEdgeViewProps {
  pack: SeasonalPackId | null
  height: number
  innerRef?: React.Ref<HTMLDivElement>
}

export function SeasonEdgeView({ pack, height, innerRef }: SeasonEdgeViewProps): React.JSX.Element | null {
  const edge = pack ? SEASON_ART[pack]?.edge : null
  if (!edge) return null
  return (
    <div className="season-edge" aria-hidden="true" ref={innerRef}>
      {edge.kind === 'lights' ? <Lights colors={edge.colors} height={height} /> : <Thread />}
    </div>
  )
}

/** A direct child of `.sidebar`, after its backdrop (B6.1). Measures its own height to count the bulbs. */
export function SeasonEdge(): React.JSX.Element | null {
  const pack = useSyncExternalStore(onSeasonChange, currentSeason, () => null)
  const ref = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return undefined
    setHeight(el.clientHeight)
    const observer = new ResizeObserver(() => setHeight(el.clientHeight))
    observer.observe(el)
    return () => observer.disconnect()
  }, [pack])
  return <SeasonEdgeView pack={pack} height={height} innerRef={ref} />
}

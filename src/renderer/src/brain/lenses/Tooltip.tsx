import { useLayoutEffect, useRef, useState } from 'react'

export interface TipBounds {
  left: number
  top: number
  right: number
  bottom: number
}

export interface TipSize {
  width: number
  height: number
}

/** The top left corner for a box of `size` wanted at `x`, `y`, kept inside `bounds` (a box larger than the bounds sits at their top left). */
export function clampTooltip(x: number, y: number, size: TipSize, bounds: TipBounds): { left: number; top: number } {
  return {
    left: Math.max(bounds.left, Math.min(x, bounds.right - size.width)),
    top: Math.max(bounds.top, Math.min(y, bounds.bottom - size.height))
  }
}

function lensBodyBounds(): TipBounds | null {
  if (typeof document === 'undefined') return null
  const el = document.getElementById('brain-lens-body')
  if (!el) return null
  const r = el.getBoundingClientRect()
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
}

/**
 * Slice 169b B6.3: a fixed-position hover box in the colours of the brain's hover card, for the lenses of slices 170-173. The first line is bold.
 * `x`, `y` are viewport pixels; the box is kept inside `bounds` (default: the rectangle of `#brain-lens-body`) using its measured `size`.
 */
export function LensTooltip({ x, y, lines, bounds, size }: { x: number; y: number; lines: readonly string[]; bounds?: TipBounds; size?: TipSize }): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [measured, setMeasured] = useState<TipSize | null>(null)
  useLayoutEffect(() => {
    if (size || !ref.current) return
    const r = ref.current.getBoundingClientRect()
    if (!measured || measured.width !== r.width || measured.height !== r.height) setMeasured({ width: r.width, height: r.height })
  })
  const box = bounds ?? lensBodyBounds()
  const at = box ? clampTooltip(x, y, size ?? measured ?? { width: 300, height: 16 + 18 * lines.length }, box) : { left: x, top: y }
  return (
    <div ref={ref} className="brain-lens-tip" role="tooltip" style={{ left: at.left, top: at.top }}>
      {lines.map((line, i) => (
        <div key={i} className={i === 0 ? 'brain-lens-tip-head' : undefined}>
          {line}
        </div>
      ))}
    </div>
  )
}

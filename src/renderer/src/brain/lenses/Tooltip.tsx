/** Slice 169b B6.3: a fixed-position hover box in the colours of the brain's hover card, for the lenses of slices 170-173. The first line is bold. */
export function LensTooltip({ x, y, lines }: { x: number; y: number; lines: readonly string[] }): React.JSX.Element {
  return (
    <div className="brain-lens-tip" role="tooltip" style={{ left: x, top: y }}>
      {lines.map((line, i) => (
        <div key={i} className={i === 0 ? 'brain-lens-tip-head' : undefined}>
          {line}
        </div>
      ))}
    </div>
  )
}

import type { BrainLens } from '../../../../shared/contracts'
import { LENSES } from './lens'

/** B2.2: where an arrow or Home or End goes among the ready tabs (the arrows wrap); null for any other key. */
export function nextLens(ready: readonly BrainLens[], lens: BrainLens, key: string): BrainLens | null {
  if (ready.length === 0) return null
  const at = Math.max(0, ready.indexOf(lens))
  if (key === 'ArrowRight') return ready[(at + 1) % ready.length]!
  if (key === 'ArrowLeft') return ready[(at - 1 + ready.length) % ready.length]!
  if (key === 'Home') return ready[0]!
  if (key === 'End') return ready[ready.length - 1]!
  return null
}

/** Slice 169b B2: the tab strip of the Agents screen, an ARIA tablist (P10) with one tab per ready lens. */
export function LensTabs({ lenses, lens, onChoose }: { lenses: readonly BrainLens[]; lens: BrainLens; onChoose(lens: BrainLens): void }): React.JSX.Element {
  const onKeyDown = (event: React.KeyboardEvent): void => {
    const next = nextLens(lenses, lens, event.key)
    if (next === null) return
    event.preventDefault()
    onChoose(next)
    document.getElementById(`brain-tab-${next}`)?.focus()
  }
  return (
    <div role="tablist" aria-label="Lens" className="brain-lens-tabs" onKeyDown={onKeyDown}>
      {LENSES.filter((l) => lenses.includes(l.id)).map((l) => (
        <button
          key={l.id}
          type="button"
          role="tab"
          id={`brain-tab-${l.id}`}
          aria-selected={l.id === lens}
          aria-controls="brain-lens-body"
          tabIndex={l.id === lens ? 0 : -1}
          className={l.id === lens ? 'on' : ''}
          onClick={() => onChoose(l.id)}
        >
          {l.label}
        </button>
      ))}
    </div>
  )
}

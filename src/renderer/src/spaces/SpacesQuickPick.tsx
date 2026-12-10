import type { Space } from '../../../shared/contracts'

export interface SpacesQuickPickProps {
  rows: readonly Space[]
  active: number | null
  onHover(index: number): void
  onPick(space: Space): void
}

/** Slice 157: the dropdown under the Spaces filter field. The field keeps the focus; the keys are handled there (`nextPickState`). */
export function SpacesQuickPick({ rows, active, onHover, onPick }: SpacesQuickPickProps): React.JSX.Element {
  return (
    <div className="sp-pick" role="listbox" aria-label="Matching spaces">
      {rows.length === 0 ? (
        <p className="sp-pick-empty">No space matches.</p>
      ) : (
        rows.map((space, index) => (
          <button
            key={space.path}
            type="button"
            role="option"
            className={index === active ? 'sp-pick-row active' : 'sp-pick-row'}
            aria-selected={index === active}
            onMouseDown={(e) => e.preventDefault()}
            onMouseEnter={() => onHover(index)}
            onClick={() => onPick(space)}
          >
            {space.favorite === true && (
              <span className="sp-pick-star" aria-hidden>
                ★
              </span>
            )}
            <span className="sp-pick-name">{space.name}</span>
          </button>
        ))
      )}
    </div>
  )
}

import { favoritesLabel, favoritesTitle } from './favorites'

/** Slice 145 (P1, P6-P8): the `Favorites` label as a fold toggle, like `Hidden spaces (n)`; `count` is how many favorites are folded away. */
export function FavoritesToggle({ folded, count, onToggle }: { folded: boolean; count: number; onToggle(): void }): React.JSX.Element {
  return (
    <button type="button" className="sp-done-toggle sp-fav-toggle" aria-expanded={!folded} title={favoritesTitle(folded, count)} onClick={onToggle}>
      <span className="sp-caret" aria-hidden>
        {folded ? '▸' : '▾'}
      </span>
      {favoritesLabel(folded, count)}
    </button>
  )
}

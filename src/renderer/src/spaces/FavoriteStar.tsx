/** Slice 102 (P6): the filled star before a favorite's name; a click removes the favorite without selecting the space or toggling the caret. */
export function FavoriteStar({ name, onRemove }: { name: string; onRemove(): void }): React.JSX.Element {
  return (
    <button
      type="button"
      className="sp-star"
      aria-label={`Remove ${name} from favorites`}
      title="Remove from favorites"
      onClick={(e) => {
        e.stopPropagation()
        onRemove()
      }}
    >
      ★
    </button>
  )
}

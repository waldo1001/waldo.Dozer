import type { HeadToggle } from './headToggle'

/** The toggle beside the New session icon in the Spaces header (slice 61 B2). */
export function SpacesHeadToggle(props: { toggle: HeadToggle; onToggle: (showAll: boolean) => void }): React.JSX.Element | null {
  const { toggle, onToggle } = props
  if (toggle === null) return null
  return (
    <button type="button" className="sp-head-link" onClick={() => onToggle(toggle.showAll)}>
      {toggle.label}
    </button>
  )
}

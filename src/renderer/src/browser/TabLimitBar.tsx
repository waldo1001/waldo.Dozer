import { TAB_LIMIT_BAR_TEXT } from '../../../shared/browser'

/** Slice 254b (B3): a page asked for a ninth tab; the bar says so, in the shape of the passkey bar. */
export function TabLimitBar({ onDismiss }: { onDismiss: () => void }): React.JSX.Element {
  return (
    <div className="browser-downloads" role="note" aria-label="Tabs">
      <span className="browser-download-text">{TAB_LIMIT_BAR_TEXT}</span>
      <button className="button small" onClick={onDismiss}>
        Dismiss
      </button>
    </div>
  )
}

import { PASSKEY_HINT_BAR_TEXT } from '../../../shared/browser'

/** Slice 146 (B6): Entra waits for a passkey that this browser cannot give; the bar says so, in the shape of the download bar. */
export function PasskeyHintBar({ onDismiss }: { onDismiss: () => void }): React.JSX.Element {
  return (
    <div className="browser-downloads" role="note" aria-label="Passkey">
      <span className="browser-download-text">{PASSKEY_HINT_BAR_TEXT}</span>
      <button className="button small" onClick={onDismiss}>
        Dismiss
      </button>
    </div>
  )
}

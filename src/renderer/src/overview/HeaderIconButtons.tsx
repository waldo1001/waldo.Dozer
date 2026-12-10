import { UiIcon } from '../icons/UiIcon'

/** Slice 156b: the session header's handover button as an icon; the tooltip is the name, a disabled button shows its reason. */
export function HandoverIconButton({ enabled, reason, onClick }: { enabled: boolean; reason: string; onClick: () => void }): React.JSX.Element {
  const label = enabled ? 'Continue on another account' : reason
  return (
    <button className="ov-button ov-icon-button" disabled={!enabled} title={label} aria-label={label} onClick={onClick}>
      <UiIcon name="handover" />
    </button>
  )
}

/** Slice 156b: the session header's Done button as an icon. */
export function DoneIconButton({ canDone, offline, onClick }: { canDone: boolean; offline: string | null; onClick: () => void }): React.JSX.Element {
  const label = offline ?? (canDone ? 'Mark done (it stays in the archive)' : 'Only a session that is not working can be marked done')
  return (
    <button className="ov-button ov-icon-button" disabled={!canDone || offline !== null} title={label} aria-label={label} onClick={onClick}>
      <UiIcon name="done" />
    </button>
  )
}

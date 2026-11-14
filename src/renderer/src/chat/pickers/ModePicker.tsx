import type { PermissionMode } from '../../../../shared/contracts'
import { modeOptions, type ModeMenuEntry } from './modes'
import './pickers.css'

interface Props<M extends string> {
  mode: M
  onChange: (mode: M) => void
  /** Slice 68c: the entries to show (a Codex session passes its three modes); absent: the permission modes Claunes offers. */
  options?: readonly (Omit<ModeMenuEntry, 'value'> & { value: M })[]
  style?: 'compact' | 'default'
  disabled?: boolean
  id?: string
  label?: string
}

/** A menu of the permission modes Claunes offers (never bypassPermissions); with `options` it is the menu of any mode set. */
export function ModePicker<M extends string = PermissionMode>({ mode, onChange, options, style = 'compact', disabled = false, id, label = 'Permission mode' }: Props<M>): React.JSX.Element {
  const entries = options ?? (modeOptions(mode as PermissionMode) as unknown as readonly (Omit<ModeMenuEntry, 'value'> & { value: M })[])
  return (
    <select
      id={id}
      className={`picker picker-${style}${mode === 'plan' ? ' picker-plan' : ''}`}
      aria-label={label}
      title={entries.find((o) => o.value === mode)?.hint}
      value={mode}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value as M)}
    >
      {entries.map((o) => (
        <option key={o.value} value={o.value} disabled={o.disabled} title={o.hint}>
          {o.label}
        </option>
      ))}
    </select>
  )
}

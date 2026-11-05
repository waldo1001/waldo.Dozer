import type { PermissionMode } from '../../../../shared/contracts'
import { modeOptions } from './modes'
import './pickers.css'

interface Props {
  mode: PermissionMode
  onChange: (mode: PermissionMode) => void
  style?: 'compact' | 'default'
  disabled?: boolean
  id?: string
}

/** A menu of the permission modes Claunes offers (never bypassPermissions). */
export function ModePicker({ mode, onChange, style = 'compact', disabled = false, id }: Props): React.JSX.Element {
  const options = modeOptions(mode)
  return (
    <select
      id={id}
      className={`picker picker-${style}${mode === 'plan' ? ' picker-plan' : ''}`}
      aria-label="Permission mode"
      title={options.find((o) => o.value === mode)?.hint}
      value={mode}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value as PermissionMode)}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value} disabled={o.disabled} title={o.hint}>
          {o.label}
        </option>
      ))}
    </select>
  )
}

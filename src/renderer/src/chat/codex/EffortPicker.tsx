import type { ModelList } from '../../../../shared/contracts'
import '../pickers/pickers.css'
import { effortChoiceOf, effortOptions, effortToSend, selectedEffort } from './effort'

interface Props {
  list: ModelList | null
  /** The model of the session or of the form; null = the account's default. */
  model: string | null
  /** The chosen effort; null = the model's default. */
  value: string | null
  onChange: (value: string | null) => void
  /** `compact`: the session header. `default`: a form field (profile settings). */
  style?: 'compact' | 'default'
  disabled?: boolean
  id?: string
}

/** Slice 68c, B12.3 (P19): a second small menu next to the model menu, for a Codex session or chat. Hidden when the model has no efforts. */
export function EffortPicker({ list, model, value, onChange, style = 'compact', disabled = false, id }: Props): React.JSX.Element | null {
  const choice = effortChoiceOf(list, model)
  const options = effortOptions(choice)
  if (options.length === 0) return null
  const selected = selectedEffort(choice, value)
  return (
    <select
      id={id}
      className={`picker picker-${style}`}
      aria-label="Effort"
      title={options.find((o) => o.value === selected)?.hint}
      value={selected}
      disabled={disabled}
      onChange={(event) => onChange(effortToSend(choice, event.target.value))}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value} title={o.hint}>
          {o.label}
        </option>
      ))}
    </select>
  )
}

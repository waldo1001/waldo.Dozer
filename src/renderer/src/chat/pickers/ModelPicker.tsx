import type { ModelList } from '../../../../shared/contracts'
import { modelOptions, selectedModelValue } from './models'
import './pickers.css'

interface Props {
  list: ModelList | null
  /** null = Claude Code's own default. */
  value: string | null
  onChange: (value: string | null) => void
  /** `compact`: the session header. `default`: a form field (profile settings). */
  style?: 'compact' | 'default'
  disabled?: boolean
  id?: string
  /** Slice 68c: the hint of the Default entry; a Codex menu says Codex's own default. */
  defaultHint?: string
  /** Slice 186c: a local model account has no Default entry (it runs only its one model). */
  hideDefault?: boolean
}

/** A menu of the models. The first entry, Default, is `null`. A note says when the list is the static one. */
export function ModelPicker({ list, value, onChange, style = 'compact', disabled = false, id, defaultHint, hideDefault = false }: Props): React.JSX.Element {
  const options = modelOptions(list, value, defaultHint, hideDefault)
  const selected = selectedModelValue(list, value)
  const select = (
    <select
      id={id}
      className={`picker picker-${style}`}
      aria-label="Model"
      title={options.find((o) => o.value === selected)?.hint}
      value={selected ?? ''}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value === '' ? null : event.target.value)}
    >
      {options.map((o) => (
        <option key={o.value ?? ''} value={o.value ?? ''} title={o.hint}>
          {o.label}
        </option>
      ))}
    </select>
  )
  if (style === 'compact') return select
  return (
    <>
      {select}
      {list?.note ? <span className="hint">Model list: {list.note}.</span> : null}
    </>
  )
}

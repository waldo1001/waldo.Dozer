import { useState } from 'react'
import type { Operator, OperatorResult, Space } from '../../../../shared/contracts'
import { pathKey, spaceNameOf, spacesOf } from '../../../../shared/operatorReach'
import { api } from '../../lib/api'
import { useOverview } from '../../overview/OverviewProvider'
import { friendlyError } from '../../shell/errors'

/** Slice 212b (B8.1, P17): the block `Spaces` of the operator's screen. Each control calls its `api.operators` call at once, outside `Save`. */

/** The spaces of the user that are not hidden and not yet on the operator's list, by name, then path (B8.1). */
export function availableSpaces(operator: Pick<Operator, 'spaces'>, spaces: readonly Space[]): Space[] {
  const listed = new Set(spacesOf(operator).map((s) => pathKey(s.path)))
  return spaces.filter((s) => !s.hidden && !listed.has(pathKey(s.path))).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
}

/** B8.1: null when the call went through, else the text to show under the block. */
export async function applySpaceCall(call: () => Promise<OperatorResult>): Promise<string | null> {
  try {
    const result = await call()
    return result.ok ? null : result.error
  } catch (e) {
    return friendlyError(e)
  }
}

export interface SpacesListViewProps {
  operator: Operator
  /** Every space of the user, hidden ones too (a listed path that is not among the visible ones reads `not available`). */
  spaces: readonly Space[]
  /** The path chosen in `Add a space`, `''` for none. */
  choice: string
  busy: boolean
  error: string | null
  onChoice(path: string): void
  onAdd(path: string): void
  onRemove(path: string): void
  onAlwaysAllow(path: string, on: boolean): void
}

export function SpacesListView({ operator, spaces, choice, busy, error, onChoice, onAdd, onRemove, onAlwaysAllow }: SpacesListViewProps): React.JSX.Element {
  const listed = spacesOf(operator)
  const visible = new Set(spaces.filter((s) => !s.hidden).map((s) => pathKey(s.path)))
  const options = availableSpaces(operator, spaces)
  return (
    <div className="field op-spaces" role="group" aria-label="Spaces">
      <span className="label">Spaces</span>
      {listed.length === 0 && <p className="muted small">{`No spaces. ${operator.name} works only in its own folder.`}</p>}
      {listed.map((s) => {
        const name = spaceNameOf(s.path)
        return (
          <div key={pathKey(s.path)} className="op-space-row">
            <span className="op-space-name" title={s.path}>
              {name}
            </span>
            {!visible.has(pathKey(s.path)) && <span className="sch-pill">not available</span>}
            <label className="op-space-allow">
              <input type="checkbox" aria-label={`Always allow sessions in ${name}`} checked={s.alwaysAllow} disabled={busy} onChange={(e) => onAlwaysAllow(s.path, e.target.checked)} />
              <span>Always allow</span>
            </label>
            <button type="button" className="button" disabled={busy} onClick={() => onRemove(s.path)}>
              Remove
            </button>
          </div>
        )
      })}
      <div className="op-space-add">
        <select aria-label="Add a space" value={choice} disabled={busy} onChange={(e) => onChoice(e.target.value)}>
          <option value="">Add a space</option>
          {options.map((s) => (
            <option key={s.path} value={s.path} title={s.path}>
              {s.name}
            </option>
          ))}
        </select>
        <button type="button" className="button" disabled={busy || choice === ''} onClick={() => onAdd(choice)}>
          Add
        </button>
      </div>
      {error !== null && <p className="form-error">{error}</p>}
    </div>
  )
}

/** The container: the user's spaces from the overview, the three calls, the error line. */
export function SpacesList({ operator }: { operator: Operator }): React.JSX.Element {
  const { spaces } = useOverview()
  const [choice, setChoice] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = (call: () => Promise<OperatorResult>, after?: () => void): void => {
    setBusy(true)
    setError(null)
    void applySpaceCall(call).then((text) => {
      setError(text)
      if (text === null) after?.()
      setBusy(false)
    })
  }
  return (
    <SpacesListView
      operator={operator}
      spaces={spaces}
      choice={choice}
      busy={busy}
      error={error}
      onChoice={setChoice}
      onAdd={(path) => run(() => api.operators.addSpace(operator.id, path), () => setChoice(''))}
      onRemove={(path) => run(() => api.operators.removeSpace(operator.id, path))}
      onAlwaysAllow={(path, on) => run(() => api.operators.setAlwaysAllow(operator.id, path, on))}
    />
  )
}

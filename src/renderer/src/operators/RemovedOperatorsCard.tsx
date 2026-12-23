import { useState } from 'react'
import type { Operator } from '../../../shared/contracts'
import { api } from '../lib/api'
import { friendlyError } from '../shell/errors'
import { useOperators } from './useOperators'

/** B9: the operators that are removed, newest removal first. */
export function removedOperators(operators: readonly Operator[]): Operator[] {
  return operators.filter((o) => o.removedAt !== null).sort((a, b) => (a.removedAt! < b.removedAt! ? 1 : a.removedAt! > b.removedAt! ? -1 : a.id < b.id ? -1 : 1))
}

export interface RemovedOperatorsCardViewProps {
  removed: readonly Operator[]
  /** The error of the last Restore per operator id. */
  errors: Readonly<Record<string, string>>
  busy: ReadonlySet<string>
  onRestore(id: string): void
}

/** Slice 210b (B9): the card as a view: nothing when no operator is removed. */
export function RemovedOperatorsCardView({ removed, errors, busy, onRestore }: RemovedOperatorsCardViewProps): React.JSX.Element | null {
  if (removed.length === 0) return null
  return (
    <section className="card" aria-label="Removed operators">
      <div className="card-head">
        <h3>Removed operators</h3>
      </div>
      <ul className="attached-list">
        {removed.map((o) => (
          <li key={o.id}>
            <div className="op-removed-row">
              <strong>{o.name}</strong>
              <span className="muted small">{`Removed ${new Date(o.removedAt!).toLocaleDateString()}`}</span>
              <button className="button" disabled={busy.has(o.id)} onClick={() => onRestore(o.id)}>
                Restore
              </button>
            </div>
            {errors[o.id] !== undefined && <p className="form-error">{errors[o.id]}</p>}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Slice 210b (B9): the card of Settings, after the Assistant card. */
export function RemovedOperatorsCard(): React.JSX.Element | null {
  const { operators } = useOperators()
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set())
  const restore = (id: string): void => {
    setBusy((prev) => new Set(prev).add(id))
    setErrors(({ [id]: _gone, ...rest }) => rest)
    const done = (): void =>
      setBusy((prev) => {
        const next = new Set(prev)
        next.delete(id)
        return next
      })
    api.operators.restore(id).then(
      (result) => {
        if (!result.ok) setErrors((prev) => ({ ...prev, [id]: result.error }))
        done()
      },
      (e: unknown) => {
        setErrors((prev) => ({ ...prev, [id]: friendlyError(e) }))
        done()
      }
    )
  }
  return <RemovedOperatorsCardView removed={removedOperators(operators)} errors={errors} busy={busy} onRestore={restore} />
}

import { useEffect, useState } from 'react'
import type { AppSettings } from '../../../../shared/contracts'
import { OPERATOR_MAX_OPEN, OPERATOR_MAX_SCHEDULES } from '../../../../shared/operatorReach'
import { api } from '../../lib/api'
import { friendlyError } from '../../shell/errors'

/** Slice 212b (B7.2): the card `Operators` of Settings, with the two limits of every operator; each is saved on blur. */

export type LimitKey = 'operatorMaxOpen' | 'operatorMaxSchedules'
export type LimitTexts = Record<LimitKey, string>

const RANGE: Record<LimitKey, { min: number; max: number }> = { operatorMaxOpen: OPERATOR_MAX_OPEN, operatorMaxSchedules: OPERATOR_MAX_SCHEDULES }
const rangeText = (key: LimitKey): string => `${key} must be a whole number from ${RANGE[key].min} to ${RANGE[key].max}`

/** Saves one limit: a text that is not a whole number calls nothing; a refusal of main comes back as its text. */
export async function saveLimit(key: LimitKey, text: string, update: (changes: Partial<AppSettings>) => Promise<AppSettings>): Promise<{ settings: AppSettings | null; error: string | null }> {
  const value = Number(text.trim())
  if (text.trim() === '' || !Number.isInteger(value)) return { settings: null, error: rangeText(key) }
  try {
    return { settings: await update({ [key]: value }), error: null }
  } catch (e) {
    return { settings: null, error: friendlyError(e) }
  }
}

export interface OperatorLimitsCardViewProps {
  values: LimitTexts
  loaded: boolean
  error: string | null
  onChange(key: LimitKey, text: string): void
  onCommit(key: LimitKey): void
}

export function OperatorLimitsCardView({ values, loaded, error, onChange, onCommit }: OperatorLimitsCardViewProps): React.JSX.Element {
  const field = (key: LimitKey, label: string): React.JSX.Element => (
    <label className="field">
      <span className="label">{label}</span>
      <input type="number" aria-label={label} min={RANGE[key].min} max={RANGE[key].max} step={1} disabled={!loaded} value={values[key]} onChange={(e) => onChange(key, e.target.value)} onBlur={() => onCommit(key)} />
    </label>
  )
  return (
    <section className="card" aria-label="Operators">
      <div className="card-head">
        <h3>Operators</h3>
      </div>
      <div className="form">
        {field('operatorMaxOpen', 'Open sessions an operator may have started')}
        {field('operatorMaxSchedules', 'Schedules per operator')}
        <p className="muted small">Each operator has these limits. Lowering one stops nothing that already runs.</p>
        {error !== null && <p className="form-error">{error}</p>}
      </div>
    </section>
  )
}

const textsOf = (s: AppSettings | null): LimitTexts => ({ operatorMaxOpen: String(s?.operatorMaxOpen ?? OPERATOR_MAX_OPEN.default), operatorMaxSchedules: String(s?.operatorMaxSchedules ?? OPERATOR_MAX_SCHEDULES.default) })

/** The container: loads the settings, follows `settings:changed`, saves a field on blur. */
export function OperatorLimitsCard(): React.JSX.Element {
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [drafts, setDrafts] = useState<Partial<LimitTexts>>({})
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let current = true
    const off = api.on('settings:changed', (next) => setSettings(next))
    void api.settings
      .get()
      .then((next) => {
        if (current) setSettings((now) => now ?? next)
      })
      .catch(() => undefined)
    return () => {
      current = false
      off()
    }
  }, [])
  const values = { ...textsOf(settings), ...drafts }
  const commit = (key: LimitKey): void => {
    const text = values[key]
    if (settings !== null && text === textsOf(settings)[key]) return
    setError(null)
    void saveLimit(key, text, (changes) => api.settings.update(changes)).then((out) => {
      if (out.error !== null) setError(out.error)
      else {
        if (out.settings !== null) setSettings(out.settings)
        setDrafts(({ [key]: _saved, ...rest }) => rest)
      }
    })
  }
  return <OperatorLimitsCardView values={values} loaded={settings !== null} error={error} onChange={(key, text) => setDrafts((d) => ({ ...d, [key]: text }))} onCommit={commit} />
}

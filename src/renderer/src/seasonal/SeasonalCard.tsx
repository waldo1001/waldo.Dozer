import { useEffect, useState } from 'react'
import type { AppSettings } from '../../../shared/contracts'
import { PACK_LABELS, SEASONAL_PACK_IDS, packDates, type SeasonalPackId } from '../../../shared/seasonal'
import { availablePacks } from './packs'

type SeasonSettings = Pick<AppSettings, 'seasonalDecorations' | 'seasonalPacksOff'>

export interface SeasonalCardViewProps {
  settings: SeasonSettings
  /** The packs that exist for the app (B3.4), in any order; the card lists them in calendar order. */
  available: readonly SeasonalPackId[]
  today: Date
  error: string | null
  onChange: (changes: Partial<SeasonSettings>) => void
}

/** Slice 165a B11: the main switch and one switch per holiday. Off at the top greys the holidays out and keeps their state. */
export function SeasonalCardView({ settings, available, today, error, onChange }: SeasonalCardViewProps): React.JSX.Element {
  const toggle = (id: SeasonalPackId, on: boolean): void => {
    const off = on ? settings.seasonalPacksOff.filter((x) => x !== id) : [...settings.seasonalPacksOff, id]
    onChange({ seasonalPacksOff: SEASONAL_PACK_IDS.filter((x) => off.includes(x)) })
  }
  return (
    <section className="card" aria-label="Seasonal decorations">
      <div className="card-head">
        <div>
          <h3>Seasonal decorations</h3>
          <p className="muted small">Small touches for the holidays: a hat on the logo, snow or sparkles behind the chat, a greeting on Home. Moving parts follow Theme animations.</p>
        </div>
      </div>
      <label>
        <input type="checkbox" data-pack="main" checked={settings.seasonalDecorations} onChange={(e) => onChange({ seasonalDecorations: e.target.checked })} /> Show seasonal decorations
      </label>
      <ul className="season-packs">
        {SEASONAL_PACK_IDS.filter((id) => available.includes(id)).map((id) => (
          <li key={id}>
            <label>
              <input
                type="checkbox"
                data-pack={id}
                disabled={!settings.seasonalDecorations}
                checked={!settings.seasonalPacksOff.includes(id)}
                onChange={(e) => toggle(id, e.target.checked)}
              />{' '}
              {PACK_LABELS[id]} <span className="muted">{packDates(id, today)}</span>
            </label>
          </li>
        ))}
      </ul>
      {error && <p className="muted small">{`Could not save: ${error}`}</p>}
    </section>
  )
}

/** After the Theme card in Settings. Same structure as KeepAwakeCard. */
export function SeasonalCard(): React.JSX.Element {
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let current = true
    const off = window.claunes.on('settings:changed', (next) => setSettings(next))
    void window.claunes.settings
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
  const change = (changes: Partial<SeasonSettings>): void => {
    setError(null)
    window.claunes.settings.update(changes).then(setSettings, (e: unknown) => setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)))
  }
  return <SeasonalCardView settings={settings ?? { seasonalDecorations: true, seasonalPacksOff: [] }} available={availablePacks()} today={new Date()} error={error} onChange={change} />
}

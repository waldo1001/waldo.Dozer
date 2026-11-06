import { useEffect, useState } from 'react'
import { THEMES, resolvePalette, type ThemeId } from '../../../shared/themes'

export interface ThemeCardViewProps {
  theme: ThemeId
  /** Whether macOS is dark now: the follow-macOS tiles draw the palette in force. */
  systemDark: boolean
  /** False until main has answered `settings.get`. */
  ready: boolean
  error: string | null
  onSelect: (theme: ThemeId) => void
}

/** B11-B13: a static mini preview per theme. No effects, glow or canvas in a tile. */
export function ThemeCardView({ theme, systemDark, ready, error, onSelect }: ThemeCardViewProps): React.JSX.Element {
  return (
    <section className="card" aria-label="Theme">
      <div className="card-head">
        <div>
          <h3>Theme</h3>
          <p className="muted small">Applies to the whole app, at once.</p>
        </div>
      </div>
      <div className="theme-tiles">
        {THEMES.map((t) => {
          const p = resolvePalette(t.id, systemDark)
          const style = {
            '--t-bg': p.bg,
            '--t-side': p.sidebarBg,
            '--t-text': p.text,
            '--t-muted': p.muted,
            '--t-accent': p.accent,
            '--t-font': p.fontUi
          } as React.CSSProperties
          return (
            <button key={t.id} className="theme-tile" type="button" aria-pressed={theme === t.id} disabled={!ready} style={style} onClick={() => onSelect(t.id)}>
              <span className="theme-strip" aria-hidden />
              <span className="theme-body">
                <span className="theme-name">
                  {t.name}
                  {theme === t.id && <span aria-hidden> ✓</span>}
                </span>
                {t.id === 'system' && <span className="theme-sub">Follows macOS</span>}
                <span className="theme-dot" aria-hidden />
              </span>
            </button>
          )
        })}
      </div>
      {error && <p className="muted small">Could not save the theme: {error}</p>}
    </section>
  )
}

const message = (e: unknown): string => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))

/** B13: a click saves through `settings.update` and applies from the answer; `settings:changed` keeps every window in step. */
export function ThemeCard(): React.JSX.Element {
  const [theme, setTheme] = useState<ThemeId | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches)
  useEffect(() => {
    let current = true
    const off = window.claunes.on('settings:changed', (next) => setTheme(next.theme))
    void window.claunes.settings
      .get()
      .then((next) => {
        if (current) setTheme((now) => now ?? next.theme)
      })
      .catch(() => undefined)
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onMedia = (e: MediaQueryListEvent): void => setSystemDark(e.matches)
    media.addEventListener('change', onMedia)
    return () => {
      current = false
      off()
      media.removeEventListener('change', onMedia)
    }
  }, [])
  const select = (next: ThemeId): void => {
    setError(null)
    window.claunes.settings.update({ theme: next }).then((saved) => setTheme(saved.theme), (e: unknown) => setError(message(e)))
  }
  return <ThemeCardView theme={theme ?? 'system'} systemDark={systemDark} ready={theme !== null} error={error} onSelect={select} />
}

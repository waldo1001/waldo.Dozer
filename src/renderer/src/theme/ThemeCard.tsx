import { useEffect, useState } from 'react'
import { IfactoLogo } from './ifacto/IfactoLogo'
import { ThemeEditor, initialDraft, type EditTarget, type EditorDraft } from './ThemeEditor'
import { currentRecipe } from './runtime'
import { MAX_CUSTOM_THEMES, type CustomTheme } from '../../../shared/customThemes'
import { applyRecipe } from '../../../shared/themeRecipe'
import { THEMES, resolvePalette, type Palette, type ThemeId } from '../../../shared/themes'

export interface ThemeCardViewProps {
  theme: ThemeId
  /** Slice 58b: the user's own themes (oldest first) and the id of the selected one; a selected custom theme leaves every built-in tile unpressed. */
  customThemes?: readonly CustomTheme[]
  customTheme?: string | null
  /** Whether macOS is dark now: the follow-macOS tiles draw the palette in force. */
  systemDark: boolean
  /** False until main has answered `settings.get`. */
  ready: boolean
  error: string | null
  /** B15: the Theme animations checkbox. */
  animations: boolean
  animationsError?: string | null
  /** B22: the open editor, rendered below the tiles. */
  editor?: React.ReactNode
  onSelect: (theme: ThemeId) => void
  onSelectCustom?: (id: string) => void
  onEdit?: (target: EditTarget) => void
  onAnimations: (on: boolean) => void
}

const LIMIT_TITLE = `At most ${MAX_CUSTOM_THEMES} custom themes; delete one first`

function tileStyle(p: Palette): React.CSSProperties {
  return { '--t-bg': p.bg, '--t-side': p.sidebarBg, '--t-text': p.text, '--t-muted': p.muted, '--t-accent': p.accent, '--t-font': p.fontUi } as React.CSSProperties
}

/** B11-B13, B21: a static mini preview per theme. No effects, glow or canvas in a tile. */
export function ThemeCardView({ theme, customThemes = [], customTheme = null, systemDark, ready, error, animations, animationsError, editor, onSelect, onSelectCustom, onEdit, onAnimations }: ThemeCardViewProps): React.JSX.Element {
  const full = customThemes.length >= MAX_CUSTOM_THEMES
  const pencil = (name: string, target: EditTarget, limited: boolean): React.JSX.Element => (
    <button className="theme-edit" type="button" aria-label={`Customise ${name}`} title={limited ? LIMIT_TITLE : 'Customise'} disabled={!ready || limited} onClick={() => onEdit?.(target)}>
      ✎
    </button>
  )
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
          const pressed = customTheme === null && theme === t.id
          return (
            <div key={t.id} className="theme-tile-wrap">
              <button className="theme-tile" type="button" aria-pressed={pressed} aria-label={t.id === 'ifacto' ? t.name : undefined} disabled={!ready} style={tileStyle(resolvePalette(t.id, systemDark))} onClick={() => onSelect(t.id)}>
                <span className="theme-strip" aria-hidden />
                <span className="theme-body">
                  <span className="theme-name">
                    {t.id === 'ifacto' ? <IfactoLogo className="theme-logo" alt="" /> : t.name}
                    {pressed && <span aria-hidden> ✓</span>}
                  </span>
                  {t.id === 'system' && <span className="theme-sub">Follows macOS</span>}
                  <span className="theme-dot" aria-hidden />
                </span>
              </button>
              {pencil(t.name, { kind: 'builtin', id: t.id }, full)}
            </div>
          )
        })}
        {customThemes.map((c) => {
          const pressed = customTheme === c.id
          return (
            <div key={c.id} className="theme-tile-wrap">
              <button className="theme-tile" type="button" aria-pressed={pressed} disabled={!ready} style={tileStyle(applyRecipe(resolvePalette(c.recipe.base, systemDark), c.recipe))} onClick={() => onSelectCustom?.(c.id)}>
                <span className="theme-strip" aria-hidden />
                <span className="theme-body">
                  <span className="theme-name">
                    {c.name}
                    {pressed && <span aria-hidden> ✓</span>}
                  </span>
                  <span className="theme-dot" aria-hidden />
                </span>
              </button>
              {pencil(c.name, { kind: 'custom', id: c.id }, false)}
            </div>
          )
        })}
        <button className="theme-tile theme-new" type="button" disabled={!ready || full} title={full ? LIMIT_TITLE : undefined} onClick={() => onEdit?.({ kind: 'new' })}>
          <span className="theme-body">
            <span className="theme-name">
              <span aria-hidden>+ </span>New theme
            </span>
          </span>
        </button>
      </div>
      {editor}
      <label className="theme-animations">
        <input type="checkbox" checked={animations} disabled={!ready} onChange={(e) => onAnimations(e.target.checked)} /> Theme animations
      </label>
      <p className="muted small">Moving backgrounds and the sweep, in the built-in and your own themes. They also stop when macOS Reduce motion is on or the window is not focused.</p>
      {error && <p className="muted small">Could not save the theme: {error}</p>}
      {animationsError && <p className="muted small">Could not save the setting: {animationsError}</p>}
    </section>
  )
}

const message = (e: unknown): string => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))

/** B13: a click saves through `settings.update` and applies from the answer; `settings:changed` keeps every window in step. */
export function ThemeCard(): React.JSX.Element {
  const [theme, setTheme] = useState<ThemeId | null>(null)
  const [customThemes, setCustomThemes] = useState<CustomTheme[]>([])
  const [customTheme, setCustomTheme] = useState<string | null>(null)
  const [animations, setAnimations] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [animationsError, setAnimationsError] = useState<string | null>(null)
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches)
  // B22: one editor at a time; a new `key` replaces the draft without asking (P13).
  const [editing, setEditing] = useState<{ key: number; draft: EditorDraft } | null>(null)
  useEffect(() => {
    let current = true
    const take = (next: { theme: ThemeId; customThemes: CustomTheme[]; customTheme: string | null; themeAnimations: boolean }): void => {
      setTheme(next.theme)
      setCustomThemes(next.customThemes)
      setCustomTheme(next.customTheme)
      setAnimations(next.themeAnimations)
    }
    const off = window.claunes.on('settings:changed', take)
    void window.claunes.settings
      .get()
      .then((next) => {
        if (current) take(next)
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
  const save = (changes: Parameters<typeof window.claunes.settings.update>[0]): Promise<void> =>
    window.claunes.settings.update(changes).then(
      (saved) => {
        setTheme(saved.theme)
        setCustomTheme(saved.customTheme)
        setCustomThemes(saved.customThemes)
      },
      (e: unknown) => {
        setError(message(e))
      }
    )
  const select = (next: ThemeId): void => {
    setError(null)
    void save({ theme: next, customTheme: null })
  }
  const selectCustom = (id: string): void => {
    setError(null)
    void save({ customTheme: id })
  }
  const selectAnimations = (on: boolean): void => {
    setAnimationsError(null)
    window.claunes.settings.update({ themeAnimations: on }).then((saved) => setAnimations(saved.themeAnimations), (e: unknown) => setAnimationsError(message(e)))
  }
  const edit = (target: EditTarget): void => setEditing((now) => ({ key: (now?.key ?? 0) + 1, draft: initialDraft(target, customThemes, currentRecipe()) }))
  return (
    <ThemeCardView
      theme={theme ?? 'system'}
      customThemes={customThemes}
      customTheme={customTheme}
      systemDark={systemDark}
      ready={theme !== null}
      error={error}
      animations={animations}
      animationsError={animationsError}
      editor={editing && <ThemeEditor key={editing.key} draft={editing.draft} customs={customThemes} selected={customTheme} onClose={() => setEditing(null)} />}
      onSelect={select}
      onSelectCustom={selectCustom}
      onEdit={edit}
      onAnimations={selectAnimations}
    />
  )
}

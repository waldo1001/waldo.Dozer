import './editor.css'
import { useEffect, useState } from 'react'
import { previewTheme } from './runtime'
import { MAX_NAME_LENGTH, firstFreeName, nameTaken, type CustomTheme } from '../../../shared/customThemes'
import type { AppSettings } from '../../../shared/contracts'
import { checkAccent } from '../../../shared/themeContrast'
import { BUILTIN_RECIPES, EDITOR_UI_FONTS, MONO_FONTS, UI_FONTS, type BackdropId, type CornerFx, type GlowFx, type MonoFontId, type ThemeRecipe, type UiFontId } from '../../../shared/themeRecipe'
import { PALETTES, THEMES, resolvePalette, type ThemeId } from '../../../shared/themes'

/** B22: what a pencil or the New theme tile opens. */
export type EditTarget = { kind: 'builtin'; id: ThemeId } | { kind: 'custom'; id: string } | { kind: 'new' }

/** B22: what the editor starts from. `id` and `created` are set when an existing custom theme is edited. */
export interface EditorDraft {
  mode: 'new' | 'edit'
  id: string | null
  created: string | null
  name: string
  recipe: ThemeRecipe
  heading: 'New theme' | 'Edit theme'
}

/** B22: a built-in pencil copies the built-in recipe, a custom pencil edits in place, New theme starts from the recipe in force. */
export function initialDraft(target: EditTarget, customs: readonly CustomTheme[], current: ThemeRecipe): EditorDraft {
  if (target.kind === 'custom') {
    const found = customs.find((c) => c.id === target.id)
    if (found) return { mode: 'edit', id: found.id, created: found.created, name: found.name, recipe: { ...found.recipe }, heading: 'Edit theme' }
  }
  if (target.kind === 'builtin') {
    const name = THEMES.find((t) => t.id === target.id)?.name ?? target.id
    return { mode: 'new', id: null, created: null, name: firstFreeName(name, customs, 'copy'), recipe: { ...BUILTIN_RECIPES[target.id] }, heading: 'New theme' }
  }
  return { mode: 'new', id: null, created: null, name: firstFreeName('My theme', customs, 'new'), recipe: { ...current }, heading: 'New theme' }
}

/** B23: the checks before Save, in order; the first failure is the line and disables Save. */
export function editorStatus(name: string, recipe: ThemeRecipe, customs: readonly CustomTheme[], exceptId: string | null): { ok: boolean; text: string } {
  if (name.trim() === '') return { ok: false, text: 'Give the theme a name' }
  if (nameTaken(name, customs, exceptId)) return { ok: false, text: 'A theme with this name already exists' }
  const check = checkAccent(recipe)
  if (!check.ok) return { ok: false, text: `Too little contrast: ${check.label} is ${check.ratio.toFixed(1)}:1, needs ${check.floor}:1` }
  return { ok: true, text: `Contrast OK (lowest ${check.lowest.toFixed(1)}:1)` }
}

export interface SaveEnv {
  randomBytes?: (length: number) => Uint8Array
  now?: () => Date
}

/** B23, P12: one `settings.update` payload: the list with the theme added (16 hex characters of id) or replaced in place, and it becomes the selection. */
export function buildSave(
  draft: { id: string | null; created: string | null; name: string; recipe: ThemeRecipe },
  customs: readonly CustomTheme[],
  env: SaveEnv = {}
): { customThemes: CustomTheme[]; customTheme: string } {
  const bytes = (env.randomBytes ?? ((n) => crypto.getRandomValues(new Uint8Array(n))))(8)
  const id = draft.id ?? Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  const theme: CustomTheme = { id, name: draft.name.trim(), created: draft.created ?? (env.now ?? (() => new Date()))().toISOString(), recipe: draft.recipe }
  const customThemes = draft.id === null ? [...customs, theme] : customs.map((c) => (c.id === draft.id ? theme : c))
  return { customThemes, customTheme: id }
}

/** B24: the list without it; a selected theme falls back to System. */
export function buildDelete(id: string, customs: readonly CustomTheme[], selected: string | null): Partial<AppSettings> {
  const customThemes = customs.filter((c) => c.id !== id)
  return selected === id ? { customThemes, customTheme: null, theme: 'system' } : { customThemes }
}

const GLOWS: readonly { id: GlowFx; name: string }[] = [{ id: 'off', name: 'Off' }, { id: 'soft', name: 'Soft' }, { id: 'wide', name: 'Wide' }]
/** B22.7: Sharp, Default, Pill buttons (iFacto exactly), Round (pill buttons plus 16px cards and inputs). */
const CORNERS: readonly { id: CornerFx; name: string }[] = [{ id: 'sharp', name: 'Sharp' }, { id: 'default', name: 'Default' }, { id: 'pills', name: 'Pill buttons' }, { id: 'round', name: 'Round' }]
/** 58b: None, Matrix rain, Drifting grid; 58d adds Aurora, Starfield, Constellation and Game of Life, in that order. */
const BACKDROPS: readonly { id: BackdropId; name: string }[] = [
  { id: 'none', name: 'None' },
  { id: 'rain', name: 'Matrix rain' },
  { id: 'grid', name: 'Drifting grid' },
  { id: 'aurora', name: 'Aurora' },
  { id: 'starfield', name: 'Starfield' },
  { id: 'constellation', name: 'Constellation' },
  { id: 'life', name: 'Game of Life' }
]
/** B22.3: the distinct accents of every palette, in declaration order. */
const SWATCHES: readonly string[] = [...new Set(Object.values(PALETTES).map((p) => p.accent))]

export interface ThemeEditorViewProps {
  heading: string
  name: string
  recipe: ThemeRecipe
  customs: readonly CustomTheme[]
  /** The id being edited, so its own name is not "taken". */
  exceptId: string | null
  existing: boolean
  confirming: boolean
  saveError: string | null
  saving: boolean
  onName: (name: string) => void
  onRecipe: (patch: Partial<ThemeRecipe>) => void
  onSave: () => void
  onCancel: () => void
  onDelete: () => void
  onConfirmDelete: () => void
  onKeep: () => void
}

/** B22: the controls, in this order. */
export function ThemeEditorView(p: ThemeEditorViewProps): React.JSX.Element {
  const { recipe } = p
  const status = editorStatus(p.name, recipe, p.customs, p.exceptId)
  const line = p.saveError !== null ? `Could not save the theme: ${p.saveError}` : status.text
  const own = recipe.accent !== null && !SWATCHES.includes(recipe.accent)
  const stack = (id: UiFontId): React.CSSProperties => ({ fontFamily: UI_FONTS.find((f) => f.id === id)?.stack })
  return (
    <div className="theme-editor" role="group" aria-label="Theme editor">
      <h4>{p.heading}</h4>
      <label className="theme-editor-field">
        <span>Name</span>
        <input type="text" value={p.name} maxLength={MAX_NAME_LENGTH} onChange={(e) => p.onName(e.target.value)} />
      </label>
      <label className="theme-editor-field">
        <span>Colours</span>
        <select value={recipe.base} onChange={(e) => p.onRecipe({ base: e.target.value as ThemeId })}>
          {THEMES.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="theme-editor-accent">
        <legend>Accent</legend>
        <label className="theme-editor-own">
          <input type="radio" name="theme-accent" checked={recipe.accent === null} onChange={() => p.onRecipe({ accent: null })} />
          <span>Theme&apos;s own</span>
        </label>
        {SWATCHES.map((hex) => (
          <label key={hex} className="theme-swatch">
            <input type="radio" name="theme-accent" aria-label={hex} checked={recipe.accent === hex} onChange={() => p.onRecipe({ accent: hex })} />
            <span className="theme-swatch-dot" title={hex} style={{ background: hex }} />
          </label>
        ))}
        <label className={own ? 'theme-pick theme-pick-on' : 'theme-pick'}>
          <span>Pick…</span>
          <input type="color" value={recipe.accent ?? resolvePalette(recipe.base, false).accent} onChange={(e) => p.onRecipe({ accent: e.target.value.toLowerCase() })} />
        </label>
      </fieldset>
      <label className="theme-editor-field">
        <span>Interface font</span>
        <select value={recipe.fontUi} onChange={(e) => p.onRecipe({ fontUi: e.target.value as UiFontId })}>
          {EDITOR_UI_FONTS.map((f) => (
            <option key={f.id} value={f.id} style={stack(f.id)}>
              {f.name}
            </option>
          ))}
        </select>
      </label>
      <label className="theme-editor-field">
        <span>Reply font</span>
        <select value={recipe.fontAssistant} onChange={(e) => p.onRecipe({ fontAssistant: e.target.value as UiFontId | 'same' })}>
          <option value="same">Same as interface</option>
          {EDITOR_UI_FONTS.map((f) => (
            <option key={f.id} value={f.id} style={stack(f.id)}>
              {f.name}
            </option>
          ))}
        </select>
      </label>
      <label className="theme-editor-field">
        <span>Code and terminal font</span>
        <select value={recipe.fontMono} onChange={(e) => p.onRecipe({ fontMono: e.target.value as MonoFontId })}>
          {MONO_FONTS.map((f) => (
            <option key={f.id} value={f.id} style={{ fontFamily: f.stack }}>
              {f.name}
            </option>
          ))}
        </select>
      </label>
      <label className="theme-editor-field">
        <span>Glow</span>
        <select value={recipe.glow} onChange={(e) => p.onRecipe({ glow: e.target.value as GlowFx })}>
          {GLOWS.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      </label>
      <label className="theme-editor-check">
        <input type="checkbox" checked={recipe.glass} onChange={(e) => p.onRecipe({ glass: e.target.checked })} />
        <span>Glass cards</span>
      </label>
      <label className="theme-editor-check">
        <input type="checkbox" checked={recipe.scanlines} onChange={(e) => p.onRecipe({ scanlines: e.target.checked })} />
        <span>Scanlines</span>
      </label>
      <label className="theme-editor-check">
        <input type="checkbox" checked={recipe.grain} onChange={(e) => p.onRecipe({ grain: e.target.checked })} />
        <span>Film grain</span>
      </label>
      <label className="theme-editor-check">
        <input type="checkbox" checked={recipe.vignette} onChange={(e) => p.onRecipe({ vignette: e.target.checked })} />
        <span>Vignette</span>
      </label>
      <label className="theme-editor-check">
        <input type="checkbox" checked={recipe.neon} onChange={(e) => p.onRecipe({ neon: e.target.checked })} />
        <span>Neon outlines</span>
      </label>
      <label className="theme-editor-field">
        <span>Corners</span>
        <select value={recipe.corners} onChange={(e) => p.onRecipe({ corners: e.target.value as CornerFx })}>
          {CORNERS.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label className="theme-editor-field">
        <span>Background animation</span>
        <select value={recipe.backdrop} onChange={(e) => p.onRecipe({ backdrop: e.target.value as BackdropId })}>
          {BACKDROPS.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </label>
      <label className="theme-editor-check">
        <input type="checkbox" checked={recipe.sweep} onChange={(e) => p.onRecipe({ sweep: e.target.checked })} />
        <span>Sweep</span>
      </label>
      <p className="theme-editor-status" role="status">
        {line}
      </p>
      {p.confirming ? (
        <div className="theme-editor-confirm" role="alertdialog" aria-label="Delete theme">
          <p>{`Delete "${p.name}"? This cannot be undone.`}</p>
          <div className="theme-editor-actions">
            <button className="button destructive" type="button" onClick={p.onConfirmDelete} disabled={p.saving}>
              Delete
            </button>
            <button className="button" type="button" onClick={p.onKeep}>
              Keep
            </button>
          </div>
        </div>
      ) : (
        <div className="theme-editor-actions">
          <button className="button primary" type="button" disabled={!status.ok || p.saving} onClick={p.onSave}>
            Save
          </button>
          <button className="button" type="button" onClick={p.onCancel}>
            Cancel
          </button>
          {p.existing && (
            <button className="button destructive-outline" type="button" onClick={p.onDelete}>
              Delete
            </button>
          )}
        </div>
      )}
    </div>
  )
}

const message = (e: unknown): string => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))

export interface ThemeEditorProps {
  draft: EditorDraft
  customs: readonly CustomTheme[]
  /** The id of the selected custom theme, or null. */
  selected: string | null
  onClose: () => void
}

/** B22-B24: every change previews in this window; Cancel, a successful Save or Delete and unmounting end the preview (P13). */
export function ThemeEditor({ draft, customs, selected, onClose }: ThemeEditorProps): React.JSX.Element {
  const [name, setName] = useState(draft.name)
  const [recipe, setRecipe] = useState(draft.recipe)
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  useEffect(() => {
    previewTheme(recipe)
  }, [recipe])
  useEffect(() => () => previewTheme(null), [])
  const send = (changes: Partial<AppSettings>): void => {
    setSaving(true)
    setSaveError(null)
    window.claunes.settings.update(changes).then(onClose, (e: unknown) => {
      setSaving(false)
      setSaveError(message(e))
      setConfirming(false)
    })
  }
  return (
    <ThemeEditorView
      heading={draft.heading}
      name={name}
      recipe={recipe}
      customs={customs}
      exceptId={draft.id}
      existing={draft.mode === 'edit'}
      confirming={confirming}
      saveError={saveError}
      saving={saving}
      onName={setName}
      onRecipe={(patch) => setRecipe((now) => ({ ...now, ...patch }))}
      onSave={() => send(buildSave({ id: draft.id, created: draft.created, name, recipe }, customs))}
      onCancel={onClose}
      onDelete={() => setConfirming(true)}
      onConfirmDelete={() => draft.id !== null && send(buildDelete(draft.id, customs, selected))}
      onKeep={() => setConfirming(false)}
    />
  )
}

/**
 * Slice 58b (decisions 513-538): the user's own themes. A custom theme is a name plus a recipe; it is stored in `app-settings.json`
 * (`customThemes`, at most 20, oldest first) and selected through `customTheme`. Pure; imported by main and the renderer.
 */
import type { AppSettings } from './contracts'
import { parseRecipe, type ThemeRecipe } from './themeRecipe'
import { THEMES } from './themes'

export const MAX_CUSTOM_THEMES = 20
export const MAX_NAME_LENGTH = 40

export interface CustomTheme {
  id: string
  name: string
  /** ISO date string. */
  created: string
  recipe: ThemeRecipe
}

/** B10: valid only with an id of 8-32 lowercase letters/digits, a name of 1-40 characters after trimming, an ISO date and a valid recipe. */
export function parseCustomTheme(raw: unknown): CustomTheme | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const { id, name, created } = r
  if (typeof id !== 'string' || !/^[a-z0-9]{8,32}$/.test(id)) return null
  if (typeof name !== 'string' || name.trim().length < 1 || name.trim().length > MAX_NAME_LENGTH) return null
  if (typeof created !== 'string' || Number.isNaN(Date.parse(created))) return null
  const recipe = parseRecipe(r['recipe'])
  if (recipe === null) return null
  return { id, name: name.trim(), created, recipe }
}

const key = (name: string): string => name.trim().toLowerCase()

/** B23, P21: taken by a built-in theme or by another custom theme (`exceptId` is the one being edited); case-insensitive, trimmed. */
export function nameTaken(name: string, customs: readonly CustomTheme[], exceptId?: string | null): boolean {
  const wanted = key(name)
  if (THEMES.some((t) => key(t.name) === wanted)) return true
  return customs.some((c) => c.id !== exceptId && key(c.name) === wanted)
}

/**
 * B22: the first name not taken. `copy`: `<base> (custom)`, `<base> (custom 2)`, ...; `new`: `<base>`, `<base> 2`, ... At most 40 characters in
 * total: a long base is cut (the suffix stays, so every number gives a different name).
 */
export function firstFreeName(base: string, customs: readonly CustomTheme[], pattern: 'copy' | 'new'): string {
  for (let n = 1; n < 1000; n++) {
    const suffix = pattern === 'copy' ? (n === 1 ? ' (custom)' : ` (custom ${n})`) : n === 1 ? '' : ` ${n}`
    const name = base.slice(0, MAX_NAME_LENGTH - suffix.length).trimEnd() + suffix
    if (!nameTaken(name, customs)) return name
  }
  return base.slice(0, MAX_NAME_LENGTH)
}

/** B19: the query the main process puts on a renderer URL: the theme, plus the recipe when a custom theme is selected. */
export function themeQuery(settings: Pick<AppSettings, 'theme' | 'customTheme' | 'customThemes'>): Record<string, string> {
  const selected = settings.customTheme === null ? undefined : settings.customThemes.find((t) => t.id === settings.customTheme)
  return selected ? { theme: settings.theme, recipe: JSON.stringify(selected.recipe) } : { theme: settings.theme }
}

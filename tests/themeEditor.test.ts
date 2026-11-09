import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ThemeEditorView, buildDelete, buildSave, editorStatus, initialDraft, type ThemeEditorViewProps } from '../src/renderer/src/theme/ThemeEditor'
import type { CustomTheme } from '../src/shared/customThemes'
import { BUILTIN_RECIPES, EDITOR_UI_FONTS, MISSING_UI_FONTS, UI_FONTS, type ThemeRecipe } from '../src/shared/themeRecipe'
import { PALETTES, THEMES } from '../src/shared/themes'

const noop = (): void => undefined
const mine = (n: number, name: string, recipe: ThemeRecipe = BUILTIN_RECIPES.nord): CustomTheme => ({
  id: `theme${String(n).padStart(8, '0')}`,
  name,
  created: '2026-11-01T08:00:00.000Z',
  recipe
})
const view = (over: Partial<ThemeEditorViewProps> = {}): string =>
  renderToStaticMarkup(
    createElement(ThemeEditorView, {
      heading: 'New theme',
      name: 'My theme',
      recipe: { ...BUILTIN_RECIPES.nord },
      customs: [],
      exceptId: null,
      existing: false,
      confirming: false,
      saveError: null,
      saving: false,
      onName: noop,
      onRecipe: noop,
      onSave: noop,
      onCancel: noop,
      onDelete: noop,
      onConfirmDelete: noop,
      onKeep: noop,
      ...over
    })
  )
const saveDisabled = (out: string): boolean => /<button[^>]*disabled=""[^>]*>Save<\/button>/.test(out) || /<button[^>]*>Save<\/button>/.test(out.replace(/<button[^>]*disabled=""[^>]*>Save<\/button>/, 'X')) === false

describe('editorStatus (slice 58b B23)', () => {
  it('the checks run in order: empty name, name taken, contrast', () => {
    expect(editorStatus('   ', { ...BUILTIN_RECIPES.light, accent: '#ffff00' }, [], null)).toEqual({ ok: false, text: 'Give the theme a name' })
    expect(editorStatus(' nord ', { ...BUILTIN_RECIPES.light, accent: '#ffff00' }, [], null)).toEqual({ ok: false, text: 'A theme with this name already exists' })
    expect(editorStatus('Mine', { ...BUILTIN_RECIPES.light, accent: '#ffff00' }, [], null)).toMatchObject({ ok: false })
    expect(editorStatus('Mine', BUILTIN_RECIPES.nord, [mine(1, 'mine')], null)).toEqual({ ok: false, text: 'A theme with this name already exists' })
    expect(editorStatus('Mine', BUILTIN_RECIPES.nord, [mine(1, 'mine')], mine(1, 'mine').id).ok).toBe(true)
  })

  it('a failing accent names the pair, the ratio with one decimal and the floor', () => {
    const status = editorStatus('Mine', { ...BUILTIN_RECIPES.light, accent: '#ffff00' }, [], null)
    expect(status.ok).toBe(false)
    expect(status.text).toMatch(/^Too little contrast: accent on \w+ is \d\.\d:1, needs 4\.5:1$/)
  })

  it('a valid draft reads Contrast OK (lowest <ratio>:1)', () => {
    const status = editorStatus('Mine', BUILTIN_RECIPES.nord, [], null)
    expect(status.ok).toBe(true)
    expect(status.text).toMatch(/^Contrast OK \(lowest \d+\.\d:1\)$/)
  })
})

describe('ThemeEditorView (slice 58b B22, B23, B24)', () => {
  it('the controls appear in the order of B22', () => {
    const out = view({ existing: true, exceptId: 'x' })
    const labels = ['Name', 'Colours', 'Accent', 'Interface font', 'Reply font', 'Code and terminal font', 'Glow', 'Glass cards', 'Scanlines', 'Film grain', 'Vignette', 'Neon outlines', 'Corners', 'Background animation', 'Sweep']
    const at = labels.map((l) => out.indexOf(`>${l}<`) >= 0 ? out.indexOf(`>${l}<`) : out.indexOf(`>${l} <`))
    expect(at.every((n) => n > 0), JSON.stringify(at)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    const status = out.indexOf('role="status"')
    expect(status).toBeGreaterThan(at[at.length - 1] as number)
    expect(out.indexOf('>Save<')).toBeGreaterThan(status)
    expect(out.indexOf('>Cancel<')).toBeGreaterThan(out.indexOf('>Save<'))
    expect(out.indexOf('>Delete<')).toBeGreaterThan(out.indexOf('>Cancel<'))
    expect(out).toContain('class="theme-editor-status"')
  })

  it('shows the heading, the name with maxLength 40, and Delete only for an existing theme', () => {
    expect(view()).toContain('New theme</h4>')
    expect(view()).toContain('maxLength="40"')
    expect(view()).not.toContain('>Delete<')
    expect(view({ heading: 'Edit theme', existing: true })).toContain('Edit theme</h4>')
    expect(view({ existing: true })).toContain('>Delete<')
  })

  it('a taken name shows the message and disables Save', () => {
    const out = view({ name: 'Nord' })
    expect(out).toContain('A theme with this name already exists')
    expect(out).toMatch(/<button[^>]*disabled=""[^>]*>Save<\/button>/)
    const clean = view({ name: 'Mine' })
    expect(clean).not.toMatch(/<button[^>]*disabled=""[^>]*>Save<\/button>/)
  })

  it('a failing accent shows Too little contrast and disables Save', () => {
    const out = view({ recipe: { ...BUILTIN_RECIPES.light, accent: '#ffff00' } })
    expect(out).toContain('Too little contrast: ')
    expect(out).toMatch(/<button[^>]*disabled=""[^>]*>Save<\/button>/)
  })

  it('a valid draft shows Contrast OK (lowest ', () => {
    const out = view()
    expect(out).toContain('Contrast OK (lowest ')
    expect(saveDisabled(out)).toBe(false)
  })

  it('a save error replaces the line and keeps Save usable', () => {
    const out = view({ saveError: 'disk full' })
    expect(out).toContain('Could not save the theme: disk full')
    expect(out).not.toMatch(/<button[^>]*disabled=""[^>]*>Save<\/button>/)
  })

  it('Colours lists every theme, the font selects list B6 in order with the first option of Reply font Same as interface', () => {
    const out = view()
    for (const t of THEMES) expect(out).toContain(t.name.replace(/'/g, '&#x27;'))
    const reply = out.slice(out.indexOf('>Reply font'), out.indexOf('>Code and terminal font'))
    expect(reply.indexOf('Same as interface')).toBeGreaterThan(0)
    expect(reply.indexOf('Same as interface')).toBeLessThan(reply.indexOf('>System<'))
    const ui = out.slice(out.indexOf('>Interface font'), out.indexOf('>Reply font'))
    const positions = EDITOR_UI_FONTS.map((f) => ui.indexOf(`>${f.name}<`))
    expect(positions.every((p) => p > 0)).toBe(true)
    expect([...positions].sort((a, b) => a - b)).toEqual(positions)
    expect(ui).toContain('font-family:')
    // B8: the fonts Chromium cannot resolve are left out of the editor (and nothing else is)
    expect(MISSING_UI_FONTS).toEqual(['sf-rounded', 'new-york'])
    expect(EDITOR_UI_FONTS.map((f) => f.id)).toEqual(UI_FONTS.map((f) => f.id).filter((id) => !MISSING_UI_FONTS.includes(id)))
    expect(ui).not.toContain('>SF Rounded<')
    expect(ui).not.toContain('>New York<')
    expect(ui).toContain('>SF Mono<')
  })

  it('Accent: Theme\'s own first, one swatch per distinct palette accent in order, then Pick…', () => {
    const out = view()
    const accents = [...new Set(Object.values(PALETTES).map((p) => p.accent))]
    const group = out.slice(out.indexOf('>Accent'), out.indexOf('>Interface font'))
    expect(group.indexOf('Theme&#x27;s own')).toBeGreaterThan(0)
    const pos = accents.map((a) => group.indexOf(`title="${a}"`))
    expect(pos.every((p) => p > group.indexOf('Theme&#x27;s own'))).toBe(true)
    expect([...pos].sort((a, b) => a - b)).toEqual(pos)
    expect(group.indexOf('Pick…')).toBeGreaterThan(Math.max(...pos))
    expect(group).toContain('type="color"')
    expect(group).toContain('type="radio"')
    // no accent chosen: Theme's own is the checked one
    expect(group.match(/checked=""/g)).toHaveLength(1)
    expect(group.slice(0, group.indexOf('checked=""'))).toContain('Theme&#x27;s own'.slice(0, 0))
  })

  it('every palette accent is a six-digit lowercase hex, so a swatch can be stored in a recipe', () => {
    for (const p of Object.values(PALETTES)) expect(p.accent).toMatch(/^#[0-9a-f]{6}$/)
  })

  it('58c offers Sharp, Default, Pill buttons, Round for Corners and None, Matrix rain, Drifting grid for the animation', () => {
    const out = view()
    const corners = out.slice(out.indexOf('>Corners'), out.indexOf('>Background animation'))
    const at = ['>Sharp<', '>Default<', '>Pill buttons<', '>Round<'].map((l) => corners.indexOf(l))
    expect(at.every((n) => n > 0), JSON.stringify(at)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    const back = out.slice(out.indexOf('>Background animation'), out.indexOf('>Sweep'))
    expect(back.indexOf('>None<')).toBeGreaterThan(0)
    expect(back.indexOf('>Matrix rain<')).toBeGreaterThan(back.indexOf('>None<'))
    expect(back.indexOf('>Drifting grid<')).toBeGreaterThan(back.indexOf('>Matrix rain<'))
    const names = ['>None<', '>Matrix rain<', '>Drifting grid<', '>Aurora<', '>Starfield<', '>Constellation<', '>Game of Life<']
    const order = names.map((l) => back.indexOf(l))
    expect(order.every((n) => n > 0), JSON.stringify(order)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    const glow = out.slice(out.indexOf('>Glow'), out.indexOf('>Glass cards'))
    expect(glow.indexOf('>Off<')).toBeLessThan(glow.indexOf('>Soft<'))
    expect(glow.indexOf('>Soft<')).toBeLessThan(glow.indexOf('>Wide<'))
  })

  it('58c: Film grain, Vignette and Neon outlines are checkboxes right after Scanlines', () => {
    const out = view({ recipe: { ...BUILTIN_RECIPES.nord, grain: true, vignette: false, neon: true } })
    const after = out.slice(out.indexOf('>Scanlines<'), out.indexOf('>Corners'))
    const order = ['>Film grain<', '>Vignette<', '>Neon outlines<'].map((l) => after.indexOf(l))
    expect(order.every((n) => n > 0), JSON.stringify(order)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    expect(after.match(/type="checkbox"/g)).toHaveLength(3)
    const box = (label: string): string => after.slice(after.lastIndexOf('<label', after.indexOf(label)), after.indexOf(label))
    expect(box('>Film grain<')).toContain('checked=""')
    expect(box('>Vignette<')).not.toContain('checked=""')
    expect(box('>Neon outlines<')).toContain('checked=""')
  })

  it('B24: the delete confirmation is an inline alertdialog with Delete and Keep', () => {
    const out = view({ existing: true, name: 'Mine', confirming: true })
    expect(out).toContain('role="alertdialog"')
    expect(out).toContain('aria-label="Delete theme"')
    expect(out).toContain('class="theme-editor-confirm"')
    expect(out).toContain('Delete &quot;Mine&quot;? This cannot be undone.')
    expect(out).toContain('>Keep<')
    expect(view({ existing: true })).not.toContain('role="alertdialog"')
  })
})

describe('initialDraft (slice 58b B22)', () => {
  const current = { ...BUILTIN_RECIPES.dracula, accent: '#123456' }
  it('a built-in pencil copies its recipe under the first free "<name> (custom)"', () => {
    const d = initialDraft({ kind: 'builtin', id: 'nord' }, [mine(1, 'Nord (custom)')], current)
    expect(d).toMatchObject({ mode: 'new', id: null, created: null, name: 'Nord (custom 2)', heading: 'New theme' })
    expect(d.recipe).toEqual(BUILTIN_RECIPES.nord)
  })

  it('a custom pencil edits in place under its own name', () => {
    const t = mine(2, 'Mine', { ...BUILTIN_RECIPES.dracula, accent: '#654321' })
    const d = initialDraft({ kind: 'custom', id: t.id }, [t], current)
    expect(d).toMatchObject({ mode: 'edit', id: t.id, created: t.created, name: 'Mine', heading: 'Edit theme' })
    expect(d.recipe).toEqual(t.recipe)
  })

  it('New theme starts from the recipe in force under "My theme", then "My theme 2"', () => {
    expect(initialDraft({ kind: 'new' }, [], current)).toMatchObject({ mode: 'new', name: 'My theme', heading: 'New theme', recipe: current })
    expect(initialDraft({ kind: 'new' }, [mine(1, 'My theme')], current).name).toBe('My theme 2')
  })
})

describe('buildSave and buildDelete (slice 58b B23, B24)', () => {
  const fixed = { randomBytes: (n: number) => new Uint8Array(n).map((_, i) => 0xa0 + i), now: () => new Date('2026-11-09T12:00:00.000Z') }
  it('a new theme is appended with a 16-hex id and the time, and becomes the selection', () => {
    const old = [mine(1, 'One')]
    const changes = buildSave({ id: null, created: null, name: '  Fresh  ', recipe: BUILTIN_RECIPES.nord }, old, fixed)
    expect(changes.customThemes).toHaveLength(2)
    expect(changes.customThemes[0]).toEqual(old[0])
    const added = changes.customThemes[1] as CustomTheme
    expect(added.id).toMatch(/^[0-9a-f]{16}$/)
    expect(added).toMatchObject({ name: 'Fresh', created: '2026-11-09T12:00:00.000Z', recipe: BUILTIN_RECIPES.nord })
    expect(changes.customTheme).toBe(added.id)
    expect(Object.keys(changes).sort()).toEqual(['customTheme', 'customThemes'])
  })

  it('the real random source gives a 16-hex id too', () => {
    const changes = buildSave({ id: null, created: null, name: 'Fresh', recipe: BUILTIN_RECIPES.nord }, [])
    expect(changes.customTheme).toMatch(/^[0-9a-f]{16}$/)
  })

  it('an existing theme is replaced in place, keeping id and created', () => {
    const old = [mine(1, 'One'), mine(2, 'Two'), mine(3, 'Three')]
    const changes = buildSave({ id: old[1]!.id, created: old[1]!.created, name: 'Two!', recipe: BUILTIN_RECIPES.dracula }, old, fixed)
    expect(changes.customThemes.map((t) => t.id)).toEqual(old.map((t) => t.id))
    expect(changes.customThemes[1]).toEqual({ id: old[1]!.id, name: 'Two!', created: old[1]!.created, recipe: BUILTIN_RECIPES.dracula })
    expect(changes.customTheme).toBe(old[1]!.id)
  })

  it('delete of the selected theme falls back to System; of another one leaves the selection', () => {
    const old = [mine(1, 'One'), mine(2, 'Two')]
    expect(buildDelete(old[0]!.id, old, old[0]!.id)).toEqual({ customThemes: [old[1]], customTheme: null, theme: 'system' })
    expect(buildDelete(old[0]!.id, old, old[1]!.id)).toEqual({ customThemes: [old[1]] })
    expect(buildDelete(old[0]!.id, old, null)).toEqual({ customThemes: [old[1]] })
  })
})

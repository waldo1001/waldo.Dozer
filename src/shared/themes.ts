/**
 * Slice 37 (decisions 205-237, 250-252): the predefined themes. Pure; imported by main (first frame) and the renderer.
 * Every value is copied from the palette tables of `docs/slices/37-predefined-themes.md`; `tests/themeContrast.test.ts` guards them.
 */

export type ThemeId = 'system' | 'light' | 'dark' | 'claude' /* 37b adds the rest of B1 */

export interface Palette {
  scheme: 'light' | 'dark'
  bg: string
  sidebarBg: string
  surface: string
  text: string
  muted: string
  ok: string
  failed: string
  warn: string
  accent: string
  toolSkill: string
  toolMcp: string
  code: { keyword: string; title: string; literal: string; string: string; builtin: string; comment: string; name: string }
  /** black, red, green, yellow, blue, magenta, cyan, white, then the eight bright ones. */
  ansi: readonly string[]
  fontUi: string
  fontMono: string
  fontAssistant: string
}

const FONT_UI = '-apple-system, BlinkMacSystemFont, sans-serif'
const FONT_MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace'
const FONT_SERIF = 'Georgia, "Times New Roman", serif'

type Core = [bg: string, sidebarBg: string, surface: string, text: string, muted: string, ok: string, failed: string, warn: string, accent: string, toolSkill: string, toolMcp: string]
type Code = [keyword: string, title: string, literal: string, string: string, builtin: string, comment: string, name: string]

function palette(scheme: Palette['scheme'], core: Core, code: Code, ansi: string, fonts: Partial<Pick<Palette, 'fontUi' | 'fontMono' | 'fontAssistant'>> = {}): Palette {
  const [bg, sidebarBg, surface, text, muted, ok, failed, warn, accent, toolSkill, toolMcp] = core
  const [keyword, title, literal, str, builtin, comment, name] = code
  return {
    scheme,
    bg, sidebarBg, surface, text, muted, ok, failed, warn, accent, toolSkill, toolMcp,
    code: { keyword, title, literal, string: str, builtin, comment, name },
    ansi: ansi.split(' '),
    fontUi: FONT_UI,
    fontMono: FONT_MONO,
    fontAssistant: 'inherit',
    ...fonts
  }
}

const light = palette(
  'light',
  ['#f7f8fa', '#eceef2', '#ffffff', '#1f2328', '#59636e', '#177333', '#c62828', '#8a5a00', '#1a62d6', '#8b6fd6', '#2f9c95'],
  ['#cf222e', '#6639ba', '#0550ae', '#0a3069', '#953800', '#59636e', '#116329'],
  '#24292f #cf222e #116329 #7a5a00 #0969da #8250df #1b7c83 #6e7781 #57606a #a40e26 #1a7f37 #633c01 #218bff #a475f9 #3192aa #8c959f'
)
const dark = palette(
  'dark',
  ['#1e2024', '#17191c', '#272a2f', '#e6e8eb', '#a0a6ae', '#5fc77f', '#f0837a', '#e3b341', '#6ea8fe', '#8b6fd6', '#2f9c95'],
  ['#ff7b72', '#d2a8ff', '#79c0ff', '#a5d6ff', '#ffa657', '#a0a6ae', '#7ee787'],
  '#2b3036 #ff7b72 #5fc77f #e3b341 #6ea8fe #d2a8ff #56d4dd #c9d1d9 #6e7681 #ffa198 #7ee787 #f2cc60 #a5d6ff #e2c5ff #7ee0e8 #ffffff'
)
const claudeLight = palette(
  'light',
  ['#faf9f5', '#f0eee6', '#ffffff', '#2b2a27', '#625f57', '#2a7247', '#b3402a', '#96540f', '#ad4b29', '#8b6fd6', '#2f9c95'],
  ['#a8421f', '#5e4a9c', '#1d5f8a', '#2f6b3f', '#8a5a00', '#6b6860', '#7a4a14'],
  '#2b2a27 #b3402a #2a7247 #96540f #1d5f8a #5e4a9c #1f7a74 #8a8780 #625f57 #c9533c #358a58 #b06a1a #2a78ad #7560b8 #2a958d #b8b5ad',
  { fontAssistant: FONT_SERIF }
)
const claudeDark = palette(
  'dark',
  ['#262522', '#1f1e1c', '#2f2e2a', '#ecebe6', '#a9a69e', '#6fc08f', '#ee8a75', '#e0a15c', '#e08a68', '#a68be0', '#4fbdb5'],
  ['#e8987a', '#c3b0ee', '#8fc4e8', '#a3d4a8', '#e8bf7a', '#a9a69e', '#d9b48a'],
  '#3a3934 #ee8a75 #6fc08f #e0a15c #8fc4e8 #c3b0ee #7fd0c8 #ecebe6 #7a776f #f4a594 #8fd4a8 #ecbc85 #aed6f0 #d6c8f4 #a0e0da #ffffff',
  { fontAssistant: FONT_SERIF }
)

export const PALETTES = { light, dark, claudeLight, claudeDark } as const

export const THEMES: readonly { id: ThemeId; name: string }[] = [
  { id: 'system', name: 'System' },
  { id: 'light', name: 'Light' },
  { id: 'dark', name: 'Dark' },
  { id: 'claude', name: 'Claude' }
]

export const DEFAULT_THEME: ThemeId = 'system'

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && THEMES.some((t) => t.id === value)
}

/** B2: an unknown id resolves as `system`. `dark` says whether macOS is dark; fixed themes ignore it. */
export function resolvePalette(id: string, dark: boolean): Palette {
  switch (id) {
    case 'light':
      return PALETTES.light
    case 'dark':
      return PALETTES.dark
    case 'claude':
      return dark ? PALETTES.claudeDark : PALETTES.claudeLight
    default:
      return dark ? PALETTES.dark : PALETTES.light
  }
}

/** B7: the CSS variables the runtime sets on `documentElement`. */
export function paletteVars(p: Palette): Record<string, string> {
  return {
    '--bg': p.bg,
    '--sidebar-bg': p.sidebarBg,
    '--surface': p.surface,
    '--text': p.text,
    '--muted': p.muted,
    '--ok': p.ok,
    '--failed': p.failed,
    '--warn': p.warn,
    '--accent': p.accent,
    '--tool-skill': p.toolSkill,
    '--tool-mcp': p.toolMcp,
    '--code-keyword': p.code.keyword,
    '--code-title': p.code.title,
    '--code-literal': p.code.literal,
    '--code-string': p.code.string,
    '--code-builtin': p.code.builtin,
    '--code-comment': p.code.comment,
    '--code-name': p.code.name,
    '--font-ui': p.fontUi,
    '--font-mono': p.fontMono,
    '--font-assistant': p.fontAssistant
  }
}

const ANSI_NAMES = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'] as const

/** B10: the xterm theme object for a palette. */
export function terminalTheme(p: Palette): Record<string, string> {
  const out: Record<string, string> = { background: p.bg, foreground: p.text, cursor: p.accent, selectionBackground: p.accent + '59' }
  ANSI_NAMES.forEach((name, i) => {
    out[name] = p.ansi[i] as string
    out['bright' + name[0]!.toUpperCase() + name.slice(1)] = p.ansi[i + 8] as string
  })
  return out
}

/** B9: the colour behind the first frame of a window. */
export function windowBackground(id: string, dark: boolean): string {
  return resolvePalette(id, dark).bg
}

/** The main process puts `theme=<id>` on the renderer URL (B9); an unknown or missing value reads as `system`. */
export function themeFromSearch(search: string): ThemeId {
  const value = new URLSearchParams(search).get('theme')
  return isThemeId(value) ? value : DEFAULT_THEME
}

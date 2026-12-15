/**
 * Slice 37 (decisions 205-237, 250-252): the predefined themes. Pure; imported by main (first frame) and the renderer.
 * Every value is copied from the palette tables of `docs/slices/37-predefined-themes.md`; `tests/themeContrast.test.ts` guards them.
 */

export type ThemeId =
  | 'system'
  | 'light'
  | 'dark'
  | 'claude'
  | 'ifacto'
  | 'high-contrast'
  | 'night-shift'
  | 'solarized-light'
  | 'solarized-dark'
  | 'nord'
  | 'dracula'
  | 'matrix'
  | 'terminal-80s'
  | 'terminal-tomorrow'

/** Slice 176 B1: the colours of the Agents screen. Account and runtime colours are marks (3:1), never text; `needs` is text (4.5:1). */
export interface AgentColors {
  /** Text and lines that say something waits for you. */
  needs: string
  /** The fill of a waiting state, and `needsInk` is the text on it. */
  needsFill: string
  needsInk: string
  /** Eight account slots, in `LOBE_HUES` order. */
  accounts: readonly string[]
  rt: { claude: string; codex: string; copilot: string }
}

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
  agents: AgentColors
  fontUi: string
  fontMono: string
  fontAssistant: string
}

export const FONT_UI = '-apple-system, BlinkMacSystemFont, "Segoe UI Variable", "Segoe UI", sans-serif'
export const FONT_MONO = 'ui-monospace, SFMono-Regular, Menlo, "Cascadia Mono", Consolas, monospace'
export const FONT_POPPINS = '"Poppins", -apple-system, BlinkMacSystemFont, "Segoe UI Variable", "Segoe UI", sans-serif'
export const FONT_SERIF = 'Georgia, "Times New Roman", serif'
export const FONT_MENLO = 'Menlo, "Cascadia Mono", Consolas, monospace'
export const FONT_ANDALE = '"Andale Mono", Menlo, "Cascadia Mono", Consolas, monospace'

type Core = [bg: string, sidebarBg: string, surface: string, text: string, muted: string, ok: string, failed: string, warn: string, accent: string, toolSkill: string, toolMcp: string]
type Code = [keyword: string, title: string, literal: string, string: string, builtin: string, comment: string, name: string]

/** Slice 176 B1: the runtime colours by scheme. */
const RUNTIME: Record<Palette['scheme'], AgentColors['rt']> = {
  light: { claude: '#C9542C', codex: '#0A8C72', copilot: '#7050D6' },
  dark: { claude: '#EE8862', codex: '#34C9A6', copilot: '#AC8EFF' }
}

/** `accounts` is the eight slot colours separated by spaces; `needs` defaults to `warn`, `needsFill` to `warn`, `needsInk` to `bg`. */
interface AgentInput {
  accounts: string
  needs?: string
  needsFill?: string
  needsInk?: string
}

function palette(scheme: Palette['scheme'], core: Core, code: Code, ansi: string, agents: AgentInput, fonts: Partial<Pick<Palette, 'fontUi' | 'fontMono' | 'fontAssistant'>> = {}): Palette {
  const [bg, sidebarBg, surface, text, muted, ok, failed, warn, accent, toolSkill, toolMcp] = core
  const [keyword, title, literal, str, builtin, comment, name] = code
  return {
    scheme,
    bg, sidebarBg, surface, text, muted, ok, failed, warn, accent, toolSkill, toolMcp,
    code: { keyword, title, literal, string: str, builtin, comment, name },
    ansi: ansi.split(' '),
    agents: { needs: agents.needs ?? warn, needsFill: agents.needsFill ?? warn, needsInk: agents.needsInk ?? bg, accounts: agents.accounts.split(' '), rt: { ...RUNTIME[scheme] } },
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
  '#24292f #cf222e #116329 #7a5a00 #0969da #8250df #1b7c83 #6e7781 #57606a #a40e26 #1a7f37 #633c01 #218bff #a475f9 #3192aa #8c959f',
  { accounts: '#305eb7 #9e366f #536f02 #076c92 #964d09 #724aab #0b764d #a8353a', needsFill: '#ffb62e', needsInk: '#2b1a00' }
)
const dark = palette(
  'dark',
  ['#1e2024', '#17191c', '#272a2f', '#e6e8eb', '#a0a6ae', '#5fc77f', '#f0837a', '#e3b341', '#6ea8fe', '#8b6fd6', '#2f9c95'],
  ['#ff7b72', '#d2a8ff', '#79c0ff', '#a5d6ff', '#ffa657', '#a0a6ae', '#7ee787'],
  '#2b3036 #ff7b72 #5fc77f #e3b341 #6ea8fe #d2a8ff #56d4dd #c9d1d9 #6e7681 #ffa198 #7ee787 #f2cc60 #a5d6ff #e2c5ff #7ee0e8 #ffffff',
  { accounts: '#5283e0 #c65b93 #729513 #0892c4 #c9690c #956ed2 #019f68 #d15b5c' }
)
const claudeLight = palette(
  'light',
  ['#faf9f5', '#f0eee6', '#ffffff', '#2b2a27', '#625f57', '#2a7247', '#b3402a', '#96540f', '#ad4b29', '#8b6fd6', '#2f9c95'],
  ['#a8421f', '#5e4a9c', '#1d5f8a', '#2f6b3f', '#8a5a00', '#6b6860', '#7a4a14'],
  '#2b2a27 #b3402a #2a7247 #96540f #1d5f8a #5e4a9c #1f7a74 #8a8780 #625f57 #c9533c #358a58 #b06a1a #2a78ad #7560b8 #2a958d #b8b5ad',
  { accounts: '#1d5f8a #5e4a9c #7a4a14 #1f7a74 #9e366f #536f02 #305eb7 #a8421f', needsFill: '#f0a93b', needsInk: '#2b1a05' },
  { fontAssistant: FONT_SERIF }
)
const claudeDark = palette(
  'dark',
  ['#262522', '#1f1e1c', '#2f2e2a', '#ecebe6', '#a9a69e', '#6fc08f', '#ee8a75', '#e0a15c', '#e08a68', '#a68be0', '#4fbdb5'],
  ['#e8987a', '#c3b0ee', '#8fc4e8', '#a3d4a8', '#e8bf7a', '#a9a69e', '#d9b48a'],
  '#3a3934 #ee8a75 #6fc08f #e0a15c #8fc4e8 #c3b0ee #7fd0c8 #ecebe6 #7a776f #f4a594 #8fd4a8 #ecbc85 #aed6f0 #d6c8f4 #a0e0da #ffffff',
  { accounts: '#8fc4e8 #c3b0ee #d9b48a #7fd0c8 #e8a0c4 #a9c46a #8fa8f0 #e8987a' },
  { fontAssistant: FONT_SERIF }
)

const ifacto = palette(
  'dark',
  ['#040404', '#101213', '#212427', '#fbfbfc', '#969696', '#3baf5a', '#f0837a', '#ffc107', '#3baf5a', '#ffac2e', '#0dcaf0'],
  ['#3baf5a', '#7fd497', '#ffac2e', '#a8e0b5', '#0dcaf0', '#969696', '#ffd166'],
  '#212427 #f0837a #3baf5a #ffc107 #4ea8de #c792ea #0dcaf0 #e6e6e6 #6c757d #f4a59c #58bb73 #ffd54f #7cc4f0 #ddb3f5 #5cdcf5 #fbfbfc',
  { accounts: '#4ea8de #c792ea #58bb73 #0dcaf0 #f08bb4 #a9c94a #8fa2ff #e0a080' },
  { fontUi: FONT_POPPINS }
)

const highContrastLight = palette(
  'light',
  ['#ffffff', '#f2f2f2', '#ffffff', '#000000', '#333333', '#00560f', '#8f0000', '#5c3a00', '#0038a8', '#5a2ca0', '#00615c'],
  ['#8f0000', '#4a148c', '#0038a8', '#00560f', '#5c3a00', '#333333', '#00505c'],
  '#000000 #8f0000 #00560f #5c3a00 #0038a8 #4a148c #00505c #333333 #333333 #a30000 #006b14 #704700 #0047cc #5c1aad #00616e #000000',
  { accounts: '#0038a8 #5a2ca0 #00505c #8f0000 #7a0050 #3d5200 #004d8a #6b3a00', needsFill: '#ffc400', needsInk: '#000000' }
)
const highContrastDark = palette(
  'dark',
  ['#000000', '#0a0a0a', '#141414', '#ffffff', '#d0d0d0', '#5cff87', '#ff9c9c', '#ffd24d', '#7fb8ff', '#c9a8ff', '#5cf0e6'],
  ['#ff9c9c', '#c9a8ff', '#7fb8ff', '#5cff87', '#ffd24d', '#d0d0d0', '#5cf0e6'],
  '#000000 #ff9c9c #5cff87 #ffd24d #7fb8ff #c9a8ff #5cf0e6 #ffffff #b0b0b0 #ffb8b8 #8affaa #ffe080 #a8d0ff #dcc4ff #8cf6ee #ffffff',
  { accounts: '#7fb8ff #c9a8ff #5cf0e6 #ffb8b8 #ff9ce0 #c8f06a #a8c0ff #ffc890' }
)
const nightShift = palette(
  'dark',
  ['#1a1410', '#140f0b', '#231b15', '#e6d2b8', '#ad9a82', '#a8c070', '#e88a6e', '#e8b860', '#d9925a', '#c29ac9', '#8fbfa8'],
  ['#e09a7a', '#d0a8c8', '#d8b878', '#b8c480', '#e0a860', '#ad9a82', '#a0c0a0'],
  '#2a2018 #e88a6e #a8c070 #e8b860 #b0a080 #c29ac9 #8fbfa8 #e6d2b8 #7a6a58 #f0a488 #bcd088 #f0c878 #c4b498 #d4b0d8 #a8d0bc #f5e6d0',
  { accounts: '#b0a080 #c29ac9 #8fbfa8 #d9925a #d98a9a #b4b860 #9ab0d0 #c8a090' }
)
const solarizedLight = palette(
  'light',
  ['#fdf6e3', '#eee8d5', '#fffbf0', '#073642', '#4f646b', '#5f6f00', '#bf2c28', '#856000', '#18669f', '#6c71c4', '#2aa198'],
  ['#b02a66', '#5a5fb8', '#1a6fb0', '#1a7a72', '#a8480a', '#586e75', '#5f6f00'],
  '#073642 #dc322f #859900 #b58900 #268bd2 #d33682 #2aa198 #eee8d5 #002b36 #cb4b16 #586e75 #657b83 #839496 #6c71c4 #93a1a1 #fdf6e3',
  { accounts: '#18669f #b02a66 #1a7a72 #5a5fb8 #5f6f00 #8a4a9a #2a7a4a #8a5020', needs: '#a8480a', needsFill: '#f0a040', needsInk: '#1f1200' }
)
const solarizedDark = palette(
  'dark',
  ['#002b36', '#073642', '#073642', '#c5cfcf', '#a0aeae', '#a4b800', '#f27d77', '#c9a000', '#4fa8e8', '#9a9fe8', '#2aa198'],
  ['#f070a8', '#9a9fe8', '#4fa8e8', '#2fbfb5', '#ee8040', '#93a1a1', '#a4b800'],
  '#073642 #dc322f #859900 #b58900 #268bd2 #d33682 #2aa198 #eee8d5 #002b36 #cb4b16 #586e75 #657b83 #839496 #6c71c4 #93a1a1 #fdf6e3',
  { accounts: '#4fa8e8 #f070a8 #2fbfb5 #9a9fe8 #a4b800 #c98ae0 #5cc48a #e0a080', needs: '#ee8040', needsFill: '#ee8040', needsInk: '#00212b' }
)
const nord = palette(
  'dark',
  ['#2e3440', '#272c36', '#3b4252', '#eceff4', '#c0c8d6', '#a3be8c', '#e8a0a7', '#ebcb8b', '#88c0d0', '#b48ead', '#8fbcbb'],
  ['#81a1c1', '#88c0d0', '#c3a3bd', '#a3be8c', '#dc9a85', '#c0c8d6', '#8fbcbb'],
  '#3b4252 #bf616a #a3be8c #ebcb8b #81a1c1 #b48ead #88c0d0 #e5e9f0 #4c566a #bf616a #a3be8c #ebcb8b #81a1c1 #b48ead #8fbcbb #eceff4',
  { accounts: '#88c0d0 #c3a3bd #8fbcbb #dc9a85 #81a1c1 #a3be8c #d8a0b8 #b0b8e0' }
)
const dracula = palette(
  'dark',
  ['#282a36', '#21222c', '#343746', '#f8f8f2', '#b4bcd8', '#50fa7b', '#ff8a8a', '#f1fa8c', '#bd93f9', '#bd93f9', '#8be9fd'],
  ['#ff79c6', '#50fa7b', '#bd93f9', '#f1fa8c', '#8be9fd', '#b4bcd8', '#ffb86c'],
  '#21222c #ff5555 #50fa7b #f1fa8c #bd93f9 #ff79c6 #8be9fd #f8f8f2 #6272a4 #ff6e6e #69ff94 #ffffa5 #d6acff #ff92df #a4ffff #ffffff',
  { accounts: '#8be9fd #ff79c6 #ffb86c #bd93f9 #50fa7b #9ab0ff #ff9a8a #d0d870' }
)
const matrix = palette(
  'dark',
  ['#000a03', '#000f05', '#04170b', '#3dff7a', '#1fb855', '#3dff7a', '#ff5c5c', '#ffd400', '#00ff66', '#7dffb0', '#b4ffcc'],
  ['#a8ffc8', '#7dffb0', '#3dff7a', '#26d962', '#c8ffdc', '#1fb855', '#58f090'],
  '#00210b #ff5c5c #3dff7a #ffd400 #26d962 #7dffb0 #58f090 #a8ffc8 #1fb855 #ff8080 #7dffb0 #ffe14d #58f090 #a8ffc8 #b4ffcc #e0ffe9',
  { accounts: '#3dff7a #b4ffcc #1fb855 #7dffb0 #3dff7a #b4ffcc #1fb855 #7dffb0' },
  { fontUi: FONT_MENLO, fontMono: FONT_MENLO }
)
const eighties = palette(
  'dark',
  ['#0d0800', '#120b00', '#1a1100', '#ffb000', '#cc8d00', '#ffc53d', '#ff5c5c', '#ffe14d', '#ffc53d', '#ffd27a', '#ffe0a3'],
  ['#ffd27a', '#ffe0a3', '#ffb000', '#e09b00', '#ffc53d', '#c08400', '#ffcc66'],
  '#2a1a00 #ff5c5c #ffb000 #ffe14d #e09b00 #ffd27a #ffc53d #ffe0a3 #cc8d00 #ff8080 #ffc53d #fff080 #ffb000 #ffe0a3 #ffd27a #fff2d6',
  { accounts: '#ffb000 #ffe0a3 #cc8d00 #ffd27a #ffb000 #ffe0a3 #cc8d00 #ffd27a', needs: '#fff2d6', needsFill: '#fff2d6', needsInk: '#0d0800' },
  { fontUi: FONT_ANDALE, fontMono: FONT_ANDALE }
)
const tomorrow = palette(
  'dark',
  ['#070b1a', '#0a1024', '#101933', '#d8f3ff', '#8fb4cc', '#4dffc3', '#ff6b8a', '#ffd166', '#3de0ff', '#b08cff', '#3de0ff'],
  ['#c9a0ff', '#3de0ff', '#7fb8ff', '#4dffc3', '#ffd166', '#8fb4cc', '#ff9ce0'],
  '#101933 #ff6b8a #4dffc3 #ffd166 #7fb8ff #c9a0ff #3de0ff #d8f3ff #5a7a94 #ff8fa6 #80ffd4 #ffdd8c #a8d0ff #dcc0ff #7fecff #ffffff',
  { accounts: '#3de0ff #b08cff #4dffc3 #ff9ce0 #7fb8ff #c8f06a #ff9a70 #e0b0ff' },
  { fontUi: FONT_MONO }
)

export const PALETTES = {
  light,
  dark,
  claudeLight,
  claudeDark,
  ifacto,
  highContrastLight,
  highContrastDark,
  nightShift,
  solarizedLight,
  solarizedDark,
  nord,
  dracula,
  matrix,
  eighties,
  tomorrow
} as const

export const THEMES: readonly { id: ThemeId; name: string }[] = [
  { id: 'system', name: 'System' },
  { id: 'light', name: 'Light' },
  { id: 'dark', name: 'Dark' },
  { id: 'claude', name: 'Claude' },
  { id: 'ifacto', name: 'iFacto' },
  { id: 'high-contrast', name: 'High contrast' },
  { id: 'night-shift', name: 'Night shift' },
  { id: 'solarized-light', name: 'Solarized Light' },
  { id: 'solarized-dark', name: 'Solarized Dark' },
  { id: 'nord', name: 'Nord' },
  { id: 'dracula', name: 'Dracula' },
  { id: 'matrix', name: 'The Matrix' },
  { id: 'terminal-80s', name: "Terminal from the 80's" },
  { id: 'terminal-tomorrow', name: 'Terminal from tomorrow' }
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
    case 'ifacto':
      return PALETTES.ifacto
    case 'high-contrast':
      return dark ? PALETTES.highContrastDark : PALETTES.highContrastLight
    case 'night-shift':
      return PALETTES.nightShift
    case 'solarized-light':
      return PALETTES.solarizedLight
    case 'solarized-dark':
      return PALETTES.solarizedDark
    case 'nord':
      return PALETTES.nord
    case 'dracula':
      return PALETTES.dracula
    case 'matrix':
      return PALETTES.matrix
    case 'terminal-80s':
      return PALETTES.eighties
    case 'terminal-tomorrow':
      return PALETTES.tomorrow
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
    '--st-needs': p.agents.needs,
    '--st-needs-fill': p.agents.needsFill,
    '--st-needs-ink': p.agents.needsInk,
    ...Object.fromEntries(p.agents.accounts.map((c, i) => [`--acct-${i + 1}`, c])),
    '--rt-claude': p.agents.rt.claude,
    '--rt-codex': p.agents.rt.codex,
    '--rt-copilot': p.agents.rt.copilot,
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

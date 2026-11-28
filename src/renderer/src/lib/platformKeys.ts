/** Slice 119a (B1, B2, P1, P2): on Windows every Cmd shortcut is the same Ctrl shortcut, and every label says so. */
export type LabelKey = 'primary' | 'shift' | 'alt' | string

/** True when the user agent names Windows. A missing navigator (tests, SSR) is not Windows. */
export function isWindowsRenderer(ua: string | undefined = typeof navigator === 'undefined' ? undefined : navigator.userAgent): boolean {
  return typeof ua === 'string' && ua.includes('Windows')
}

/** The app's primary modifier: Ctrl on Windows, Cmd elsewhere; the other one must not be held. */
export function primaryKey(e: { metaKey: boolean; ctrlKey: boolean }, windows: boolean = isWindowsRenderer()): boolean {
  return windows ? e.ctrlKey && !e.metaKey : e.metaKey && !e.ctrlKey
}

const MAC: Record<string, string> = { primary: '⌘', shift: '⇧', alt: '⌥' }
const WIN: Record<string, string> = { primary: 'Ctrl', shift: 'Shift', alt: 'Alt' }

/** `⌘⇧N` on the Mac, `Ctrl+Shift+N` on Windows. */
export function shortcutLabel(keys: LabelKey[], windows: boolean = isWindowsRenderer()): string {
  const names = windows ? WIN : MAC
  return keys.map((k) => names[k] ?? k).join(windows ? '+' : '')
}

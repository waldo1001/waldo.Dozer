/** Decision 26. Cmd+1..9 follow the Needs me order, Cmd+K opens the switcher, Cmd+. stops, Cmd+N starts a session, Cmd+Shift+N a chat (slice 45b), Cmd+Shift+B the Agent Brain (slice 97b). */
import { isWindowsRenderer, primaryKey } from '../lib/platformKeys'

export type ShortcutAction = { type: 'needs-me'; index: number } | { type: 'switcher' } | { type: 'stop' } | { type: 'new-session' } | { type: 'new-chat' } | { type: 'brain' } | { type: 'spaces-filter' }

export interface KeyLike {
  key: string
  metaKey: boolean
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
}

/** Slice 119a (B1): `windows` makes Ctrl the primary key; the default reads the user agent. */
export function matchShortcut(event: KeyLike, windows: boolean = isWindowsRenderer()): ShortcutAction | null {
  // Slice 157 (P18): Ctrl+R on both platforms (Cmd+R stays Reload on a Mac), before the primary-key check.
  if (event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'r') return { type: 'spaces-filter' }
  const primary = primaryKey(event, windows)
  // Slice 45b (B12, P9): the one Shift combination; checked before the Shift refusal.
  if (primary && event.shiftKey && !event.altKey && event.key.toLowerCase() === 'n') return { type: 'new-chat' }
  // Slice 97b (B5.3): the Agent Brain, toggled.
  if (primary && event.shiftKey && !event.altKey && event.key.toLowerCase() === 'b') return { type: 'brain' }
  if (!primary || event.shiftKey || event.altKey) return null
  if (/^[1-9]$/.test(event.key)) return { type: 'needs-me', index: Number(event.key) - 1 }
  switch (event.key.toLowerCase()) {
    case 'k':
      return { type: 'switcher' }
    case '.':
      return { type: 'stop' }
    case 'n':
      return { type: 'new-session' }
    default:
      return null
  }
}

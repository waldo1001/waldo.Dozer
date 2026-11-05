/** Decision 26. Cmd+1..9 follow the Needs me order, Cmd+K opens the switcher, Cmd+. stops, Cmd+N starts a session. */
export type ShortcutAction = { type: 'needs-me'; index: number } | { type: 'switcher' } | { type: 'stop' } | { type: 'new-session' }

export interface KeyLike {
  key: string
  metaKey: boolean
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
}

export function matchShortcut(event: KeyLike): ShortcutAction | null {
  if (!event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null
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

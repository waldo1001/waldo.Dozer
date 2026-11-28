/** Slice 21b, B11 (decision 99 P6): tab and pane shortcuts. Separate from `overview/shortcuts.ts`; the two never both match (tests/workspaceShortcuts.test.ts). */
import type { KeyLike } from '../overview/shortcuts'
import { isWindowsRenderer, primaryKey } from '../lib/platformKeys'

export type TabAction = { type: 'next-tab' } | { type: 'prev-tab' } | { type: 'new-tab' } | { type: 'toggle-split' } | { type: 'focus-pane'; pane: 0 | 1 }

export function matchTabShortcut(event: KeyLike, windows: boolean = isWindowsRenderer()): TabAction | null {
  const { key, metaKey, ctrlKey, shiftKey, altKey } = event
  // Ctrl+Tab, Ctrl+Shift+Tab
  if (ctrlKey && !metaKey && !altKey && key === 'Tab') return shiftKey ? { type: 'prev-tab' } : { type: 'next-tab' }
  // Slice 119a (B1): on Windows Ctrl is the primary key, so the guard is the helper itself.
  if (!primaryKey(event, windows)) return null
  if (altKey) {
    if (shiftKey) return null
    if (key === 'ArrowLeft') return { type: 'focus-pane', pane: 0 }
    if (key === 'ArrowRight') return { type: 'focus-pane', pane: 1 }
    return null
  }
  if (shiftKey) {
    if (key === ']' || key === '}') return { type: 'next-tab' }
    if (key === '[' || key === '{') return { type: 'prev-tab' }
    if (key === 'd' || key === 'D') return { type: 'toggle-split' }
    return null
  }
  if (key === 't' || key === 'T') return { type: 'new-tab' }
  return null
}

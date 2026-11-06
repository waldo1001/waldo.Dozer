/** Slice 21b, B11 (decision 99 P6): tab and pane shortcuts. Separate from `overview/shortcuts.ts`; the two never both match (tests/workspaceShortcuts.test.ts). */
import type { KeyLike } from '../overview/shortcuts'

export type TabAction = { type: 'next-tab' } | { type: 'prev-tab' } | { type: 'new-tab' } | { type: 'toggle-split' } | { type: 'focus-pane'; pane: 0 | 1 }

export function matchTabShortcut(event: KeyLike): TabAction | null {
  const { key, metaKey, ctrlKey, shiftKey, altKey } = event
  // Ctrl+Tab, Ctrl+Shift+Tab
  if (ctrlKey && !metaKey && !altKey && key === 'Tab') return shiftKey ? { type: 'prev-tab' } : { type: 'next-tab' }
  if (!metaKey || ctrlKey) return null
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

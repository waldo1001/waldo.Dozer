// Slice 159: message history in the composer. Pure: no react, no DOM, no api.
import type { ChatItem } from './model'

/** `null` = not browsing; `index` 0 = the newest entry; `parked` is the unsent text the box held when browsing began. */
export type HistoryBrowse = { index: number; parked: string } | null
export type HistoryKey = 'older' | 'newer'

/** Rule 1: this chat's own sent messages, newest first; nested-session messages and empty texts skipped, consecutive repeats once. */
export function historyEntries(items: readonly ChatItem[]): string[] {
  const texts: string[] = []
  for (const item of items) {
    if (item.kind !== 'user' || item.from !== undefined || item.text.trim() === '') continue
    if (texts.length > 0 && texts[texts.length - 1] === item.text) continue
    texts.push(item.text)
  }
  return texts.reverse()
}

/** Rule 2: which key press is a history step. */
export function historyKey(input: {
  key: string
  shift: boolean
  alt: boolean
  meta: boolean
  ctrl: boolean
  composing: boolean
  collapsed: boolean
  menuWithRows: boolean
  onFirstRow: boolean
  onLastRow: boolean
}): HistoryKey | null {
  if (input.key !== 'ArrowUp' && input.key !== 'ArrowDown') return null
  if (input.shift || input.alt || input.meta || input.ctrl || input.composing || !input.collapsed || input.menuWithRows) return null
  if (input.key === 'ArrowUp') return input.onFirstRow ? 'older' : null
  return input.onLastRow ? 'newer' : null
}

/** Rule 5: one step through the entries; `null` means the key does its native thing. The current text is ignored while browsing (P6). */
export function stepHistory(
  browse: HistoryBrowse,
  key: HistoryKey,
  entries: readonly string[],
  text: string
): { browse: HistoryBrowse; text: string; caret: 'start' | 'end' } | null {
  if (key === 'older') {
    if (browse === null) {
      if (entries.length === 0) return null
      return { browse: { index: 0, parked: text }, text: entries[0]!, caret: 'start' }
    }
    if (browse.index + 1 < entries.length) return { browse: { index: browse.index + 1, parked: browse.parked }, text: entries[browse.index + 1]!, caret: 'start' }
    return null
  }
  if (browse === null) return null
  if (browse.index > 0) return { browse: { index: browse.index - 1, parked: browse.parked }, text: entries[browse.index - 1]!, caret: 'end' }
  return { browse: null, text: browse.parked, caret: 'end' }
}

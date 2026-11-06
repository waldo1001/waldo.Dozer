import type { CommandRow } from '../../../shared/contracts'
import { slashQuery } from '../../../shared/slashCommands'

/** Slice 42 (B10, B12, B15): the pure parts of the menu in the composer. */

/** B12: the next highlighted index, wrapping at both ends; 0 when there are no rows. */
export function wrapHighlight(current: number, delta: 1 | -1, count: number): number {
  if (count <= 0) return 0
  return (current + delta + count) % count
}

/** B15: `/name <hint>` for the longest row name that the text starts with (`/name `), when that row has a hint; else null. */
export function argHintLine(text: string, rows: readonly CommandRow[]): string | null {
  let best: CommandRow | null = null
  for (const row of rows) {
    if (row.argumentHint === '' || !text.startsWith(`/${row.name} `)) continue
    if (best === null || row.name.length > best.name.length) best = row
  }
  return best === null ? null : `/${best.name} ${best.argumentHint}`
}

/** B10: whether the menu shows. `armed` is true after the first edit in this composer (a restored draft does not open it, decision 282). */
export function isMenuOpen(input: { armed: boolean; dismissed: boolean; blocked: boolean; focused: boolean; text: string }): boolean {
  return input.armed && !input.dismissed && !input.blocked && input.focused && slashQuery(input.text) !== null
}

/** B10: Esc closes the menu once. The mark ends as soon as the text no longer starts with `/`, however it got there (typing, a send, delete all, a restored draft). */
export function stillDismissed(dismissed: boolean, text: string): boolean {
  return dismissed && text.startsWith('/')
}

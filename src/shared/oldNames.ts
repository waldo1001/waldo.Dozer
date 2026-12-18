/**
 * Slice 190c (P3, decision 2139): every old name the app still reads after the rename to Dozer. The app writes only the new names;
 * a stored link, a session handover, a header line or a stored tool grant that carries an old name keeps working. Pure.
 */
export const OLD_SESSION_LINK_PREFIX = 'claunes://session/'
export const OLD_HANDOVER_OPEN = '<claunes-handover>'
export const OLD_HANDOVER_CLOSE = '</claunes-handover>'
export const OLD_HEADER_PREFIX = '[Claunes] '
export const OLD_TOOL_PREFIXES = ['mcp__claunes-links__', 'mcp__claunes-help__', 'mcp__claunes-assistant__', 'mcp__claunes-browser__'] as const

/** `mcp__claunes-links__x` gives `mcp__dozer-links__x`, for the four old groups; anything else is returned as it is. */
export function currentToolName(name: string): string {
  for (const prefix of OLD_TOOL_PREFIXES) {
    if (name.startsWith(prefix)) return `mcp__dozer-${prefix.slice('mcp__claunes-'.length)}${name.slice(prefix.length)}`
  }
  return name
}

/** Slice 190e (P9): the name the notice after the move calls the old app; `src/renderer/src/shell/MoveNoticeView.tsx` builds its text from it. */
export const OLD_APP_NAME = 'Claunes Agents'

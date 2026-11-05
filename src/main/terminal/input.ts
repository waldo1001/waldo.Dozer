/** What a Run click may send to a shell (slice 24a, B7 `run`, P10, P13). */

export const BLOCKED_TEXT_MESSAGE = 'This block contains control or invisible characters. Copy it by hand if you trust it.'
const MAX_RUN_CHARS = 100_000
// U+0000-U+0008, U+000B-U+001F, U+007F-U+009F, U+200B-U+200F, U+202A-U+202E, U+2066-U+2069, U+FEFF. Tab and newline are fine.
// eslint-disable-next-line no-control-regex
const BLOCKED = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/

/** Returns the text to run: CRLF mapped to LF, trailing whitespace trimmed. Throws the exact B7 messages. */
export function validateRunText(text: unknown): string {
  if (typeof text !== 'string') throw new Error('Invalid text')
  const normalized = text.replace(/\r\n/g, '\n')
  // Before the trim: a trailing U+FEFF would be trimmed away as whitespace, and the block would run unlike what was shown.
  if (BLOCKED.test(normalized)) throw new Error(BLOCKED_TEXT_MESSAGE)
  const trimmed = normalized.replace(/\s+$/, '')
  if (trimmed.length === 0 || trimmed.length > MAX_RUN_CHARS) throw new Error('Invalid text')
  return trimmed
}

/** The bytes for one Run: bracketed paste when the shell turned it on (one edit, no line is eaten as stdin of an earlier one), else typed lines. */
export function runBytes(text: string, bracketed: boolean): string {
  const body = text.replace(/\n/g, '\r')
  return bracketed ? `\x1b[200~${body}\x1b[201~\r` : `${body}\r`
}

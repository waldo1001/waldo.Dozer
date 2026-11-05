/** Which code blocks get a Run button, and what a click sends (slice 24b, B8.1, decision 96, P10). Pure. */

export const RUNNABLE_LANGS: readonly string[] = ['bash', 'sh', 'zsh', 'shell', 'console']

/** `null` is an unlabelled block (runnable by decision 96). Compared lowercase. */
export function isRunnableLang(lang: string | null): boolean {
  if (lang === null) return true
  return RUNNABLE_LANGS.includes(lang.toLowerCase())
}

/**
 * The text a Run click sends: one trailing newline stripped. For `console` only, when at least one line starts with `$ ` or `% `,
 * just those lines with the prefix removed (the rest is output of the transcript); otherwise the text unchanged (P10).
 */
export function commandText(lang: string | null, raw: string): string {
  const text = raw.endsWith('\n') ? raw.slice(0, -1) : raw
  if (lang !== null && lang.toLowerCase() === 'console') {
    const lines = text.split('\n')
    const prompts = lines.filter((line) => line.startsWith('$ ') || line.startsWith('% '))
    if (prompts.length > 0) return prompts.map((line) => line.slice(2)).join('\n')
  }
  return text
}

// Same set as main's validateRunText (src/main/terminal/input.ts, B7): U+0000-U+0008, U+000B-U+001F, U+007F-U+009F,
// U+200B-U+200F, U+202A-U+202E, U+2066-U+2069, U+FEFF. Tab and newline are fine.
// eslint-disable-next-line no-control-regex
const BLOCKED = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/

/** Only greys the button: main decides and refuses such text with its own message. */
export function hasBlockedChars(text: string): boolean {
  return BLOCKED.test(text.replace(/\r\n/g, '\n'))
}

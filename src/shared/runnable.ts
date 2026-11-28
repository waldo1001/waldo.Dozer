/** Which code blocks get a Run button, and what a click sends (slice 24b, B8.1, decision 96, P10). Pure. */

export const RUNNABLE_LANGS: readonly string[] = ['bash', 'sh', 'zsh', 'shell', 'console']
/** Slice 116b, P6: on Windows the terminal is PowerShell, so Run shows on PowerShell and neutral languages only. */
export const RUNNABLE_LANGS_WINDOWS: readonly string[] = ['console', 'powershell', 'pwsh', 'ps1', 'ps']

export type RunPlatform = 'win32' | 'other'

/** `'win32'` when the user agent says Windows, else `'other'`. */
export function runPlatform(userAgent: string = typeof navigator === 'undefined' ? '' : navigator.userAgent): RunPlatform {
  return userAgent.includes('Windows') ? 'win32' : 'other'
}

/** `null` is an unlabelled block (runnable by decision 96). Compared lowercase. */
export function isRunnableLang(lang: string | null, platform: RunPlatform = 'other'): boolean {
  if (lang === null) return true
  const list = platform === 'win32' ? RUNNABLE_LANGS_WINDOWS : RUNNABLE_LANGS
  return list.includes(lang.toLowerCase())
}

const PS_PROMPT = /^PS [^>\n]*> /

/** The length of the prompt prefix of a console line (`$ `, `% `, `PS> `, `PS <path>> `), or 0 when it is not a prompt line (slice 116 P9, B10). */
function promptLength(line: string): number {
  if (line.startsWith('$ ') || line.startsWith('% ')) return 2
  if (line.startsWith('PS> ')) return 4
  const m = PS_PROMPT.exec(line)
  return m ? m[0].length : 0
}

/**
 * The text a Run click sends: one trailing newline stripped. For `console` only, when at least one line is a prompt line,
 * just those lines with the prefix removed (the rest is output of the transcript); otherwise the text unchanged (slice 24b P10, slice 116 P9).
 */
export function commandText(lang: string | null, raw: string): string {
  const text = raw.endsWith('\n') ? raw.slice(0, -1) : raw
  if (lang !== null && lang.toLowerCase() === 'console') {
    const lines = text.split('\n')
    const prompts = lines.filter((line) => promptLength(line) > 0)
    if (prompts.length > 0) return prompts.map((line) => line.slice(promptLength(line))).join('\n')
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

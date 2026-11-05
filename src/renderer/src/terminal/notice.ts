import type { TerminalRunResult } from '../../../shared/contracts'

/** The notice line of the Terminal tab for a Run that did not go through (slice 24b, B9.2). `ok` has none. */
export function noticeText(result: TerminalRunResult | Error): string | null {
  if (result instanceof Error) return result.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
  if (result.ok) return null
  if (result.reason === 'busy') return `Not run: the terminal is busy (${result.process}). Wait for it to finish or press Ctrl+C in the terminal.`
  return 'Not run: the terminal is still starting. Try again in a moment.'
}

/** What `.sv-error` says when the panel is hidden by the narrow rule (B9.2). */
export function narrowNoticeText(result: TerminalRunResult | Error): string {
  return noticeText(result) ?? 'Sent to the terminal. Widen the window to see the panel.'
}

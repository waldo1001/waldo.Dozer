import { z } from 'zod'
import { WAIT_DEFAULT_MS, WAIT_MAX_MS, WAIT_MIN_MS, WAIT_TEXT_MAX, countsAsText, waitForText, waitLine, type Want } from '../wait'
import { fail, type BrowserTool } from './types'

/** Slice 140a (B2): wait until a text is on the page or gone from it. Like `read_console` it skips the queue and the re-zoom (decision 1297, P12 rule 1). */
export const waitFor: BrowserTool = {
  name: 'wait_for',
  kind: 'read',
  description: 'Wait until a text is on the page (text) or no longer on it (gone), in the page and its frames. timeoutMs is 10,000 by default, at most 30,000.',
  schema: { text: z.string().min(1).max(WAIT_TEXT_MAX).optional(), gone: z.string().min(1).max(WAIT_TEXT_MAX).optional(), timeoutMs: z.number().optional() },
  queued: false,
  async handle(page, input) {
    const text = input['text']
    const gone = input['gone']
    const hasText = countsAsText(text)
    const hasGone = countsAsText(gone)
    if (hasText && hasGone) return fail('Give text or gone, not both.')
    if (!hasText && !hasGone) return fail('Give text or gone.')
    const timeoutMs = input['timeoutMs']
    if (timeoutMs !== undefined && (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs) || timeoutMs < WAIT_MIN_MS || timeoutMs > WAIT_MAX_MS)) {
      return fail('timeoutMs must be between 1,000 and 30,000.')
    }
    const want: Want = hasText ? { text } : { gone: gone as string }
    return { text: waitLine(want, await waitForText(page, want, timeoutMs ?? WAIT_DEFAULT_MS)) }
  }
}

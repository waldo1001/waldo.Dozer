import { z } from 'zod'
import { openableUrl } from '../../../shared/browser'
import { NAVIGATE_BUDGET_MS, NAVIGATE_WAIT_MS, WAIT_TEXT_MAX, countsAsText, waitForText, waitLine } from '../wait'
import { LEAVE_SENTENCE, loadOutcome } from './load'
import { fail, type BrowserTool } from './types'

export const navigate: BrowserTool = {
  name: 'navigate',
  kind: 'action',
  description:
    'Open an http or https address in the browser of this session and wait until it has loaded. An address without a scheme gets https://. waitFor: text that must be on the page before the answer comes (at most 10 s).' + LEAVE_SENTENCE,
  schema: { url: z.string(), waitFor: z.string().min(1).max(WAIT_TEXT_MAX).optional(), leave: z.boolean().optional() },
  async handle(page, input) {
    const started = Date.now()
    const url = typeof input['url'] === 'string' ? openableUrl(input['url']) : null
    if (url === null) return fail('Only http and https addresses can be opened.')
    const outcome = await loadOutcome(page, await page.load(() => void page.view.load(url), url, input['leave'] === true))
    const want = input['waitFor']
    // 140a B3 (P12 rule 3): the wait runs inside this call's own turn, never after a failed, timed out or sign-in load.
    if (!outcome.loaded || outcome.signIn || !countsAsText(want)) return outcome.result
    const budget = Math.min(NAVIGATE_WAIT_MS, NAVIGATE_BUDGET_MS - (Date.now() - started))
    const line = budget < 200 ? `Not found after 0 s: "${want}".` : waitLine({ text: want }, await waitForText(page, { text: want }, budget))
    return { ...outcome.result, text: `${outcome.result.text}\n${line}` }
  }
}

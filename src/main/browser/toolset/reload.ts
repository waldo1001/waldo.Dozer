import { z } from 'zod'
import { LEAVE_SENTENCE, loadOutcome } from './load'
import type { BrowserTool } from './types'

export const reload: BrowserTool = {
  name: 'reload',
  kind: 'action',
  description: 'Reload the page.' + LEAVE_SENTENCE,
  schema: { leave: z.boolean().optional() },
  async handle(page, input) {
    return (await loadOutcome(page, await page.load(() => page.view.reload(), null, input['leave'] === true))).result
  }
}

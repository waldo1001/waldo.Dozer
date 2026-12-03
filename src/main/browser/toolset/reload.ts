import { loadOutcome } from './load'
import type { BrowserTool } from './types'

export const reload: BrowserTool = {
  name: 'reload',
  kind: 'action',
  description: 'Reload the page.',
  schema: {},
  async handle(page) {
    return (await loadOutcome(page, await page.load(() => page.view.reload(), null))).result
  }
}

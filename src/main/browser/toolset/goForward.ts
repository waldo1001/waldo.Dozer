import { loadOutcome } from './load'
import { fail, type BrowserTool } from './types'

export const goForward: BrowserTool = {
  name: 'go_forward',
  kind: 'action',
  description: 'Go forward one page in the history of the browser.',
  schema: {},
  async handle(page) {
    if (!page.view.canGoForward()) return fail('There is no page to go forward to.')
    return (await loadOutcome(page, await page.load(() => page.view.goForward(), null))).result
  }
}

import { loadOutcome } from './load'
import { fail, type BrowserTool } from './types'

export const goBack: BrowserTool = {
  name: 'go_back',
  kind: 'action',
  description: 'Go back one page in the history of the browser.',
  schema: {},
  async handle(page) {
    if (!page.view.canGoBack()) return fail('There is no page to go back to.')
    return (await loadOutcome(page, await page.load(() => page.view.goBack(), null))).result
  }
}

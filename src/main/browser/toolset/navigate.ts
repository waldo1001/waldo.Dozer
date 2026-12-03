import { z } from 'zod'
import { openableUrl } from '../../../shared/browser'
import { loadOutcome } from './load'
import { fail, type BrowserTool } from './types'

export const navigate: BrowserTool = {
  name: 'navigate',
  kind: 'action',
  description: 'Open an http or https address in the browser of this session and wait until it has loaded. An address without a scheme gets https://.',
  schema: { url: z.string() },
  async handle(page, input) {
    const url = typeof input['url'] === 'string' ? openableUrl(input['url']) : null
    if (url === null) return fail('Only http and https addresses can be opened.')
    return (await loadOutcome(page, await page.load(() => void page.view.load(url), url))).result
  }
}

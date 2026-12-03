import { PAGE_WIDTH } from '../../../shared/browser'
import { REMOVE_POINTER } from '../pointer'
import { fail, type BrowserTool } from './types'

export const screenshot: BrowserTool = {
  name: 'screenshot',
  kind: 'read',
  description: 'Take a screenshot of the page: a PNG 1280 px wide, as high as the page.',
  schema: {},
  async handle(page) {
    // 120a B4: the view is captured and resized to 1280 x the page's height (probe B0: a CDP clip is wrong when the page is shown on a Retina display).
    const height = page.pageHeight
    await page.view.send('Runtime.evaluate', { expression: REMOVE_POINTER }).catch(() => undefined) // 120b B5.4: the model never sees the pointer
    const data = await page.view.capture(PAGE_WIDTH, height)
    if (typeof data !== 'string') return fail('The screenshot failed.')
    return { text: `Screenshot of ${page.view.url()} (${PAGE_WIDTH}x${height}).`, image: data }
  }
}

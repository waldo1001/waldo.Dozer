import { READ_PAGE_SCRIPT, formatRead, type ReadValue } from '../readPage'
import { passkeyPage, signInHost } from '../signIn'
import { fail, type BrowserTool } from './types'

export { READ_PAGE_SCRIPT } from '../readPage'

/** Slice 139 (B3): one `Runtime.evaluate` of the fixed script, then the text of `formatRead`. */
export const readPage: BrowserTool = {
  name: 'read_page',
  kind: 'read',
  description:
    'Read the page and its frames: address, title, whether it asks for a sign-in, open dialogs, the fields the page marks invalid, visible text, numbered links, buttons and fields with their state, value and coordinates, and numbered grids.',
  schema: {},
  async handle(page) {
    const answer = await page.view.send('Runtime.evaluate', { expression: READ_PAGE_SCRIPT, returnByValue: true })
    const value = answer?.result?.value as ReadValue | undefined
    if (answer?.exceptionDetails || !value) return fail('The page could not be read.')
    return { text: formatRead(value, page.pageHeight, value.password || signInHost(value.url), passkeyPage(value.url)) }
  }
}

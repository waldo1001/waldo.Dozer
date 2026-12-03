import { PAGE_WIDTH } from '../../../shared/browser'
import { fail, type BrowserTool } from './types'

/**
 * B4.6: one `Runtime.evaluate` of this fixed script. `text` is the page's visible text cut at 20,000 characters; `elements` are the first 200 visible links,
 * buttons and fields in document order, each with the rounded centre of its box in CSS pixels.
 */
export const READ_PAGE_SCRIPT = `(() => {
  const clean = (value) => String(value == null ? '' : value).replace(/\\s+/g, ' ').trim().slice(0, 80)
  const text = document.body ? document.body.innerText : ''
  const elements = []
  const nodes = document.querySelectorAll('a[href], button, input, select, textarea, [role="button"], [role="link"], [contenteditable="true"]')
  for (const el of nodes) {
    if (elements.length >= 200) break
    const rect = el.getBoundingClientRect()
    if (!(rect.width > 0 && rect.height > 0)) continue
    const x = Math.round(rect.left + rect.width / 2)
    const y = Math.round(rect.top + rect.height / 2)
    const name = clean(el.getAttribute('aria-label')) || clean(el.innerText) || clean(el.value) || clean(el.placeholder) || clean(el.name)
    elements.push({ role: el.getAttribute('role') || el.tagName.toLowerCase(), name, x, y, off: !(x >= 0 && x < innerWidth && y >= 0 && y < innerHeight) })
  }
  return { url: location.href, title: document.title, text: text.slice(0, 20000), cut: text.length > 20000, elements }
})()`

export const readPage: BrowserTool = {
  name: 'read_page',
  kind: 'read',
  description: 'Read the page: its address, title, visible text and its links, buttons and fields with the coordinates of each.',
  schema: {},
  async handle(page) {
    const answer = await page.view.send('Runtime.evaluate', { expression: READ_PAGE_SCRIPT, returnByValue: true })
    const value = answer?.result?.value as { url: string; title: string; text: string; cut: boolean; elements: Array<{ role: string; name: string; x: number; y: number; off: boolean }> } | undefined
    if (answer?.exceptionDetails || !value) return fail('The page could not be read.')
    const elements = value.elements.length === 0 ? ['Elements: none'] : ['Elements:', ...value.elements.map((e, i) => `${i + 1}. ${e.role} "${e.name}" at (${e.x}, ${e.y})${e.off ? ' (off screen, scroll first)' : ''}`)]
    return { text: [`Size: ${PAGE_WIDTH}x${page.pageHeight}`, `URL: ${value.url}`, `Title: ${value.title}`, '', 'Text:', value.text, ...(value.cut ? ['(text cut at 20,000 characters)'] : []), '', ...elements].join('\n') }
  }
}

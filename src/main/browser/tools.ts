import { BROWSER_ACTION_TOOLS, BROWSER_READ_TOOLS, PAGE_WIDTH, openableUrl } from '../../shared/browser'
import type { SessionId } from '../../shared/contracts'
import { TWO_FRAMES } from './pages'
import { REMOVE_POINTER, pointerScript } from './pointer'
import type { LoadResult, BrowserPages, Page } from './pages'

/** Slice 112 (B4): the twelve tools, as functions of one session's page. No tool throws: every failure is an `isError` result. */

export interface BrowserResult {
  text: string
  isError?: boolean
  /** Base64 of a PNG: the screenshot's picture, sent before the text. */
  image?: string
}

export type BrowserHandlers = Record<(typeof BROWSER_READ_TOOLS)[number] | (typeof BROWSER_ACTION_TOOLS)[number], (input: unknown) => Promise<BrowserResult>>

/** B4.3: a key and what CDP needs to press it. `text` is sent on keyDown only. */
export const KEYS: Record<string, { key?: string; code: string; windowsVirtualKeyCode: number; text?: string }> = {
  Enter: { code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' },
  Tab: { code: 'Tab', windowsVirtualKeyCode: 9 },
  Escape: { code: 'Escape', windowsVirtualKeyCode: 27 },
  Backspace: { code: 'Backspace', windowsVirtualKeyCode: 8 },
  Delete: { code: 'Delete', windowsVirtualKeyCode: 46 },
  ArrowUp: { code: 'ArrowUp', windowsVirtualKeyCode: 38 },
  ArrowDown: { code: 'ArrowDown', windowsVirtualKeyCode: 40 },
  ArrowLeft: { code: 'ArrowLeft', windowsVirtualKeyCode: 37 },
  ArrowRight: { code: 'ArrowRight', windowsVirtualKeyCode: 39 },
  Home: { code: 'Home', windowsVirtualKeyCode: 36 },
  End: { code: 'End', windowsVirtualKeyCode: 35 },
  PageUp: { code: 'PageUp', windowsVirtualKeyCode: 33 },
  PageDown: { code: 'PageDown', windowsVirtualKeyCode: 34 },
  Space: { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' }
}

const TEXT_CUT = 20_000
const TYPE_MAX = 10_000
const SCROLL_MAX = 5_000
const CLICK_PAUSE_MS = 100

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

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error))
const fail = (text: string): BrowserResult => ({ text, isError: true })
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** B4.2. */
function loadResult(result: LoadResult): BrowserResult {
  if (result.kind === 'loaded') return { text: `Opened ${result.url}\nTitle: ${result.title}` }
  if (result.kind === 'failed') return fail(`Could not open ${result.url}: ${result.description}`)
  return { text: `Still loading after 30 s: ${result.url}` }
}

const frames = (page: Page): Promise<unknown> => page.view.send('Runtime.evaluate', { expression: TWO_FRAMES, awaitPromise: true })

const cut = (text: string): string => (text.length > TEXT_CUT ? `${text.slice(0, TEXT_CUT)}\n(cut at 20,000 characters)` : text)

/** The twelve handlers of one session. `ensure` runs first in each; its refusal and every exception become an error result; the page's notes are appended. */
export function browserTools(pages: BrowserPages, sessionId: SessionId): BrowserHandlers {
  const run =
    (action: (page: Page, input: Record<string, unknown>) => Promise<BrowserResult>, opts: { queued?: boolean } = {}) =>
    async (input: unknown): Promise<BrowserResult> => {
      let page: Page
      try {
        page = await pages.ensure(sessionId)
      } catch (error) {
        return fail(message(error))
      }
      let result: BrowserResult
      try {
        const args = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {}
        // B10.4 (P27): every tool but read_console takes the turn of its jar and puts its page's zoom back first; the busy rejection is an error result below.
        result = opts.queued === false ? await action(page, args) : await pages.act(page, () => action(page, args))
      } catch (error) {
        result = fail(message(error))
      }
      const notes = page.takeNotes()
      return notes.length === 0 ? result : { ...result, text: `${result.text}${notes.map((note) => `\n\nNote: ${note}`).join('')}` }
    }

  const press = async (page: Page, type: string, params: Record<string, unknown>): Promise<void> => void (await page.view.send('Input.dispatchMouseEvent', { type, ...params }))

  return {
    navigate: run(async (page, input) => {
      const url = typeof input['url'] === 'string' ? openableUrl(input['url']) : null
      if (url === null) return fail('Only http and https addresses can be opened.')
      return loadResult(await page.load(() => void page.view.load(url), url))
    }),
    go_back: run(async (page) => {
      if (!page.view.canGoBack()) return fail('There is no page to go back to.')
      return loadResult(await page.load(() => page.view.goBack(), null))
    }),
    go_forward: run(async (page) => {
      if (!page.view.canGoForward()) return fail('There is no page to go forward to.')
      return loadResult(await page.load(() => page.view.goForward(), null))
    }),
    reload: run(async (page) => loadResult(await page.load(() => page.view.reload(), null))),
    screenshot: run(async (page) => {
      // 120a B4: the view is captured and resized to 1280 x the page's height (probe B0: a CDP clip is wrong when the page is shown on a Retina display).
      const height = page.pageHeight
      await page.view.send('Runtime.evaluate', { expression: REMOVE_POINTER }).catch(() => undefined) // 120b B5.4: the model never sees the pointer
      const data = await page.view.capture(PAGE_WIDTH, height)
      if (typeof data !== 'string') return fail('The screenshot failed.')
      return { text: `Screenshot of ${page.view.url()} (${PAGE_WIDTH}x${height}).`, image: data }
    }),
    read_page: run(async (page) => {
      const answer = await page.view.send('Runtime.evaluate', { expression: READ_PAGE_SCRIPT, returnByValue: true })
      const value = answer?.result?.value as { url: string; title: string; text: string; cut: boolean; elements: Array<{ role: string; name: string; x: number; y: number; off: boolean }> } | undefined
      if (answer?.exceptionDetails || !value) return fail('The page could not be read.')
      const elements = value.elements.length === 0 ? ['Elements: none'] : ['Elements:', ...value.elements.map((e, i) => `${i + 1}. ${e.role} "${e.name}" at (${e.x}, ${e.y})${e.off ? ' (off screen, scroll first)' : ''}`)]
      return { text: [`Size: ${PAGE_WIDTH}x${page.pageHeight}`, `URL: ${value.url}`, `Title: ${value.title}`, '', 'Text:', value.text, ...(value.cut ? ['(text cut at 20,000 characters)'] : []), '', ...elements].join('\n') }
    }),
    click: run(async (page, input) => {
      const x = input['x']
      const y = input['y']
      if (typeof x !== 'number' || typeof y !== 'number' || !(x >= 0 && x < PAGE_WIDTH && y >= 0 && y < page.pageHeight)) return fail(`Coordinates must be inside the ${PAGE_WIDTH}x${page.pageHeight} page.`)
      // B4.5: two animation frames first, then the three mouse events (a click sent at once after a load is sometimes lost: docs/SDK-FACTS.md).
      await frames(page)
      // 120b B5: waldo sees where the model clicks, on a shown page only; a failure of the pointer never stops the click.
      if (page.placement !== 'parked') await page.view.send('Runtime.evaluate', { expression: pointerScript(x, y, pages.pointerColors()), awaitPromise: true }).catch(() => undefined)
      await press(page, 'mouseMoved', { x, y })
      await press(page, 'mousePressed', { x, y, button: 'left', clickCount: 1 })
      await press(page, 'mouseReleased', { x, y, button: 'left', clickCount: 1 })
      await sleep(CLICK_PAUSE_MS)
      return { text: `Clicked at (${x}, ${y}).` }
    }),
    type: run(async (page, input) => {
      const text = typeof input['text'] === 'string' ? input['text'] : ''
      if (text.length > TYPE_MAX) return fail('Text is longer than 10,000 characters.')
      await page.view.send('Input.insertText', { text })
      return { text: `Typed ${text.length} characters.` }
    }),
    press_key: run(async (page, input) => {
      const name = typeof input['key'] === 'string' ? input['key'] : ''
      const spec = Object.hasOwn(KEYS, name) ? KEYS[name] : undefined
      if (!spec) return fail(`Unknown key. Use one of: ${Object.keys(KEYS).join(', ')}.`)
      const base = { key: spec.key ?? name, code: spec.code, windowsVirtualKeyCode: spec.windowsVirtualKeyCode }
      await page.view.send('Input.dispatchKeyEvent', { type: 'keyDown', ...base, ...(spec.text !== undefined ? { text: spec.text } : {}) })
      await page.view.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
      return { text: `Pressed ${name}.` }
    }),
    scroll: run(async (page, input) => {
      const dy = input['dy']
      const dx = input['dx'] ?? 0
      if (typeof dy !== 'number' || typeof dx !== 'number' || !(Math.abs(dy) <= SCROLL_MAX) || !(Math.abs(dx) <= SCROLL_MAX)) return fail('Scroll by at most 5,000 pixels.')
      await press(page, 'mouseWheel', { x: 640, y: 400, deltaX: dx, deltaY: dy })
      await frames(page)
      const at = (await page.view.send('Runtime.evaluate', { expression: '({ x: Math.round(scrollX), y: Math.round(scrollY) })', returnByValue: true }))?.result?.value as { x: number; y: number } | undefined
      return { text: `Scrolled. The page is at (${at?.x ?? 0}, ${at?.y ?? 0}).` }
    }),
    run_javascript: run(async (page, input) => {
      const code = typeof input['code'] === 'string' ? input['code'] : ''
      const answer = await page.view.send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true, userGesture: true, timeout: 10_000 })
      if (answer?.exceptionDetails) return fail(String(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text ?? 'The script failed.'))
      return { text: cut(String(JSON.stringify(answer?.result?.value))) }
    }),
    read_console: run(async (page) => ({ text: page.console.length === 0 ? 'No console messages.' : page.console.map((entry) => `${entry.level}: ${entry.text}`).join('\n') }), { queued: false })
  }
}

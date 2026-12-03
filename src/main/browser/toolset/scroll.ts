import { z } from 'zod'
import { PAGE_WIDTH } from '../../../shared/browser'
import { CHAIN_AFTER_SCRIPT, chainScript, locate, scrollReport, type ScrollEntry, type ScrollSpot } from '../elements'
import { frames, press } from './shared'
import { fail, type BrowserTool } from './types'

const SCROLL_MAX = 5_000

export const scroll: BrowserTool = {
  name: 'scroll',
  kind: 'action',
  description:
    'Turn the mouse wheel by dy pixels (down is positive), and dx sideways, over an element by its number, over a point (x, y), or over the middle of the page. The answer names what scrolled and where it is now.',
  schema: { dy: z.number(), dx: z.number().optional(), element: z.number().optional(), x: z.number().optional(), y: z.number().optional() },
  async handle(page, input) {
    const dy = input['dy']
    const dx = input['dx'] ?? 0
    if (typeof dy !== 'number' || typeof dx !== 'number' || !(Math.abs(dy) <= SCROLL_MAX) || !(Math.abs(dx) <= SCROLL_MAX)) return fail('Scroll by at most 5,000 pixels.')
    const hasElement = input['element'] !== undefined
    const hasPoint = input['x'] !== undefined || input['y'] !== undefined
    if (hasElement && hasPoint) return fail('Give an element or x and y, not both.')
    let x: number
    let y: number
    if (hasElement) {
      const found = await locate(page, input['element'], false)
      if (!found.ok) return fail(found.text)
      x = found.x
      y = found.y
    } else if (hasPoint) {
      const px = input['x']
      const py = input['y']
      if (typeof px !== 'number' || typeof py !== 'number' || !(px >= 0 && px < PAGE_WIDTH && py >= 0 && py < page.pageHeight)) return fail(`Coordinates must be inside the ${PAGE_WIDTH}x${page.pageHeight} page.`)
      x = px
      y = py
    } else {
      x = PAGE_WIDTH / 2
      y = Math.round(page.pageHeight / 2)
    }
    const value = async (expression: string): Promise<unknown> => {
      try {
        return (await page.view.send('Runtime.evaluate', { expression, returnByValue: true }))?.result?.value
      } catch {
        return undefined
      }
    }
    const was = (await value(chainScript(x, y))) as { closed?: boolean; entries?: ScrollEntry[] } | undefined
    const before = was && typeof was === 'object' && Array.isArray(was.entries) ? was.entries : []
    const closed = was !== undefined && typeof was === 'object' && was.closed === true
    await press(page, 'mouseWheel', { x, y, deltaX: dx, deltaY: dy })
    await frames(page)
    const now = (await value(CHAIN_AFTER_SCRIPT)) as ScrollSpot[] | undefined
    return { text: scrollReport(before, Array.isArray(now) ? now : [], dx, dy, x, y, closed) }
  }
}

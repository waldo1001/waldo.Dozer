import { z } from 'zod'
import { frames, press } from './shared'
import { fail, type BrowserTool } from './types'

const SCROLL_MAX = 5_000

export const scroll: BrowserTool = {
  name: 'scroll',
  kind: 'action',
  description: 'Scroll the page with the mouse wheel by dy pixels (down is positive), and dx sideways.',
  schema: { dy: z.number(), dx: z.number().optional() },
  async handle(page, input) {
    const dy = input['dy']
    const dx = input['dx'] ?? 0
    if (typeof dy !== 'number' || typeof dx !== 'number' || !(Math.abs(dy) <= SCROLL_MAX) || !(Math.abs(dx) <= SCROLL_MAX)) return fail('Scroll by at most 5,000 pixels.')
    await press(page, 'mouseWheel', { x: 640, y: 400, deltaX: dx, deltaY: dy })
    await frames(page)
    const at = (await page.view.send('Runtime.evaluate', { expression: '({ x: Math.round(scrollX), y: Math.round(scrollY) })', returnByValue: true }))?.result?.value as { x: number; y: number } | undefined
    return { text: `Scrolled. The page is at (${at?.x ?? 0}, ${at?.y ?? 0}).` }
  }
}

import { z } from 'zod'
import { PAGE_WIDTH } from '../../../shared/browser'
import { locate } from '../elements'
import { clickAt } from './shared'
import { fail, type BrowserTool } from './types'

export const click: BrowserTool = {
  name: 'click',
  kind: 'action',
  description:
    'Click an element by its number from the last read_page (it is brought into view first), or a point of the page in CSS pixels from its top left (x 0 to 1279, y 0 to the page height minus 1).',
  schema: { x: z.number().optional(), y: z.number().optional(), element: z.number().optional() },
  effects: true,
  async handle(page, input, ctx) {
    const hasElement = input['element'] !== undefined
    const hasPoint = input['x'] !== undefined || input['y'] !== undefined
    if (hasElement && hasPoint) return fail('Give an element or x and y, not both.')
    if (!hasElement && !hasPoint) return fail('Give an element or x and y.')
    if (hasElement) {
      const found = await locate(page, input['element'], true)
      if (!found.ok) return fail(found.text)
      await clickAt(page, ctx.pages, found.x, found.y)
      return { text: `Clicked ${found.label} at (${found.x}, ${found.y}).` }
    }
    const x = input['x']
    const y = input['y']
    if (typeof x !== 'number' || typeof y !== 'number' || !(x >= 0 && x < PAGE_WIDTH && y >= 0 && y < page.pageHeight)) return fail(`Coordinates must be inside the ${PAGE_WIDTH}x${page.pageHeight} page.`)
    await clickAt(page, ctx.pages, x, y)
    return { text: `Clicked at (${x}, ${y}).` }
  }
}

import { z } from 'zod'
import { PAGE_WIDTH } from '../../../shared/browser'
import { clickAt } from './shared'
import { fail, type BrowserTool } from './types'

export const click: BrowserTool = {
  name: 'click',
  kind: 'action',
  description: 'Click at a point of the page, in CSS pixels from its top left (x 0 to 1279, y 0 to the page height minus 1; read_page and screenshot give the height).',
  schema: { x: z.number(), y: z.number() },
  effects: true,
  async handle(page, input, ctx) {
    const x = input['x']
    const y = input['y']
    if (typeof x !== 'number' || typeof y !== 'number' || !(x >= 0 && x < PAGE_WIDTH && y >= 0 && y < page.pageHeight)) return fail(`Coordinates must be inside the ${PAGE_WIDTH}x${page.pageHeight} page.`)
    await clickAt(page, ctx.pages, x, y)
    return { text: `Clicked at (${x}, ${y}).` }
  }
}

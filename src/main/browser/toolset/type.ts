import { z } from 'zod'
import { locate } from '../elements'
import { clickAt } from './shared'
import { fail, type BrowserTool } from './types'

const TYPE_MAX = 10_000

export const type: BrowserTool = {
  name: 'type',
  kind: 'action',
  description: 'Type text into the field that has the focus, or into the element with this number from the last read_page (it is clicked first).',
  schema: { text: z.string(), element: z.number().optional() },
  effects: true,
  async handle(page, input, ctx) {
    const text = typeof input['text'] === 'string' ? input['text'] : ''
    if (text.length > TYPE_MAX) return fail('Text is longer than 10,000 characters.')
    if (input['element'] !== undefined) {
      const found = await locate(page, input['element'], true)
      if (!found.ok) return fail(found.text)
      await clickAt(page, ctx.pages, found.x, found.y)
      await page.view.send('Input.insertText', { text })
      return { text: `Typed ${text.length} characters into ${found.label}.` }
    }
    await page.view.send('Input.insertText', { text })
    return { text: `Typed ${text.length} characters.` }
  }
}

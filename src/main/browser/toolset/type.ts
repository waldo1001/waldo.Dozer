import { z } from 'zod'
import { fail, type BrowserTool } from './types'

const TYPE_MAX = 10_000

export const type: BrowserTool = {
  name: 'type',
  kind: 'action',
  description: 'Type text into the field that has the focus. Click the field first.',
  schema: { text: z.string() },
  effects: true,
  async handle(page, input) {
    const text = typeof input['text'] === 'string' ? input['text'] : ''
    if (text.length > TYPE_MAX) return fail('Text is longer than 10,000 characters.')
    await page.view.send('Input.insertText', { text })
    return { text: `Typed ${text.length} characters.` }
  }
}

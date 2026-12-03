import { z } from 'zod'
import { evaluateCode, frameContext } from '../evaluate'
import { cut, fail, type BrowserTool } from './types'

export const runJavascript: BrowserTool = {
  name: 'run_javascript',
  kind: 'action',
  description:
    'Run JavaScript in the page, or in the frame with this number from the last read_page, and return the value of its last expression as JSON. A promise is awaited. Works like the DevTools console: await is allowed and names can be declared again.',
  schema: { code: z.string(), frame: z.number().optional() },
  async handle(page, input) {
    const code = typeof input['code'] === 'string' ? input['code'] : ''
    let contextId: number | undefined
    if (input['frame'] !== undefined) {
      const found = await frameContext(page.view, input['frame'])
      if (found.kind === 'error') return fail(found.text)
      contextId = found.contextId
    }
    const answer = await evaluateCode(page.view, code, contextId)
    if (!answer.ok) return fail(answer.text)
    return { text: cut(String(JSON.stringify(answer.value))) }
  }
}

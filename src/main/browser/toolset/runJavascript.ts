import { z } from 'zod'
import { cut, fail, type BrowserTool } from './types'

export const runJavascript: BrowserTool = {
  name: 'run_javascript',
  kind: 'action',
  description: 'Run JavaScript in the page and return its value as JSON. A promise is awaited.',
  schema: { code: z.string() },
  async handle(page, input) {
    const code = typeof input['code'] === 'string' ? input['code'] : ''
    const answer = await page.view.send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true, userGesture: true, timeout: 10_000 })
    if (answer?.exceptionDetails) return fail(String(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text ?? 'The script failed.'))
    return { text: cut(String(JSON.stringify(answer?.result?.value))) }
  }
}

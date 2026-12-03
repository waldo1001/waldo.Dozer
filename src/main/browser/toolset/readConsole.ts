import type { BrowserTool } from './types'

export const readConsole: BrowserTool = {
  name: 'read_console',
  kind: 'read',
  description: 'Read the last console messages of the page.',
  schema: {},
  queued: false,
  async handle(page) {
    return { text: page.console.length === 0 ? 'No console messages.' : page.console.map((entry) => `${entry.level}: ${entry.text}`).join('\n') }
  }
}

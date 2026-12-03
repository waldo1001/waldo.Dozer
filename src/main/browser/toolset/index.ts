import { BROWSER_ACTION_TOOLS, BROWSER_READ_TOOLS } from '../../../shared/browser'
import type { SessionId } from '../../../shared/contracts'
import type { BrowserPages, Page } from '../pages'
import { click } from './click'
import { withEffects } from './effects'
import { goBack } from './goBack'
import { goForward } from './goForward'
import { navigate } from './navigate'
import { pressKey } from './pressKey'
import { readConsole } from './readConsole'
import { readPage } from './readPage'
import { readTable } from './readTable'
import { reload } from './reload'
import { runJavascript } from './runJavascript'
import { screenshot } from './screenshot'
import { scroll } from './scroll'
import { type as typeTool } from './type'
import { waitFor } from './waitFor'
import { fail, message, type BrowserHandlers, type BrowserResult, type BrowserTool } from './types'

export { KEYS } from './pressKey'
export { READ_PAGE_SCRIPT } from './readPage'
export type { BrowserHandlers, BrowserResult, BrowserTool, ToolContext } from './types'

/** B2.1: the tools that exist, in the order the server lists them. */
export const BROWSER_TOOL_LIST: BrowserTool[] = [navigate, goBack, goForward, reload, screenshot, readPage, click, typeTool, pressKey, scroll, runJavascript, readConsole, waitFor, readTable].filter(
  (tool): tool is BrowserTool => tool !== null
)

/**
 * The handlers of one session, one per name of the two lists. `ensure` runs first in each; its refusal and every exception become an error result; the page's notes
 * are appended. A name without a tool (wait_for before 140, read_table before 142) answers that it is not available yet.
 */
export function browserTools(pages: BrowserPages, sessionId: SessionId): BrowserHandlers {
  const run =
    (tool: BrowserTool) =>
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
        const handle = (): Promise<BrowserResult> => tool.handle(page, args, { pages, sessionId })
        const act = (): Promise<BrowserResult> => (tool.effects ? withEffects(page, args, handle) : handle())
        // B10.4 (P27): every tool but read_console takes the turn of its jar and puts its page's zoom back first; the busy rejection is an error result below.
        result = tool.queued === false ? await act() : await pages.act(page, act)
      } catch (error) {
        result = fail(message(error))
      }
      const notes = page.takeNotes()
      return notes.length === 0 ? result : { ...result, text: `${result.text}${notes.map((note) => `\n\nNote: ${note}`).join('')}` }
    }

  const handlers: Record<string, (input: unknown) => Promise<BrowserResult>> = {}
  for (const name of [...BROWSER_READ_TOOLS, ...BROWSER_ACTION_TOOLS]) {
    const tool = BROWSER_TOOL_LIST.find((t) => t.name === name)
    handlers[name] = tool ? run(tool) : async () => fail('This tool is not available yet.')
  }
  return handlers as BrowserHandlers
}

import { createSdkMcpServer, tool, type McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk'
import { BROWSER_SERVER } from '../../shared/browser'
import type { SessionId } from '../../shared/contracts'
import type { BrowserPages } from './pages'
import { BROWSER_TOOL_LIST, browserTools, type BrowserHandlers, type BrowserResult } from './toolset/index'

/** Slice 112 (B4, B5.5): the in-process MCP server `dozer-browser`, one per launch, built like the session-link server (`sessionLinks/server.ts`). */

export type { BrowserHandlers } from './toolset/index'

/** What the session manager uses (B5.1, B5.4): a new server for one launch, and the end of a session's page. */
export interface BrowserPort {
  serverFor(sessionId: SessionId, opts: { chat: boolean; chrome: boolean }): McpSdkServerConfigWithInstance
  close(sessionId: SessionId): void
}

/** The cap of one tool call (`docs/SDK-FACTS.md`: the server `timeout`). A load waits 30 s at most. */
const SERVER_TIMEOUT_MS = 60_000

/** Slice 143 (B1, P10): the sentence about element numbers and wait_for, in both paragraphs. */
const FRAMES_TEXT =
  ' read_page numbers the elements of the page and of its frames: click, type and scroll take such a number and bring the element into view themselves. After an action that redraws the page, use wait_for instead of repeated screenshots.'
const SESSION_TEXT =
  "This session has its own browser inside Dozer, with up to 8 tabs: each page is 1280 CSS px wide; its height follows the user's panel or window (400 to 1600), with the website logins of this profile. Your tools work in one tab at a time: list_tabs shows the tabs, switch_tab, new_tab and close_tab change them, and a link you click that opens a new tab moves you into it. The user sees the tab you work in in the Browser tab of the right panel and can click and type in it too. When a site needs a login or MFA, ask the user to do it there. Coordinates are CSS pixels of the page; call read_page or screenshot before you click." + FRAMES_TEXT
const CHAT_TEXT =
  "This chat has its own browser inside Dozer, with up to 8 tabs: each page is 1280 CSS px wide; its height follows the user's panel or window (400 to 1600), with the website logins kept for the chats of this account. Your tools work in one tab at a time: list_tabs shows the tabs, switch_tab, new_tab and close_tab change them, and a link you click that opens a new tab moves you into it. The user sees the tab you work in in the Browser tab of the right panel and can click and type in it too. When a site needs a login or MFA, ask the user to do it there. Coordinates are CSS pixels of the page; call read_page or screenshot before you click." + FRAMES_TEXT + ' Downloads are not available in a chat.'
const CHROME_TEXT = " The mcp__claude-in-chrome__* tools drive the user's own Chrome instead; use them only when the user asks for Chrome."

/** B4.7: word for word. With Claude in Chrome on as well, the model is told which browser is which. */
export function browserInstructions(opts: { chat: boolean; chrome: boolean }): string {
  return `${opts.chat ? CHAT_TEXT : SESSION_TEXT}${opts.chrome ? CHROME_TEXT : ''}`
}

const handlersByConfig = new WeakMap<object, BrowserHandlers>()

const asContent = (result: BrowserResult) => ({
  content: [...(result.image ? [{ type: 'image' as const, data: result.image, mimeType: 'image/png' }] : []), { type: 'text' as const, text: result.text }],
  ...(result.isError ? { isError: true } : {})
})

/** Slice 138 (B3): the names of the registered tools of one kind, in list order. A session is offered and allowed exactly these. */
export function registeredBrowserTools(kind: 'read' | 'action'): string[] {
  return BROWSER_TOOL_LIST.filter((t) => t.kind === kind).map((t) => t.name)
}

/** One server per launch; the session id is fixed here, no tool input can change it. */
export function browserServer(pages: BrowserPages, sessionId: SessionId, opts: { chat: boolean; chrome: boolean }): McpSdkServerConfigWithInstance {
  const raw = browserTools(pages, sessionId)
  // B5.5: after every call the panel hears of it; only the first call made while the session is in view asks the panel to open on the Browser tab.
  let revealed = false
  const handlers = Object.fromEntries(
    (Object.keys(raw) as Array<keyof BrowserHandlers>).map((name) => [
      name,
      async (input: unknown): Promise<BrowserResult> => {
        const result = await raw[name](input)
        const reveal = !revealed && pages.isViewed(sessionId)
        if (reveal) revealed = true
        pages.publishActivity(sessionId, reveal)
        return result
      }
    ])
  ) as BrowserHandlers
  const read = { annotations: { readOnlyHint: true }, searchHint: 'dozer browser page' }
  const act = { searchHint: 'dozer browser page' }
  const config = createSdkMcpServer({
    name: BROWSER_SERVER,
    timeout: SERVER_TIMEOUT_MS,
    instructions: browserInstructions(opts),
    tools: BROWSER_TOOL_LIST.map((t) => tool(t.name, t.description, t.schema, async (args) => asContent(await handlers[t.name as keyof BrowserHandlers](args)), t.kind === 'read' ? read : act))
  })
  handlersByConfig.set(config, handlers)
  return config
}

/** The handlers of a server built by `browserServer`, for the dev fake SDK and tests. */
export function browserHandlersOf(config: unknown): BrowserHandlers | undefined {
  return typeof config === 'object' && config !== null ? handlersByConfig.get(config) : undefined
}

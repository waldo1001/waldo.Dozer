import { createSdkMcpServer, tool, type McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import { BROWSER_ACTION_TOOLS, BROWSER_READ_TOOLS, BROWSER_SERVER } from '../../shared/browser'
import type { SessionId } from '../../shared/contracts'
import type { BrowserPages } from './pages'
import { browserTools, type BrowserHandlers, type BrowserResult } from './tools'

/** Slice 112 (B4, B5.5): the in-process MCP server `claunes-browser`, one per launch, built like the session-link server (`sessionLinks/server.ts`). */

export type { BrowserHandlers } from './tools'

/** What the session manager uses (B5.1, B5.4): a new server for one launch, and the end of a session's page. */
export interface BrowserPort {
  serverFor(sessionId: SessionId, opts: { chat: boolean; chrome: boolean }): McpSdkServerConfigWithInstance
  close(sessionId: SessionId): void
}

/** The cap of one tool call (`docs/SDK-FACTS.md`: the server `timeout`). A load waits 30 s at most. */
const SERVER_TIMEOUT_MS = 60_000

const SESSION_TEXT =
  "This session has its own browser inside Claunes: one page 1280 CSS px wide; its height follows the user's panel or window (400 to 1600), with the website logins of this profile. The user sees it in the Browser tab of the right panel and can click and type in it too. When a site needs a login or MFA, ask the user to do it there. Coordinates are CSS pixels of the page; call read_page or screenshot before you click."
const CHAT_TEXT =
  "This chat has its own browser inside Claunes: one page 1280 CSS px wide; its height follows the user's panel or window (400 to 1600), with the website logins kept for the chats of this account. The user sees it in the Browser tab of the right panel and can click and type in it too. When a site needs a login or MFA, ask the user to do it there. Coordinates are CSS pixels of the page; call read_page or screenshot before you click. Downloads are not available in a chat."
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

const DESCRIPTIONS: Record<(typeof BROWSER_READ_TOOLS)[number] | (typeof BROWSER_ACTION_TOOLS)[number], string> = {
  navigate: 'Open an http or https address in the browser of this session and wait until it has loaded. An address without a scheme gets https://.',
  go_back: 'Go back one page in the history of the browser.',
  go_forward: 'Go forward one page in the history of the browser.',
  reload: 'Reload the page.',
  screenshot: 'Take a screenshot of the page: a PNG 1280 px wide, as high as the page.',
  read_page: 'Read the page: its address, title, visible text and its links, buttons and fields with the coordinates of each.',
  click: 'Click at a point of the page, in CSS pixels from its top left (x 0 to 1279, y 0 to the page height minus 1; read_page and screenshot give the height).',
  type: 'Type text into the field that has the focus. Click the field first.',
  press_key: 'Press one key: Enter, Tab, Escape, Backspace, Delete, an arrow, Home, End, PageUp, PageDown or Space.',
  scroll: 'Scroll the page with the mouse wheel by dy pixels (down is positive), and dx sideways.',
  run_javascript: 'Run JavaScript in the page and return its value as JSON. A promise is awaited.',
  read_console: 'Read the last console messages of the page.'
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
  const read = { annotations: { readOnlyHint: true }, searchHint: 'claunes browser page' }
  const act = { searchHint: 'claunes browser page' }
  const config = createSdkMcpServer({
    name: BROWSER_SERVER,
    timeout: SERVER_TIMEOUT_MS,
    instructions: browserInstructions(opts),
    tools: [
      tool('navigate', DESCRIPTIONS.navigate, { url: z.string() }, async (args) => asContent(await handlers.navigate(args)), act),
      tool('go_back', DESCRIPTIONS.go_back, {}, async (args) => asContent(await handlers.go_back(args)), act),
      tool('go_forward', DESCRIPTIONS.go_forward, {}, async (args) => asContent(await handlers.go_forward(args)), act),
      tool('reload', DESCRIPTIONS.reload, {}, async (args) => asContent(await handlers.reload(args)), act),
      tool('screenshot', DESCRIPTIONS.screenshot, {}, async (args) => asContent(await handlers.screenshot(args)), read),
      tool('read_page', DESCRIPTIONS.read_page, {}, async (args) => asContent(await handlers.read_page(args)), read),
      tool('click', DESCRIPTIONS.click, { x: z.number(), y: z.number() }, async (args) => asContent(await handlers.click(args)), act),
      tool('type', DESCRIPTIONS.type, { text: z.string() }, async (args) => asContent(await handlers.type(args)), act),
      tool('press_key', DESCRIPTIONS.press_key, { key: z.string() }, async (args) => asContent(await handlers.press_key(args)), act),
      tool('scroll', DESCRIPTIONS.scroll, { dy: z.number(), dx: z.number().optional() }, async (args) => asContent(await handlers.scroll(args)), act),
      tool('run_javascript', DESCRIPTIONS.run_javascript, { code: z.string() }, async (args) => asContent(await handlers.run_javascript(args)), act),
      tool('read_console', DESCRIPTIONS.read_console, {}, async (args) => asContent(await handlers.read_console(args)), read)
    ]
  })
  handlersByConfig.set(config, handlers)
  return config
}

/** The handlers of a server built by `browserServer`, for the dev fake SDK and tests. */
export function browserHandlersOf(config: unknown): BrowserHandlers | undefined {
  return typeof config === 'object' && config !== null ? handlersByConfig.get(config) : undefined
}

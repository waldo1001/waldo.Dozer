import { describe, expect, it } from 'vitest'
import { BROWSER_ACTION_TOOLS, BROWSER_READ_TOOLS, BROWSER_SERVER } from '../src/shared/browser'
import { browserHandlersOf, browserInstructions, browserServer, registeredBrowserTools } from '../src/main/browser/server'
import { createBrowserKit } from './fakes/fakeBrowserHost'

// Slice 112a, B4.7 and B5.5: the instructions word for word, the twelve handlers, and when the tab is revealed.

const FRAMES =
  " read_page numbers the elements of the page and of its frames: click, type and scroll take such a number and bring the element into view themselves. After an action that redraws the page, use wait_for instead of repeated screenshots."
const SESSION =
  "This session has its own browser inside Dozer, with up to 8 tabs: each page is 1280 CSS px wide; its height follows the user's panel or window (400 to 1600), with the website logins of this profile. Your tools work in one tab at a time: list_tabs shows the tabs, switch_tab, new_tab and close_tab change them, and a link you click that opens a new tab moves you into it. The user sees the tab you work in in the Browser tab of the right panel and can click and type in it too. When a site needs a login or MFA, ask the user to do it there. Coordinates are CSS pixels of the page; call read_page or screenshot before you click." + FRAMES
const CHAT =
  "This chat has its own browser inside Dozer, with up to 8 tabs: each page is 1280 CSS px wide; its height follows the user's panel or window (400 to 1600), with the website logins kept for the chats of this account. Your tools work in one tab at a time: list_tabs shows the tabs, switch_tab, new_tab and close_tab change them, and a link you click that opens a new tab moves you into it. The user sees the tab you work in in the Browser tab of the right panel and can click and type in it too. When a site needs a login or MFA, ask the user to do it there. Coordinates are CSS pixels of the page; call read_page or screenshot before you click." + FRAMES + " Downloads are not available in a chat."
const CHROME = " The mcp__claude-in-chrome__* tools drive the user's own Chrome instead; use them only when the user asks for Chrome."

describe('browserInstructions (T29)', () => {
  it('a session and a chat get their own word-for-word paragraph', () => {
    expect(browserInstructions({ chat: false, chrome: false })).toBe(SESSION)
    expect(browserInstructions({ chat: true, chrome: false })).toBe(CHAT)
  })
  it('with Claude in Chrome on, each ends with the Chrome sentence', () => {
    expect(browserInstructions({ chat: false, chrome: true })).toBe(SESSION + CHROME)
    expect(browserInstructions({ chat: true, chrome: true })).toBe(CHAT + CHROME)
  })
})

describe('T1 (slice 143): the order of the sentences', () => {
  it('a chat with Chrome on: click sentence, frames sentence, downloads sentence, Chrome sentence, in this order', () => {
    const text = browserInstructions({ chat: true, chrome: true })
    const marks = ['before you click.', ' read_page numbers the elements', ' Downloads are not available in a chat.', ' The mcp__claude-in-chrome__*']
    const at = marks.map((m) => text.indexOf(m))
    expect(at.every((i) => i >= 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
  })
})

describe('T8: the size in the instructions', () => {
  it('names the 1280 CSS px width and not 1280x800', () => {
    for (const chat of [false, true]) {
      const text = browserInstructions({ chat, chrome: false })
      expect(text).toContain('each page is 1280 CSS px wide')
      expect(text).not.toContain('1280x800')
    }
  })
})

describe('browserServer (T30)', () => {
  it('is named dozer-browser and has the eighteen handlers and registers eighteen tools', () => {
    const { pages } = createBrowserKit()
    const config = browserServer(pages, 's1', { chat: false, chrome: false })
    expect(config.name).toBe(BROWSER_SERVER)
    expect(Object.keys(browserHandlersOf(config)!).sort()).toEqual([...BROWSER_READ_TOOLS, ...BROWSER_ACTION_TOOLS].sort())
    expect(Object.keys(browserHandlersOf(config)!)).toHaveLength(18)
    expect(registeredBrowserTools('read')).toEqual(['screenshot', 'read_page', 'read_console', 'wait_for', 'read_table', 'list_tabs', 'switch_tab'])
    expect(registeredBrowserTools('action')).toEqual(['navigate', 'go_back', 'go_forward', 'reload', 'click', 'type', 'press_key', 'scroll', 'run_javascript', 'new_tab', 'close_tab'])
    expect(browserHandlersOf(config)).toBeDefined()
    expect(browserHandlersOf({})).toBeUndefined()
    expect(browserHandlersOf(undefined)).toBeUndefined()
    expect(browserHandlersOf('x')).toBeUndefined()
  })

  it('the first call while the session is in view reveals the tab, the second does not', async () => {
    const { pages, activity } = createBrowserKit({ viewed: () => true })
    const handlers = browserHandlersOf(browserServer(pages, 's1', { chat: false, chrome: false }))!
    await handlers.read_console({})
    await handlers.read_console({})
    expect(activity()).toEqual([
      { sessionId: 's1', reveal: true },
      { sessionId: 's1', reveal: false }
    ])
  })

  it('a first call while not in view reveals nothing; the next call in view does', async () => {
    let viewed = false
    const { pages, activity } = createBrowserKit({ viewed: () => viewed })
    const handlers = browserHandlersOf(browserServer(pages, 's1', { chat: false, chrome: false }))!
    await handlers.read_console({})
    viewed = true
    await handlers.read_console({})
    await handlers.read_console({})
    expect(activity().map((a) => a.reveal)).toEqual([false, true, false])
  })

  it('a failed call counts too, and each server (one per launch) starts with revealed = false', async () => {
    const { pages, activity } = createBrowserKit({ viewed: () => true })
    const first = browserHandlersOf(browserServer(pages, 'nobody', { chat: false, chrome: false }))!
    await first.navigate({ url: 'ftp://x' })
    const second = browserHandlersOf(browserServer(pages, 'nobody', { chat: false, chrome: false }))!
    await second.navigate({ url: 'ftp://x' })
    expect(activity().map((a) => a.reveal)).toEqual([true, true])
  })

  it('a handler never throws, whatever the input', async () => {
    const { pages } = createBrowserKit()
    const handlers = browserHandlersOf(browserServer(pages, 's1', { chat: false, chrome: false }))!
    for (const name of Object.keys(handlers) as Array<keyof typeof handlers>) {
      const result = await handlers[name](null)
      expect(typeof result.text).toBe('string')
    }
  })
})

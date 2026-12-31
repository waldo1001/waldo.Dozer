import { z } from 'zod'
import { TAB_LIMIT, TAB_LIMIT_TEXT, TAB_LIMIT_TOOL_TEXT, openableUrl, tabLabel } from '../../../shared/browser'
import type { BrowserTabInfo } from '../../../shared/contracts'
import { loadOutcome } from './load'
import { fail, message, type BrowserResult, type SessionTool, type ToolContext } from './types'

/** Slice 254c (C3): Claude's tools for the tabs of its session. None takes the turn of the jar, except the load of `new_tab`. */

const NO_TABS = 'No tabs yet. navigate or new_tab opens one.'

const tabsOf = ({ pages, sessionId }: ToolContext): BrowserTabInfo[] => pages.state(sessionId).tabs ?? []
const address = (tab: BrowserTabInfo): string => (tab.url === '' ? 'about:blank' : tab.url)
const describe = (tab: BrowserTabInfo): string => `${tabLabel(tab)} - ${address(tab)}`
const noTab = (given: unknown): BrowserResult => fail(`There is no tab ${typeof given === 'number' ? given : '?'}. list_tabs shows the tabs.`)
const tabNumber = z.number().int().min(1)

export const listTabs: SessionTool = {
  name: 'list_tabs',
  kind: 'read',
  description: "List the tabs of this session's browser: number, title and address, and which one you are working in.",
  schema: {},
  async session(_input, ctx) {
    const tabs = tabsOf(ctx)
    if (tabs.length === 0) return { text: NO_TABS }
    const lines = tabs.map((t) => `${t.id}. ${describe(t)}${t.claude ? ' (you are here)' : t.shown ? ' (the user is looking at this one)' : ''}`)
    return { text: `Tabs (${tabs.length} of ${TAB_LIMIT}):\n${lines.join('\n')}` }
  }
}

export const switchTab: SessionTool = {
  name: 'switch_tab',
  kind: 'read',
  description: "Work in another tab of this session's browser; the user's Browser tab shows it too. tab: the number from list_tabs.",
  schema: { tab: tabNumber },
  async session(input, ctx) {
    const id = input['tab']
    if (!tabNumber.safeParse(id).success || !tabsOf(ctx).some((t) => t.id === id)) return noTab(id)
    ctx.pages.selectTab(ctx.sessionId, id as number, 'claude')
    const tab = tabsOf(ctx).find((t) => t.id === id)!
    return { text: `Now in tab ${tab.id}: ${describe(tab)}` }
  }
}

export const newTab: SessionTool = {
  name: 'new_tab',
  kind: 'action',
  description:
    "Open a new tab in this session's browser and work in it. url: an http or https address to open there (optional; without it the tab is empty). A session has at most 8 tabs.",
  schema: { url: z.string().optional() },
  async session(input, ctx) {
    const given = input['url']
    const url = typeof given === 'string' ? openableUrl(given) : null
    if (given !== undefined && url === null) return fail('Only http and https addresses can be opened.')
    let page
    try {
      page = await ctx.pages.openTab(ctx.sessionId, 'claude')
    } catch (error) {
      return fail(message(error) === TAB_LIMIT_TEXT ? TAB_LIMIT_TOOL_TEXT : message(error))
    }
    const opened = `Opened tab ${page.tabId}.`
    if (url === null) return { text: opened }
    try {
      const outcome = await ctx.pages.act(page, async () => loadOutcome(page, await page.load(() => void page.view.load(url), url)))
      return { ...outcome.result, text: `${opened}\n${outcome.result.text}` }
    } catch (error) {
      return fail(`${opened}\n${message(error)}`)
    }
  }
}

export const closeTab: SessionTool = {
  name: 'close_tab',
  kind: 'action',
  description: "Close a tab of this session's browser; what is not saved on it is lost. tab: the number from list_tabs (optional; without it the tab you are working in).",
  schema: { tab: tabNumber.optional() },
  async session(input, ctx) {
    const tabs = tabsOf(ctx)
    if (tabs.length === 0) return fail(NO_TABS)
    const id = input['tab'] ?? ctx.pages.claudeTabId(ctx.sessionId)
    const closing = tabs.find((t) => t.id === id)
    if (!closing) return noTab(id)
    ctx.pages.closeTab(ctx.sessionId, closing.id, 'claude')
    const closed = `Closed tab ${closing.id}.`
    const now = tabsOf(ctx).find((t) => t.claude)
    if (!now) return { text: `${closed} No tabs are left.` }
    return { text: closing.claude ? `${closed} Now in tab ${now.id}: ${describe(now)}` : closed }
  }
}

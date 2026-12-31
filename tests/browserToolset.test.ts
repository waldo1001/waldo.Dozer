import { afterEach, describe, expect, it, vi } from 'vitest'
import { BROWSER_ACTION_TOOLS, BROWSER_READ_TOOLS } from '../src/shared/browser'
import { BROWSER_TOOL_LIST, browserTools } from '../src/main/browser/toolset/index'
import { loadOutcome } from '../src/main/browser/toolset/load'
import { withEffects } from '../src/main/browser/toolset/effects'
import { createBrowserKit } from './fakes/fakeBrowserHost'
import { setup } from './fakes/browserToolKit'

// Slice 112a B4 and 112b B10.4, moved in slice 138 (B6), and the new tests of the toolset (T1 to T4).

vi.mock('../src/main/browser/toolset/effects', () => ({
  withEffects: vi.fn(async (_page: unknown, _input: unknown, action: () => Promise<unknown>) => action())
}))

afterEach(() => vi.useRealTimers())

// Slice 138 T1: the descriptions of the twelve tools, copied from `DESCRIPTIONS` in `src/main/browser/server.ts` at dd2ae2c.
const DESCRIPTIONS: Record<string, string> = {
  navigate:
    'Open an http or https address in the browser of this session and wait until it has loaded. An address without a scheme gets https://. waitFor: text that must be on the page before the answer comes (at most 10 s). leave: true leaves a page that asks to stay (what is not saved on it is lost).',
  go_back: 'Go back one page in the history of the browser. leave: true leaves a page that asks to stay (what is not saved on it is lost).',
  go_forward: 'Go forward one page in the history of the browser. leave: true leaves a page that asks to stay (what is not saved on it is lost).',
  reload: 'Reload the page. leave: true leaves a page that asks to stay (what is not saved on it is lost).',
  screenshot: 'Take a screenshot of the page: a PNG 1280 px wide, as high as the page.',
  read_page:
    'Read the page and its frames: address, title, whether it asks for a sign-in, open dialogs, the fields the page marks invalid, visible text, numbered links, buttons and fields with their state, value and coordinates, and numbered grids.',
  click: 'Click an element by its number from the last read_page (it is brought into view first), or a point of the page in CSS pixels from its top left (x 0 to 1279, y 0 to the page height minus 1).',
  type: 'Type text into the field that has the focus, or into the element with this number from the last read_page (it is clicked first).',
  press_key: 'Press one key: Enter, Tab, Escape, Backspace, Delete, an arrow, Home, End, PageUp, PageDown or Space.',
  scroll: 'Turn the mouse wheel by dy pixels (down is positive), and dx sideways, over an element by its number, over a point (x, y), or over the middle of the page. The answer names what scrolled and where it is now.',
  run_javascript:
    'Run JavaScript in the page, or in the frame with this number from the last read_page, and return the value of its last expression as JSON. A promise is awaited. Works like the DevTools console: await is allowed and names can be declared again.',
  read_console: 'Read the last console messages of the page.',
  wait_for: 'Wait until a text is on the page (text) or no longer on it (gone), in the page and its frames. timeoutMs is 10,000 by default, at most 30,000.',
  read_table:
    'Read a grid from the last read_page by its number: every column, also the ones scrolled out of view, one line per row with tabs between the cells. columns: only these column names.',
  list_tabs: 'List the tabs of this session\'s browser: number, title and address, and which one you are working in.',
  switch_tab: 'Work in another tab of this session\'s browser; the user\'s Browser tab shows it too. tab: the number from list_tabs.',
  new_tab: 'Open a new tab in this session\'s browser and work in it. url: an http or https address to open there (optional; without it the tab is empty). A session has at most 8 tabs.',
  close_tab: 'Close a tab of this session\'s browser; what is not saved on it is lost. tab: the number from list_tabs (optional; without it the tab you are working in).'
}

describe('the tool list (T1)', () => {
  it('T1: the eighteen tools in order, with their description, kind, effects and queue flags', () => {
    expect(BROWSER_TOOL_LIST.map((t) => t.name)).toEqual(['navigate', 'go_back', 'go_forward', 'reload', 'screenshot', 'read_page', 'click', 'type', 'press_key', 'scroll', 'run_javascript', 'read_console', 'wait_for', 'read_table', 'list_tabs', 'switch_tab', 'new_tab', 'close_tab'])
    for (const t of BROWSER_TOOL_LIST) expect(t.description).toBe(DESCRIPTIONS[t.name])
    expect(BROWSER_TOOL_LIST.filter((t) => t.kind === 'read').map((t) => t.name)).toEqual(['screenshot', 'read_page', 'read_console', 'wait_for', 'read_table', 'list_tabs', 'switch_tab'])
    expect(BROWSER_TOOL_LIST.filter((t) => t.effects === true).map((t) => t.name)).toEqual(['click', 'type', 'press_key'])
    expect(BROWSER_TOOL_LIST.filter((t) => t.queued === false).map((t) => t.name)).toEqual(['read_console', 'wait_for'])
    expect(BROWSER_TOOL_LIST.filter((t) => 'session' in t).map((t) => t.name)).toEqual(['list_tabs', 'switch_tab', 'new_tab', 'close_tab'])
  })
})

describe('the handlers (T2, T3)', () => {
  it('T2: all eighteen names have a handler', async () => {
    const { tools } = await setup()
    expect(Object.keys(tools).sort()).toEqual([...BROWSER_READ_TOOLS, ...BROWSER_ACTION_TOOLS].sort())
    expect(Object.keys(tools)).toHaveLength(18)
  })

  it('T3: click goes through withEffects with its input, scroll does not', async () => {
    const { tools } = await setup()
    vi.mocked(withEffects).mockClear()
    await tools.click({ x: 5, y: 5 })
    expect(vi.mocked(withEffects)).toHaveBeenCalledTimes(1)
    expect(vi.mocked(withEffects).mock.calls[0]![1]).toEqual({ x: 5, y: 5 })
    await tools.scroll({ dy: 1 })
    expect(vi.mocked(withEffects)).toHaveBeenCalledTimes(1)
  })
})

describe('loadOutcome (T4)', () => {
  it('T4: loaded, failed and timeout', async () => {
    const { pages } = await setup()
    const page = await pages.ensure('s1')
    expect(await loadOutcome(page, { kind: 'loaded', url: 'https://a/', title: 'A' })).toEqual({ result: { text: 'Opened https://a/\nTitle: A' }, loaded: true, signIn: false })
    const failed = await loadOutcome(page, { kind: 'failed', url: 'https://a/', description: 'ERR_X' })
    expect(failed).toEqual({ result: { text: 'Could not open https://a/: ERR_X', isError: true }, loaded: false, signIn: false })
    const timeout = await loadOutcome(page, { kind: 'timeout', url: 'https://a/' })
    expect(timeout).toEqual({ result: { text: 'Still loading after 30 s: https://a/' }, loaded: false, signIn: false })
  })
})

describe('a session without a browser', () => {
  it('every tool answers the refusal as an error and throws nothing', async () => {
    const { pages } = createBrowserKit()
    const tools = browserTools(pages, 'nobody')
    // 138: the two names without a tool yet (wait_for, read_table) answer 'This tool is not available yet.' without asking for a page (T2).
    // 254c: the four tab tools ask for no page first; only new_tab would make one, so it is the one that refuses.
    for (const t of BROWSER_TOOL_LIST.filter((t) => !('session' in t) || t.name === 'new_tab')) {
      expect(await tools[t.name as keyof typeof tools]({})).toEqual({ text: 'The browser is not available for this session.', isError: true })
    }
    expect(await tools.list_tabs({})).toEqual({ text: 'No tabs yet. navigate or new_tab opens one.' })
    expect(await tools.switch_tab({ tab: 1 })).toEqual({ text: 'There is no tab 1. list_tabs shows the tabs.', isError: true })
    expect(await tools.close_tab({})).toEqual({ text: 'No tabs yet. navigate or new_tab opens one.', isError: true })
    expect(Object.keys(tools)).toHaveLength(18)
  })
})

describe('notes (B4.1)', () => {
  it('are added to the result as "Note: ..." once and then forgotten', async () => {
    const { pages, tools } = await setup()
    const page = await pages.ensure('s1')
    page.notes.push('first', 'second')
    expect((await tools.read_console({})).text).toBe('No console messages.\n\nNote: first\n\nNote: second')
    expect((await tools.read_console({})).text).toBe('No console messages.')
  })
  it('also follow an error result', async () => {
    const { pages, tools } = await setup()
    const page = await pages.ensure('s1')
    page.notes.push('n')
    expect(await tools.navigate({ url: 'ftp://x' })).toEqual({ text: 'Only http and https addresses can be opened.\n\nNote: n', isError: true })
  })
})

// Slice 112b, B10.4 (decisions 1293-1297): every tool but read_console goes through `act`.

const FRAMES = 'new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))'
const BUSY = 'The browser is busy with another session on this profile. Try again.'

async function twoPagesOfOneJar() {
  const kit = createBrowserKit()
  const a = await kit.viewOf('s1')
  const b = await kit.viewOf('s3')
  a.navigate('https://a.example/')
  b.navigate('https://a.example/')
  const toolsB = browserTools(kit.pages, 's3')
  return { ...kit, a, b, toolsB }
}

describe('shared zoom and the queue in the tools (T55, T56)', () => {
  it('T55: a click puts its own zoom back first, then waits two frames, then runs its own frames and the three mouse events', async () => {
    const { pages, b, toolsB } = await twoPagesOfOneJar()
    expect(pages.setBounds('s1', 'panel', { x: 10, y: 50, width: 640, height: 900 })).toBe('shown')
    expect(b.zoom()).toBe(0.5)
    const start = b.log.length
    const start2 = b.sent.length
    expect(await toolsB.click({ x: 5, y: 5 })).toEqual({ text: 'Clicked at (5, 5).' })
    expect(b.log.slice(start, start + 2)).toEqual(['place parking 1280x800 zoom 1', 'Runtime.evaluate'])
    const sent = b.sent.slice(start2)
    expect(sent.map((s) => s.method)).toEqual(['Runtime.evaluate', 'Runtime.evaluate', 'Input.dispatchMouseEvent', 'Input.dispatchMouseEvent', 'Input.dispatchMouseEvent'])
    expect(sent[0]!.params).toMatchObject({ expression: FRAMES, awaitPromise: true })
    expect(sent[1]!.params).toMatchObject({ expression: FRAMES, awaitPromise: true })
  })

  it('T55: read_console answers at once while an action of its jar is held, and sends no place', async () => {
    const { pages, b, toolsB } = await twoPagesOfOneJar()
    const pageA = await pages.ensure('s1')
    let release!: () => void
    const held = pages.act(pageA, () => new Promise<void>((resolve) => (release = resolve)))
    const placed = b.placements.length
    const sent = b.sent.length
    expect(await toolsB.read_console({})).toEqual({ text: 'No console messages.' })
    expect(b.placements).toHaveLength(placed)
    expect(b.sent).toHaveLength(sent)
    release()
    await held
  })

  it('T56: a tool that waited 20,000 ms for its jar is a busy error and loads nothing', async () => {
    vi.useFakeTimers()
    const { pages, b, toolsB } = await twoPagesOfOneJar()
    const pageA = await pages.ensure('s1')
    const never = new Promise<void>(() => undefined)
    void pages.act(pageA, () => never)
    const pending = toolsB.navigate({ url: 'https://b.example/' })
    await vi.advanceTimersByTimeAsync(20_000)
    expect(await pending).toEqual({ text: BUSY, isError: true })
    expect(b.loads).toEqual(['about:blank'])
  })
})

import { describe, expect, it } from 'vitest'
import { browserTools } from '../src/main/browser/toolset/index'
import { TAB_LIMIT_TOOL_TEXT } from '../src/shared/browser'
import { createBrowserKit, type FakeView } from './fakes/fakeBrowserHost'

// Slice 254c (C3): Claude's four tab tools. Nothing here loads a page.

const NO_TABS = 'No tabs yet. navigate or new_tab opens one.'
const ONE = 'Moore You - https://client.example.be/x'
const TWO = 'my.example.com - https://my.example.com/'

function setup() {
  const kit = createBrowserKit()
  return { ...kit, tools: browserTools(kit.pages, 's1') }
}

/** Tab 1 (`Moore You`, Claude's) and tab 2 (no title, shown). */
async function two() {
  const kit = setup()
  const first = (await kit.viewOf('s1')) as FakeView
  first.navigate('https://client.example.be/x')
  first.currentTitle = 'Moore You'
  const second = (await kit.pages.openTab('s1', 'user')).view as FakeView
  second.navigate('https://my.example.com/')
  return { ...kit, first, second }
}

const markers = (kit: ReturnType<typeof setup>) => [kit.pages.claudeTabId('s1'), kit.pages.shownTabId('s1')]

describe('list_tabs (T50, T51)', () => {
  it('T50: says there are none and makes no view', async () => {
    const kit = setup()
    expect(await kit.tools.list_tabs({})).toEqual({ text: NO_TABS })
    expect(kit.host.views).toHaveLength(0)
  })

  it('T51: one line per tab with both markers', async () => {
    const kit = await two()
    expect(await kit.tools.list_tabs({})).toEqual({ text: `Tabs (2 of 8):\n1. ${ONE} (you are here)\n2. ${TWO} (the user is looking at this one)` })
    kit.pages.selectTab('s1', 1, 'user')
    expect((await kit.tools.list_tabs({})).text).toBe(`Tabs (2 of 8):\n1. ${ONE} (you are here)\n2. ${TWO}`)
    await kit.pages.openTab('s1', 'user')
    expect((await kit.tools.list_tabs({})).text).toContain('3. New tab - about:blank (the user is looking at this one)')
  })
})

describe('switch_tab (T52)', () => {
  it('T52: moves both markers without taking the jar’s turn', async () => {
    const kit = await two()
    const page = await kit.pages.ensure('s3')
    let release!: () => void
    const held = kit.pages.act(page, () => new Promise<void>((resolve) => (release = resolve)))
    expect(await kit.tools.switch_tab({ tab: 2 })).toEqual({ text: `Now in tab 2: ${TWO}` })
    expect(markers(kit)).toEqual([2, 2])
    release()
    await held
  })

  it('T52: an unknown or unreadable number is an error', async () => {
    const kit = await two()
    expect(await kit.tools.switch_tab({ tab: 5 })).toEqual({ text: 'There is no tab 5. list_tabs shows the tabs.', isError: true })
    for (const input of [{}, { tab: 'x' }]) expect(await kit.tools.switch_tab(input)).toEqual({ text: 'There is no tab ?. list_tabs shows the tabs.', isError: true })
    expect(markers(kit)).toEqual([1, 2])
  })
})

describe('new_tab (T53, T54)', () => {
  it('T53: an empty tab, a loaded one, a refused address and a failed load', async () => {
    const kit = setup()
    await kit.viewOf('s1')
    expect(await kit.tools.new_tab({})).toEqual({ text: 'Opened tab 2.' })
    expect(markers(kit)).toEqual([2, 2])
    expect((kit.host.views[1] as FakeView).loads).toEqual(['about:blank'])

    const opened = await kit.tools.new_tab({ url: 'a.example' })
    expect(opened.text.startsWith('Opened tab 3.\nOpened https://a.example/\nTitle: ')).toBe(true)
    expect(opened.isError).toBeUndefined()

    expect(await kit.tools.new_tab({ url: 'file:///etc/hosts' })).toEqual({ text: 'Only http and https addresses can be opened.', isError: true })
    expect(kit.pages.tabsOf('s1')).toHaveLength(3)

    kit.host.onViewMade = (view) => void (view.outcome = { kind: 'failed', code: -105, description: 'ERR_NAME_NOT_RESOLVED' })
    // The blank load of a starting tab fails quietly too; the load of the address is the one that answers.
    const failed = await kit.tools.new_tab({ url: 'b.example' })
    expect(failed).toEqual({ text: 'Opened tab 4.\nCould not open https://b.example/: ERR_NAME_NOT_RESOLVED', isError: true })
    expect(kit.pages.tabsOf('s1')).toHaveLength(4)
  })

  it('T54: the first tab of a session, and the limit', async () => {
    const kit = setup()
    expect(await kit.tools.new_tab({})).toEqual({ text: 'Opened tab 1.' })
    expect(kit.host.views).toHaveLength(1)
    for (let i = 0; i < 7; i += 1) await kit.tools.new_tab({})
    expect(await kit.tools.new_tab({})).toEqual({ text: TAB_LIMIT_TOOL_TEXT, isError: true })
    expect(kit.host.views).toHaveLength(8)
  })
})

describe('close_tab (T55)', () => {
  it('T55: its own tab, another tab, the last tab, none and an unknown one', async () => {
    const kit = await two()
    kit.pages.selectTab('s1', 2, 'claude')
    expect(await kit.tools.close_tab({})).toEqual({ text: `Closed tab 2. Now in tab 1: ${ONE}` })
    await kit.pages.openTab('s1', 'claude')
    kit.pages.selectTab('s1', 3, 'claude')
    expect(await kit.tools.close_tab({ tab: 1 })).toEqual({ text: 'Closed tab 1.' })
    expect(await kit.tools.close_tab({ tab: 9 })).toEqual({ text: 'There is no tab 9. list_tabs shows the tabs.', isError: true })
    expect(await kit.tools.close_tab({})).toEqual({ text: 'Closed tab 3. No tabs are left.' })
    expect(await kit.tools.close_tab({})).toEqual({ text: NO_TABS, isError: true })
  })
})

describe('notes and the other tools (T56, T57)', () => {
  it('T56: a note reaches a session tool once', async () => {
    const kit = await two()
    ;(await kit.pages.ensure('s1')).note('hello')
    expect((await kit.tools.list_tabs({})).text.endsWith('\n\nNote: hello')).toBe(true)
    expect((await kit.tools.list_tabs({})).text).not.toContain('Note:')
  })

  it('T57: a page tool follows Claude’s tab', async () => {
    const kit = await two()
    await kit.tools.switch_tab({ tab: 2 })
    const loads = kit.first.loads.length
    await kit.tools.navigate({ url: 'b.example' })
    expect(kit.second.loads.at(-1)).toBe('https://b.example/')
    expect(kit.first.loads).toHaveLength(loads)
  })
})

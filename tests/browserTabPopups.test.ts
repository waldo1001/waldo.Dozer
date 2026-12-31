import { afterEach, describe, expect, it, vi } from 'vitest'
import { CLAUDE_TAB_WINDOW_MS, tabOpenedNote } from '../src/main/browser/pages'
import { TAB_LIMIT_NOTE } from '../src/shared/browser'
import { createBrowserKit, FakeDownload, type FakeView } from './fakes/fakeBrowserHost'

// Slice 254c (C2): a page that asks for a new tab, closes itself or only starts a download. Nothing here loads a page.

const DOWNLOADS = { s1: '/tmp/dozer-browser-test-never-made/downloads' }
const noFs = { exists: () => false, mkdir: () => undefined, removeDir: () => undefined }
const NOTE_2 = 'A new tab opened: tab 2, https://a.example/x. You are working in it now.'
const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

afterEach(() => void vi.useRealTimers())

type Kit = ReturnType<typeof createBrowserKit>
const flags = (kit: Kit) => kit.pages.state('s1').tabs!.map((t) => ({ id: t.id, shown: t.shown, claude: t.claude }))

/** Tab 1 of `s1` and its view. */
async function one(over: Parameters<typeof createBrowserKit>[0] = {}) {
  const kit = createBrowserKit(over)
  const page = await kit.pages.ensure('s1')
  return { ...kit, page, view: page.view as FakeView }
}

/** Opens a tab from tab 1 inside a tool action of Claude, as its click would. */
const byClaude = (kit: Awaited<ReturnType<typeof one>>, url = 'https://a.example/x') => kit.pages.act(kit.page, async () => kit.view.openTab(url))

describe('what a page may open (T40)', () => {
  it('T40: http, https and an empty page; every other address changes nothing', async () => {
    const kit = await one()
    expect(kit.view.askTab('https://a.example/x')).toBe(true)
    expect(kit.view.askTab('')).toBe(true)
    expect(kit.view.askTab('about:blank')).toBe(true)
    const before = kit.pages.state('s1')
    for (const url of ['file:///etc/hosts', 'javascript:alert(1)', 'data:text/html,x']) expect(kit.view.askTab(url)).toBe(false)
    expect(kit.pages.state('s1')).toEqual(before)
    expect(kit.host.views).toHaveLength(1)
  })
})

describe('whose tab it is (T41 to T43)', () => {
  it('T41: a tab from the user’s click is shown, Claude stays, no note, no about:blank load', async () => {
    const kit = await one()
    const view = kit.view.openTab('https://a.example/x')!
    await settle()
    expect(flags(kit)).toEqual([
      { id: 1, shown: false, claude: true },
      { id: 2, shown: true, claude: false }
    ])
    expect(kit.pages.shown('s1')!.openerId).toBe(1)
    expect(kit.page.takeNotes()).toEqual([])
    expect(view.sent.slice(0, 3).map((s) => s.method)).toEqual(['Runtime.enable', 'Page.enable', 'Emulation.setFocusEmulationEnabled'])
    expect(view.sent[2]!.params).toEqual({ enabled: true })
    expect(view.loads).toEqual([])
  })

  it('T42: a tab opened during a tool action on the opener is Claude’s, with the note', async () => {
    const kit = await one()
    await byClaude(kit)
    expect(flags(kit)).toEqual([
      { id: 1, shown: false, claude: false },
      { id: 2, shown: true, claude: true }
    ])
    expect(kit.page.takeNotes()).toEqual([NOTE_2])
  })

  it('T43: within 2 s after an action it is Claude’s, later it is the user’s', async () => {
    expect(CLAUDE_TAB_WINDOW_MS).toBe(2000)
    for (const [after, claude] of [[2000, true], [2001, false]] as const) {
      let now = 10_000
      const kit = await one({ now: () => now })
      await kit.pages.act(kit.page, async () => undefined)
      now += after
      kit.view.openTab('https://a.example/x')
      expect(kit.pages.claudeTabId('s1')).toBe(claude ? 2 : 1)
      expect(kit.pages.shownTabId('s1')).toBe(2)
    }
  })

  it('a tab is the user’s when the running action is on another tab of the jar', async () => {
    const kit = await one()
    const other = await kit.pages.ensure('s3')
    await kit.pages.act(other, async () => kit.view.openTab('https://a.example/x'))
    expect(kit.pages.claudeTabId('s1')).toBe(1)
  })
})

describe('the limit (T44)', () => {
  it('T44: a ninth tab is refused with the bar; a note only when Claude’s click asked', async () => {
    vi.useFakeTimers()
    const kit = await one()
    for (let i = 0; i < 7; i += 1) await kit.pages.openTab('s1', 'user')
    kit.pages.selectTab('s1', 1, 'user')
    const loads = [...kit.view.loads]
    expect(kit.view.askTab('https://a.example/')).toBe(false)
    expect(kit.view.openTab('https://a.example/')).toBeNull()
    expect(kit.pages.state('s1').tabLimitHint).toBe(true)
    expect(kit.host.views).toHaveLength(8)
    expect(kit.view.loads).toEqual(loads)
    expect(kit.page.takeNotes()).toEqual([])
    await kit.pages.act(kit.page, async () => kit.view.askTab('https://a.example/'))
    expect(kit.page.takeNotes()).toEqual([TAB_LIMIT_NOTE])
  })

  it('a page that keeps asking is told of once while the note waits, and again after it was read', async () => {
    const kit = await one()
    for (let i = 0; i < 7; i += 1) await kit.pages.openTab('s1', 'user')
    const ask = () => kit.pages.act(kit.page, async () => [kit.view.askTab('https://a.example/'), kit.view.askTab('https://a.example/')])
    await ask()
    await ask()
    expect(kit.page.takeNotes()).toEqual([TAB_LIMIT_NOTE])
    await ask()
    expect(kit.page.takeNotes()).toEqual([TAB_LIMIT_NOTE])
  })
})

describe('closing (T45, T46)', () => {
  it('T45: a tab that closes itself gives the place back to its opener', async () => {
    const kit = await one()
    const popup = (await byClaude(kit))!
    popup.close()
    expect(flags(kit)).toEqual([{ id: 1, shown: true, claude: true }])
    expect(kit.page.takeNotes()).toEqual([NOTE_2, 'Tab 2 was closed. You are now in tab 1: about:blank.'])
  })

  it('T45: a closed event of a tab that is already gone does nothing', async () => {
    const kit = await one()
    const popup = kit.view.openTab('https://a.example/x')!
    kit.pages.closeTab('s1', 2, 'user')
    const before = kit.pages.state('s1')
    popup.fire('closed')
    expect(kit.pages.state('s1')).toEqual(before)
  })

  it('T46: a tab stays when its opener closes', async () => {
    const kit = await one()
    const popup = kit.view.openTab('https://a.example/x')!
    kit.pages.closeTab('s1', 1, 'user')
    expect(flags(kit)).toEqual([{ id: 2, shown: true, claude: true }])
    expect(popup.closed).toBe(false)
  })

  it('a page of a closed session cannot open a tab, and an adopted view that arrives late is closed', async () => {
    const kit = await one()
    kit.pages.close('s1')
    expect(kit.view.askTab('https://a.example/')).toBe(false)
    const late = (await (await one()).view.openTab('https://a.example/'))!
    kit.view.fire('tab-opened', late, 'https://a.example/')
    // Not inside the event: the real one is the window open handler of the contents.
    expect(late.closed).toBe(false)
    await settle()
    expect(late.closed).toBe(true)
    expect(kit.pages.tabsOf('s1')).toEqual([])
  })
})

describe('a tab that only downloads (T47)', () => {
  const download = async (kit: Awaited<ReturnType<typeof one>>, view: FakeView) => {
    view.onDownload(new FakeDownload(), view)
    await settle()
  }

  it('T47: it closes by itself; the download waits; the note of the close comes after the download’s', async () => {
    const kit = await one({ downloadDirs: DOWNLOADS, fs: noFs })
    const popup = (await byClaude(kit, 'about:blank'))!
    await download(kit, popup)
    expect(popup.closed).toBe(true)
    expect(kit.pages.state('s1').downloads).toHaveLength(1)
    expect(kit.pages.shownTabId('s1')).toBe(1)
    expect(kit.page.takeNotes()).toEqual([
      'A new tab opened: tab 2, about:blank. You are working in it now.',
      'A download of report.bin is waiting for the user in the Browser tab.',
      'Tab 2 was closed. You are now in tab 1: about:blank.'
    ])
  })

  it('T47: a tab that shows a page stays, and so does a first tab that is empty', async () => {
    const kit = await one({ downloadDirs: DOWNLOADS, fs: noFs })
    const popup = kit.view.openTab('https://a.example/')!
    popup.currentUrl = 'https://a.example/'
    await download(kit, popup)
    await download(kit, kit.view)
    expect(popup.closed).toBe(false)
    expect(kit.view.closed).toBe(false)
  })

  it('a download that is refused in a chat closes its empty tab too', async () => {
    const kit = createBrowserKit()
    const page = await kit.pages.ensure('chat')
    const popup = (page.view as FakeView).openTab('about:blank')!
    popup.onDownload(new FakeDownload(), popup)
    await settle()
    expect(popup.closed).toBe(true)
  })
})

describe('start-up (T48, T49)', () => {
  it('T48: a start-up call that fails closes the tab again and the opener is shown', async () => {
    const kit = await one()
    kit.host.onViewMade = (view) =>
      view.answers.set('Page.enable', () => {
        throw new Error('no')
      })
    const popup = kit.view.openTab('https://a.example/x')!
    await settle()
    expect(popup.closed).toBe(true)
    expect(flags(kit)).toEqual([{ id: 1, shown: true, claude: true }])
  })

  it('T49: the note of an empty tab', () => {
    expect(tabOpenedNote(3, '')).toBe('A new tab opened: tab 3, about:blank. You are working in it now.')
  })

  it('a dark profile makes the new tab dark, and it is placed where the shown tab was', async () => {
    const kit = await one({ modeOf: () => 'dark' })
    kit.pages.setBounds('s1', 'panel', { x: 0, y: 0, width: 640, height: 500 })
    const popup = kit.view.openTab('https://a.example/x')!
    await settle()
    expect(popup.sentTo('Emulation.setAutoDarkModeOverride')).toHaveLength(1)
    expect(popup.placements.at(-1)!.window).toBe('main')
    expect(kit.view.placements.at(-1)!.window).toBe('parking')
  })
})

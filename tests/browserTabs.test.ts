import { afterEach, describe, expect, it, vi } from 'vitest'
import { CRASH_NOTE, tabClosedNote } from '../src/main/browser/pages'
import { createBrowserKit, FakeDownload, type FakeView } from './fakes/fakeBrowserHost'

// Slice 254a (A1 to A4): the tabs of a session in the main process. Nothing here loads a page.

const LIMIT = 'This session has 8 tabs, the most it can have. Close one first.'
const RECT = { x: 0, y: 0, width: 640, height: 500 }
const DOWNLOADS = { s1: '/tmp/dozer-browser-test-never-made/downloads' }
const noFs = { exists: () => false, mkdir: () => undefined, removeDir: () => undefined }

afterEach(() => void vi.useRealTimers())

const flags = (kit: ReturnType<typeof createBrowserKit>) => kit.pages.state('s1').tabs!.map((t) => ({ id: t.id, shown: t.shown, claude: t.claude }))
const shownId = (kit: ReturnType<typeof createBrowserKit>) => kit.pages.shown('s1')?.tabId
const claudeId = (kit: ReturnType<typeof createBrowserKit>) => kit.pages.peek('s1')?.tabId

/** `n` tabs; the last one is shown, tab 1 is Claude's. */
async function tabs(n: number, over: Parameters<typeof createBrowserKit>[0] = {}) {
  const kit = createBrowserKit(over)
  for (let i = 0; i < n; i += 1) await kit.pages.openTab('s1', 'user')
  return kit
}

describe('tabs of a session', () => {
  it('T1: ensure makes tab 1, shown and Claude’s', async () => {
    const { pages } = createBrowserKit()
    const page = await pages.ensure('s1')
    expect(pages.state('s1').tabs).toEqual([{ id: 1, title: '', url: '', loading: false, shown: true, claude: true }])
    expect(pages.peek('s1')).toBe(page)
    expect(pages.shown('s1')).toBe(page)
    expect(pages.tabsOf('s1')[0]).toBe(page)
    expect(page.tabId).toBe(1)
    expect(page.openerId).toBeNull()
  })

  it('T2: the first tab of waldo is Claude’s too; a second one is only shown', async () => {
    const kit = createBrowserKit()
    await kit.pages.openTab('s1', 'user')
    expect(flags(kit)).toEqual([{ id: 1, shown: true, claude: true }])
    await kit.pages.openTab('s1', 'user')
    expect(flags(kit)).toEqual([
      { id: 1, shown: false, claude: true },
      { id: 2, shown: true, claude: false }
    ])
    expect(claudeId(kit)).toBe(1)
  })

  it('T3: a tab Claude opens is shown and Claude’s, and ensure answers it', async () => {
    const kit = createBrowserKit()
    await kit.pages.ensure('s1')
    const second = await kit.pages.openTab('s1', 'claude')
    expect(flags(kit)).toEqual([
      { id: 1, shown: false, claude: false },
      { id: 2, shown: true, claude: true }
    ])
    expect(await kit.pages.ensure('s1')).toBe(second)
  })

  it('T4: the ninth tab is refused, also when two calls start together at seven', async () => {
    const kit = await tabs(8)
    await expect(kit.pages.openTab('s1', 'user')).rejects.toThrow(new Error(LIMIT))
    expect(kit.host.views).toHaveLength(8)

    const other = await tabs(7)
    const both = await Promise.allSettled([other.pages.openTab('s1', 'user'), other.pages.openTab('s1', 'user')])
    expect(both.map((r) => r.status)).toEqual(['fulfilled', 'rejected'])
    expect(other.host.views).toHaveLength(8)
  })

  it('T5: selecting moves the markers by who selects; an unknown tab throws; the selected tab publishes nothing', async () => {
    vi.useFakeTimers()
    const kit = await tabs(2)
    kit.pages.selectTab('s1', 2, 'claude')
    kit.pages.selectTab('s1', 1, 'user')
    expect([shownId(kit), claudeId(kit)]).toEqual([1, 2])
    kit.pages.selectTab('s1', 1, 'claude')
    expect([shownId(kit), claudeId(kit)]).toEqual([1, 1])
    expect(() => kit.pages.selectTab('s1', 9, 'user')).toThrow('Unknown tab.')
    await vi.advanceTimersByTimeAsync(500)
    const before = kit.states().length
    kit.pages.selectTab('s1', 1, 'user')
    kit.pages.selectTab('s1', 1, 'claude')
    await vi.advanceTimersByTimeAsync(500)
    expect(kit.states()).toHaveLength(before)
  })

  it('T6: a closed tab gives its place to the one on its right, else on its left; a number is never reused', async () => {
    const kit = createBrowserKit()
    await kit.pages.ensure('s1')
    await kit.pages.openTab('s1', 'claude')
    await kit.pages.openTab('s1', 'user')
    kit.pages.selectTab('s1', 2, 'user')
    expect([shownId(kit), claudeId(kit)]).toEqual([2, 2])
    const second = kit.viewsOf('s1')[1]!
    kit.pages.closeTab('s1', 2, 'user')
    expect([shownId(kit), claudeId(kit)]).toEqual([3, 3])
    expect(kit.pages.tabsOf('s1')[0]!.notes).toEqual(['Tab 2 was closed. You are now in tab 3: about:blank.'])
    expect(second.closed).toBe(true)
    kit.pages.closeTab('s1', 3, 'user')
    expect([shownId(kit), claudeId(kit)]).toEqual([1, 1])
    expect((await kit.pages.openTab('s1', 'user')).tabId).toBe(4)
  })

  it('T7: the opener wins over the neighbour', async () => {
    const kit = await tabs(3)
    kit.pages.tabsOf('s1')[2]!.openerId = 1
    expect(shownId(kit)).toBe(3)
    kit.pages.closeTab('s1', 3, 'page')
    expect(shownId(kit)).toBe(1)
  })

  it('T8: Claude closing its own tab gets no note; closing a tab with neither marker changes neither', async () => {
    const kit = createBrowserKit()
    await kit.pages.ensure('s1')
    await kit.pages.openTab('s1', 'claude')
    kit.pages.closeTab('s1', 2, 'claude')
    expect([shownId(kit), claudeId(kit)]).toEqual([1, 1])
    expect(kit.pages.tabsOf('s1')[0]!.notes).toEqual([])

    const other = await tabs(3)
    other.pages.closeTab('s1', 2, 'user')
    expect([shownId(other), claudeId(other)]).toEqual([3, 1])
    expect(other.pages.tabsOf('s1')[0]!.notes).toEqual([])
  })

  it('T9: after the last tab closes there is no page; the next one is tab 2 and carries the note', async () => {
    const kit = createBrowserKit()
    await kit.pages.ensure('s1')
    kit.pages.closeTab('s1', 1, 'user')
    expect(kit.pages.state('s1')).toMatchObject({ exists: false, tabs: [], url: '' })
    expect(kit.pages.peek('s1')).toBeUndefined()
    expect(kit.pages.shown('s1')).toBeUndefined()
    const next = await kit.pages.ensure('s1')
    expect(next.tabId).toBe(2)
    expect(next.takeNotes()).toEqual(['Tab 1 was closed. No tabs are left.'])
    expect(next.takeNotes()).toEqual([])
  })

  it('T10: a crash of the only tab says only that; a crash of Claude’s tab of two also says where Claude is now', async () => {
    const kit = createBrowserKit()
    const view = await kit.viewOf('s1')
    view.fire('gone')
    const next = await kit.pages.ensure('s1')
    expect(next.tabId).toBe(2)
    expect(next.takeNotes()).toEqual([CRASH_NOTE])

    const two = createBrowserKit()
    await two.pages.ensure('s1')
    await two.pages.openTab('s1', 'claude')
    two.viewsOf('s1')[1]!.fire('gone')
    expect(two.pages.tabsOf('s1')[0]!.takeNotes()).toEqual([CRASH_NOTE, 'Tab 2 was closed. You are now in tab 1: about:blank.'])
  })

  it('T11: notes are the session’s, not the tab’s', async () => {
    const kit = await tabs(2)
    const [a, b] = kit.pages.tabsOf('s1')
    a!.note('x')
    expect(b!.takeNotes()).toEqual(['x'])
    expect(a!.takeNotes()).toEqual([])
    expect(b!.takeNotes()).toEqual([])
  })

  it('T12: downloads are the session’s: closing their tab leaves them', async () => {
    const kit = await tabs(2, { downloadDirs: DOWNLOADS, fs: noFs })
    const item = new FakeDownload()
    const view = kit.viewsOf('s1')[1]!
    view.onDownload(item, view)
    expect(kit.pages.state('s1').downloads).toHaveLength(1)
    const id = kit.pages.state('s1').downloads[0]!.id
    kit.pages.closeTab('s1', 2, 'user')
    expect(kit.pages.state('s1').downloads.map((d) => d.id)).toEqual([id])
    expect(item.log).not.toContain('cancel')
    kit.pages.answerDownload('s1', id, 'refuse')
    expect(item.log).toContain('cancel')
    expect(kit.pages.state('s1').downloads).toEqual([])

    const other = await tabs(1, { downloadDirs: DOWNLOADS, fs: noFs })
    const waiting = new FakeDownload()
    other.viewsOf('s1')[0]!.onDownload(waiting, other.viewsOf('s1')[0]!)
    other.pages.close('s1')
    expect(waiting.log).toContain('cancel')
  })
})

// Review round 1: `ensure` and `ensureShown` never answer a tab without the marker they promise, also while another tab starts.
describe('ensure while a tab is starting', () => {
  /** Makes the next view of the host run `prepare` before the pages get it. */
  const nextView = (kit: ReturnType<typeof createBrowserKit>, prepare: (view: FakeView) => unknown) => {
    const create = kit.host.create.bind(kit.host)
    kit.host.create = async (...args) => {
      kit.host.create = create
      const view = await create(...args)
      await prepare(view as FakeView)
      return view
    }
  }

  /** Tab 1 is the only tab; tab 2 is starting; tab 1 closes before it is up. */
  async function onlyTabClosedWhileTheNextStarts(prepare?: (view: FakeView) => unknown) {
    const kit = createBrowserKit()
    await kit.pages.ensure('s1')
    if (prepare) nextView(kit, prepare)
    const second = kit.pages.openTab('s1', 'user')
    second.catch(() => undefined)
    kit.pages.closeTab('s1', 1, 'user')
    return { ...kit, second }
  }

  it('ensure waits for that tab and answers it as Claude’s', async () => {
    const kit = await onlyTabClosedWhileTheNextStarts()
    const page = await kit.pages.ensure('s1')
    expect(page.tabId).toBe(2)
    expect(page).toBe(kit.pages.peek('s1'))
    expect(await kit.second).toBe(page)
    expect(kit.host.views).toHaveLength(2)
  })

  it('ensureShown waits for that tab and answers it as the shown one', async () => {
    const kit = await onlyTabClosedWhileTheNextStarts()
    const page = await kit.pages.ensureShown('s1')
    expect(page.tabId).toBe(2)
    expect(page).toBe(kit.pages.shown('s1'))
    expect(kit.host.views).toHaveLength(2)
  })

  it('two ensure calls in that window give one tab', async () => {
    const kit = await onlyTabClosedWhileTheNextStarts()
    const [a, b] = await Promise.all([kit.pages.ensure('s1'), kit.pages.ensure('s1')])
    expect(a).toBe(b)
    expect(kit.host.views).toHaveLength(2)
  })

  it('when that tab fails to start, the waiting calls start one fresh tab', async () => {
    const kit = await onlyTabClosedWhileTheNextStarts((view) => {
      view.answers.set('Page.enable', () => {
        throw new Error('boom')
      })
    })
    const both = Promise.all([kit.pages.ensure('s1'), kit.pages.ensureShown('s1')])
    expect(kit.host.views).toHaveLength(2) // nothing new while tab 2 may still come up
    const [a, b] = await both
    await expect(kit.second).rejects.toThrow('boom')
    expect(a).toBe(b)
    expect(a.tabId).toBe(3)
    expect(kit.host.views).toHaveLength(3)
    expect(kit.pages.tabsOf('s1')).toEqual([a])
  })

  const CLOSED = 'The browser is not available for this session.'
  const nothingLeft = (kit: ReturnType<typeof createBrowserKit>) => {
    expect(kit.pages.tabsOf('s1')).toEqual([])
    expect(kit.host.views).toHaveLength(2) // tab 1 and the cancelled tab 2, no third one
    expect(kit.host.views.every((v) => v.closed)).toBe(true)
  }

  it.each(['ensure', 'ensureShown'] as const)('a session closed under that tab makes a waiting %s reject and start nothing', async (method) => {
    const kit = await onlyTabClosedWhileTheNextStarts()
    const waiting = kit.pages[method]('s1')
    kit.pages.close('s1')
    await expect(waiting).rejects.toThrow(CLOSED)
    await expect(kit.second).rejects.toThrow(CLOSED)
    nothingLeft(kit)
  })

  it('a session closed under that tab makes a waiting popOut reject and open no window', async () => {
    const opened: string[] = []
    const kit = createBrowserKit({ window: { open: (id) => void opened.push(id), close: () => undefined } })
    await kit.pages.ensure('s1')
    const second = kit.pages.openTab('s1', 'user')
    second.catch(() => undefined)
    kit.pages.closeTab('s1', 1, 'user')
    const waiting = kit.pages.popOut('s1')
    kit.pages.close('s1')
    await expect(waiting).rejects.toThrow(CLOSED)
    expect(opened).toEqual([])
    nothingLeft(kit)
  })

  it('an ensure after the close starts at tab 1, and the call that waited before it rejects', async () => {
    const kit = await onlyTabClosedWhileTheNextStarts()
    const before = kit.pages.ensure('s1')
    before.catch(() => undefined)
    kit.pages.close('s1')
    const after = kit.pages.ensure('s1')
    await expect(before).rejects.toThrow(CLOSED)
    expect((await after).tabId).toBe(1)
    expect(kit.pages.tabsOf('s1')).toHaveLength(1)
    expect(kit.host.views.filter((v) => !v.closed)).toHaveLength(1)
  })

  it('a tab another call opens that is up first is the one ensure answers', async () => {
    const kit = createBrowserKit()
    let release!: () => void
    nextView(kit, () => new Promise<void>((resolve) => (release = resolve)))
    const first = kit.pages.ensure('s1')
    await kit.pages.openTab('s1', 'user')
    release()
    const page = await first
    expect(page).toBe(kit.pages.peek('s1'))
    expect(page.tabId).toBe(2)
  })
})

describe('placement of tabs', () => {
  const last = (view: { placements: Array<{ window: string; bounds: unknown; zoom: number }> }) => view.placements.at(-1)!
  const PARKED = { window: 'parking', bounds: { x: 0, y: 0, width: 1280 }, zoom: 1 }

  it('T13: only the shown tab is in the panel; the others are parked', async () => {
    const kit = createBrowserKit()
    await kit.pages.ensure('s1')
    expect(kit.pages.setBounds('s1', 'panel', RECT)).toBe('shown')
    const [first] = kit.viewsOf('s1')
    const placed = last(first!)
    expect(placed.window).toBe('main')
    await kit.pages.openTab('s1', 'user')
    const second = kit.viewsOf('s1')[1]!
    expect(last(first!)).toMatchObject(PARKED)
    expect(kit.pages.tabsOf('s1')[0]!.placement).toBe('parked')
    expect(last(second)).toEqual(placed)
    expect(kit.pages.state('s1').placement).toBe('panel')
    kit.pages.selectTab('s1', 1, 'user')
    expect(last(first!)).toEqual(placed)
    expect(last(second)).toMatchObject(PARKED)
  })

  it('T14: without a kept surface a new tab parks and the next rect places it', async () => {
    const kit = createBrowserKit()
    await kit.pages.ensure('s1')
    kit.pages.setBounds('s1', 'panel', RECT)
    kit.pages.setBounds('s1', 'panel', null)
    await kit.pages.openTab('s1', 'user')
    const second = kit.viewsOf('s1')[1]!
    expect(last(second)).toMatchObject(PARKED)
    expect(kit.pages.setBounds('s1', 'panel', RECT)).toBe('shown')
    expect(last(second).window).toBe('main')
  })

  it('T15: the whole browser moves into the window and back; closing the last tab there closes the window', async () => {
    const closed: string[] = []
    const kit = await tabs(2, { window: { open: () => undefined, close: (id) => void closed.push(id) } })
    await kit.pages.popOut('s1')
    expect(kit.pages.state('s1').placement).toBe('window')
    expect(kit.pages.setBounds('s1', 'panel', RECT)).toBe('elsewhere')
    expect(kit.pages.setBounds('s1', 'window', RECT)).toBe('shown')
    const [first, second] = kit.viewsOf('s1')
    expect(last(second!).window).toBe('own')
    kit.pages.selectTab('s1', 1, 'user')
    expect(last(first!).window).toBe('own')
    expect(last(second!)).toMatchObject(PARKED)
    kit.pages.bringBack('s1')
    expect(last(first!)).toMatchObject(PARKED)
    expect(kit.pages.state('s1').placement).toBe('parked')
    expect(kit.pages.setBounds('s1', 'window', RECT)).toBe('elsewhere')

    await kit.pages.popOut('s1')
    closed.length = 0
    kit.pages.closeTab('s1', 1, 'user')
    expect(closed).toEqual([])
    kit.pages.closeTab('s1', 2, 'user')
    expect(closed).toEqual(['s1'])
    expect(kit.pages.state('s1').placement).toBe('parked')
  })
})

describe('the state of tabs', () => {
  it('T16: the state follows the shown tab, and a title change of another tab publishes', async () => {
    vi.useFakeTimers()
    const kit = await tabs(2)
    const [first, second] = kit.viewsOf('s1')
    first!.navigate('https://a.example/')
    second!.navigate('https://b.example/')
    second!.back = true
    expect(kit.pages.state('s1')).toMatchObject({ url: 'https://b.example/', canGoBack: true })
    expect(kit.pages.state('s1').tabs![0]!.url).toBe('https://a.example/')
    await vi.advanceTimersByTimeAsync(500)
    const before = kit.states('s1').length
    first!.currentTitle = 'New title'
    first!.fire('title')
    await vi.advanceTimersByTimeAsync(500)
    expect(kit.states('s1')).toHaveLength(before + 1)
    expect(kit.states('s1').at(-1)!.state.tabs![0]!.title).toBe('New title')
  })

  it('T17: close closes every tab once; closeAll closes the tabs of every session', async () => {
    const kit = await tabs(3)
    const views = kit.viewsOf('s1')
    kit.pages.close('s1')
    expect(views.map((v) => v.closed)).toEqual([true, true, true])
    expect(kit.states('s1').at(-1)!.state).toMatchObject({ exists: false, tabs: [] })
    const count = kit.published.length
    kit.pages.close('s1')
    expect(kit.published).toHaveLength(count)

    await kit.pages.openTab('s1', 'user')
    await kit.pages.openTab('s2', 'user')
    await kit.pages.openTab('s2', 'user')
    kit.pages.closeAll()
    expect(kit.host.views.every((v) => v.closed)).toBe(true)
    expect(kit.pages.tabsOf('s2')).toEqual([])
  })

  it('a session closed while its tab starts gets no tab, and the next ensure starts a new one', async () => {
    const kit = createBrowserKit()
    const starting = kit.pages.ensure('s1')
    kit.pages.close('s1')
    const next = kit.pages.ensure('s1')
    await expect(starting).rejects.toThrow('The browser is not available for this session.')
    expect((await next).tabId).toBe(1)
    expect(kit.host.views.map((v) => v.closed)).toEqual([true, false])
  })

  it('T18: the note about a closed tab', () => {
    expect(tabClosedNote(3, { id: 1, url: 'https://a.example/' })).toBe('Tab 3 was closed. You are now in tab 1: https://a.example/.')
    expect(tabClosedNote(3, { id: 1, url: '' })).toBe('Tab 3 was closed. You are now in tab 1: about:blank.')
    expect(tabClosedNote(3, null)).toBe('Tab 3 was closed. No tabs are left.')
  })
})

describe('the limit bar goes away (slice 255)', () => {
  const hint = (kit: ReturnType<typeof createBrowserKit>) => kit.pages.state('s1').tabLimitHint

  it.each(['claude', 'user', 'page'] as const)('T4: closing a tab clears the bar (%s)', async (by) => {
    const kit = await tabs(8)
    kit.pages.flagTabLimit('s1')
    kit.pages.closeTab('s1', 3, by)
    expect(hint(kit)).toBe(false)
  })

  it('T5: a tab that ends by itself clears it too', async () => {
    const kit = await tabs(8)
    kit.pages.flagTabLimit('s1')
    ;(kit.pages.tabsOf('s1')[2]!.view as FakeView).close()
    expect(hint(kit)).toBe(false)
    expect(kit.pages.tabsOf('s1')).toHaveLength(7)
  })

  it('T6: one publish carries both changes', async () => {
    vi.useFakeTimers()
    const kit = await tabs(8)
    kit.pages.flagTabLimit('s1')
    await vi.advanceTimersByTimeAsync(500)
    const before = kit.states('s1').length
    kit.pages.closeTab('s1', 3, 'user')
    await vi.advanceTimersByTimeAsync(500)
    expect(kit.states('s1')).toHaveLength(before + 1)
    const last = kit.states('s1').at(-1)!.state
    expect(last.tabs).toHaveLength(7)
    expect(last.tabLimitHint).toBe(false)
  })

  it('T7: an eighth tab that fails to start clears it', async () => {
    const kit = await tabs(7)
    kit.host.onViewMade = (view) =>
      void view.answers.set('Page.enable', () => {
        throw new Error('boom')
      })
    const eighth = kit.pages.openTab('s1', 'user')
    kit.pages.flagTabLimit('s1')
    await expect(eighth).rejects.toThrow('boom')
    expect(hint(kit)).toBe(false)
  })

  it('T8: an eighth tab that comes up changes nothing', async () => {
    const kit = await tabs(7)
    const eighth = kit.pages.openTab('s1', 'user')
    kit.pages.flagTabLimit('s1')
    await eighth
    expect(kit.pages.tabsOf('s1')).toHaveLength(8)
    expect(hint(kit)).toBe(true)
  })

  it('T9: a page that asks again at 8 sets it again', async () => {
    const kit = await tabs(8)
    kit.pages.flagTabLimit('s1')
    kit.pages.closeTab('s1', 3, 'user')
    expect(hint(kit)).toBe(false)
    await kit.pages.openTab('s1', 'user')
    kit.pages.flagTabLimit('s1')
    expect(hint(kit)).toBe(true)
  })
})

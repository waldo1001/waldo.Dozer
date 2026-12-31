import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ ipcMain: { handle: () => undefined } }))
vi.mock('../src/main/browser/instance', () => ({ browserPages: () => ({}) }))

import { browserHandlers } from '../src/main/ipc/browser'
import { TAB_LIMIT_TEXT } from '../src/shared/browser'
import { createBrowserKit } from './fakes/fakeBrowserHost'

// Slice 254a (A5): the four tab methods, and the toolbar on the shown tab.

afterEach(() => void vi.useRealTimers())

function setup() {
  const kit = createBrowserKit()
  return { ...kit, handlers: browserHandlers(() => kit.pages) }
}

describe('browser IPC tabs', () => {
  it('T20: newTab makes a tab and shows it; the ninth is refused', async () => {
    const { handlers, pages } = setup()
    await expect(handlers.newTab('s1')).resolves.toBeUndefined()
    await handlers.newTab('s1')
    expect(pages.state('s1').tabs!.map((t) => [t.id, t.shown])).toEqual([[1, false], [2, true]])
    for (let i = 0; i < 6; i += 1) await handlers.newTab('s1')
    await expect(handlers.newTab('s1')).rejects.toThrow(TAB_LIMIT_TEXT)
    expect(pages.tabsOf('s1')).toHaveLength(8)
  })

  it('T21: selectTab and closeTab act as the user; a bad tab number never reaches the pages', async () => {
    const { handlers, pages } = setup()
    await handlers.newTab('s1')
    await handlers.newTab('s1')
    await handlers.selectTab('s1', 2)
    await handlers.selectTab('s1', 1)
    expect([pages.shown('s1')!.tabId, pages.peek('s1')!.tabId]).toEqual([1, 1])
    await handlers.selectTab('s1', 2)
    expect([pages.shown('s1')!.tabId, pages.peek('s1')!.tabId]).toEqual([2, 1])
    const select = vi.spyOn(pages, 'selectTab')
    const close = vi.spyOn(pages, 'closeTab')
    for (const bad of [0, -1, 1.5, '1', null, Number.MAX_SAFE_INTEGER + 1]) {
      await expect(handlers.selectTab('s1', bad as never)).rejects.toThrow('Invalid tab.')
      await expect(handlers.closeTab('s1', bad as never)).rejects.toThrow('Invalid tab.')
    }
    expect(select).not.toHaveBeenCalled()
    expect(close).not.toHaveBeenCalled()
    await expect(handlers.selectTab('s1', 7)).rejects.toThrow('Unknown tab.')
    await expect(handlers.closeTab('s1', 7)).rejects.toThrow('Unknown tab.')
    await handlers.closeTab('s1', 2)
    expect(close).toHaveBeenLastCalledWith('s1', 2, 'user')
    expect(pages.tabsOf('s1')).toHaveLength(1)
  })

  it('T22: navigate, back, forward and reload act on the shown tab, not on Claude’s', async () => {
    const { handlers, viewsOf } = setup()
    await handlers.newTab('s1')
    await handlers.newTab('s1')
    const [claude, shown] = viewsOf('s1')
    shown!.back = true
    shown!.forward = true
    claude!.back = true
    claude!.forward = true
    await handlers.navigate('s1', 'b.example')
    await handlers.back('s1')
    await handlers.forward('s1')
    await handlers.reload('s1')
    expect(shown!.loads).toEqual(['about:blank', 'https://b.example/'])
    expect([shown!.wentBack, shown!.wentForward, shown!.reloaded]).toEqual([1, 1, 1])
    expect(claude!.loads).toEqual(['about:blank'])
    expect([claude!.wentBack, claude!.wentForward, claude!.reloaded]).toEqual([0, 0, 0])
  })

  it('T23: dismissTabLimitHint hides the bar once; without it nothing is published; a bad session id is refused', async () => {
    vi.useFakeTimers()
    const { handlers, pages, states } = setup()
    await handlers.newTab('s1')
    pages.flagTabLimit('nobody') // no record: nothing
    pages.flagTabLimit('s1')
    expect(pages.state('s1').tabLimitHint).toBe(true)
    await vi.advanceTimersByTimeAsync(500)
    let before = states('s1').length
    pages.flagTabLimit('s1')
    await vi.advanceTimersByTimeAsync(500)
    expect(states('s1')).toHaveLength(before)
    await handlers.dismissTabLimitHint('s1')
    await vi.advanceTimersByTimeAsync(500)
    expect(states('s1')).toHaveLength(before + 1)
    expect(states('s1').at(-1)!.state.tabLimitHint).toBe(false)
    before = states('s1').length
    await handlers.dismissTabLimitHint('s1')
    await vi.advanceTimersByTimeAsync(500)
    expect(states('s1')).toHaveLength(before)
    await expect(handlers.dismissTabLimitHint('')).rejects.toThrow('Invalid session id')
  })
})

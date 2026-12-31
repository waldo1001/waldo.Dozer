import { describe, expect, it, vi } from 'vitest'

const handled = vi.hoisted(() => [] as string[])
vi.mock('electron', () => ({ ipcMain: { handle: (channel: string) => handled.push(channel) } }))
vi.mock('../src/main/browser/instance', () => ({ browserPages: () => ({}) }))

import { browserHandlers, registerBrowser } from '../src/main/ipc/browser'
import { createBrowserKit } from './fakes/fakeBrowserHost'

// Slice 112a, B7.3 and the IPC rules: the renderer is untrusted input.

function setup() {
  const kit = createBrowserKit()
  return { ...kit, handlers: browserHandlers(() => kit.pages) }
}

describe('browser IPC (T35)', () => {
  it('registers the fourteen methods of the group', () => {
    registerBrowser()
    expect(handled.sort()).toEqual(['answerDownload', 'back', 'bringBack', 'closeTab', 'dismissPasskeyHint', 'dismissTabLimitHint', 'forward', 'navigate', 'newTab', 'popOut', 'reload', 'selectTab', 'setBounds', 'state'].map((m) => `browser:${m}`).sort())
  })

  it('navigate refuses an address that is not http or https and touches nothing', async () => {
    const { handlers, host } = setup()
    await expect(handlers.navigate('s1', 'ftp://x')).rejects.toThrow('Only http and https addresses can be opened.')
    await expect(handlers.navigate('s1', 'file:///etc/hosts')).rejects.toThrow('Only http and https addresses can be opened.')
    expect(host.views).toHaveLength(0)
  })

  it('navigate ensures the page and loads the address as the guard writes it', async () => {
    const { handlers, host, pages } = setup()
    await handlers.navigate('s1', 'example.com')
    expect(host.views).toHaveLength(1)
    expect(host.views[0]!.loads).toEqual(['about:blank', 'https://example.com/'])
    expect(pages.state('s1').exists).toBe(true)
  })

  it('navigate for a session without a browser rejects with the refusal', async () => {
    const { handlers } = setup()
    await expect(handlers.navigate('nobody', 'example.com')).rejects.toThrow('The browser is not available for this session.')
  })

  it('setBounds refuses a host that is neither panel nor window', async () => {
    const { handlers } = setup()
    await expect(handlers.setBounds('s1', 'sideways' as never, null)).rejects.toThrow('Invalid host.')
  })

  it('setBounds answers through the pages and rejects a bad rect', async () => {
    const { handlers, pages } = setup()
    expect(await handlers.setBounds('s1', 'panel', null)).toBe('no-page')
    await pages.ensure('s1')
    expect(await handlers.setBounds('s1', 'panel', { x: 0, y: 0, width: 640, height: 400 })).toBe('shown')
    await expect(handlers.setBounds('s1', 'panel', { x: 0, y: 0, width: Number.NaN, height: 400 })).rejects.toThrow('Invalid bounds.')
    await expect(handlers.setBounds('s1', 'panel', 'x' as never)).rejects.toThrow('Invalid bounds.')
    await expect(handlers.setBounds('s1', 'panel', undefined as never)).rejects.toThrow('Invalid bounds.')
  })

  it('every id and text is validated before it reaches the pages', async () => {
    const { handlers, host } = setup()
    await expect(handlers.state('')).rejects.toThrow()
    await expect(handlers.state(7 as never)).rejects.toThrow()
    await expect(handlers.navigate('s1', 7 as never)).rejects.toThrow()
    await expect(handlers.answerDownload('s1', 'd1', 'maybe' as never)).rejects.toThrow('Invalid answer.')
    await expect(handlers.answerDownload('s1', '', 'save')).rejects.toThrow()
    expect(host.views).toHaveLength(0)
  })

  it('state, back, forward and reload work on a page and do nothing without one', async () => {
    const { handlers, pages, host } = setup()
    expect((await handlers.state('s1')).exists).toBe(false)
    await handlers.back('s1')
    await handlers.forward('s1')
    await handlers.reload('s1')
    expect(host.views).toHaveLength(0)
    await pages.ensure('s1')
    const view = host.views[0]!
    view.back = true
    view.forward = true
    await handlers.back('s1')
    await handlers.forward('s1')
    await handlers.reload('s1')
    expect([view.wentBack, view.wentForward, view.reloaded]).toEqual([1, 1, 1])
    expect(await handlers.state('s1')).toMatchObject({ exists: true })
  })

  it('answerDownload for an unknown download rejects', async () => {
    const { handlers, pages } = setup()
    await pages.ensure('s1')
    await expect(handlers.answerDownload('s1', 'nope', 'save')).rejects.toThrow('Unknown download.')
  })

  it('dismissPasskeyHint (T10, 146) refuses an id that parseId refuses (empty, not a string) and reaches the pages once for a valid id', async () => {
    const { handlers, pages } = setup()
    const spy = vi.spyOn(pages, 'dismissPasskeyHint')
    await expect(handlers.dismissPasskeyHint('')).rejects.toThrow('Invalid session id')
    await expect(handlers.dismissPasskeyHint(7 as never)).rejects.toThrow('Invalid session id')
    expect(spy).not.toHaveBeenCalled()
    await handlers.dismissPasskeyHint('s1')
    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy).toHaveBeenCalledWith('s1')
  })

  it('popOut ensures the page and puts it in its own window; bringBack takes it back (112c)', async () => {
    const { handlers, pages } = setup()
    await handlers.popOut('s1')
    expect(pages.state('s1')).toMatchObject({ exists: true, placement: 'window' })
    await handlers.bringBack('s1')
    expect(pages.state('s1').placement).toBe('parked')
  })

  it('popOut for a session without a browser rejects with the refusal; both refuse an id that is not one', async () => {
    const { handlers } = setup()
    await expect(handlers.popOut('nobody')).rejects.toThrow('The browser is not available for this session.')
    await expect(handlers.popOut('../x')).rejects.toThrow()
    await expect(handlers.bringBack('')).rejects.toThrow()
  })

  it('bringBack for a session with no page does nothing', async () => {
    const { handlers } = setup()
    await expect(handlers.bringBack('s1')).resolves.toBeUndefined()
  })
})

// Slice 148 (B6): waldo's toolbar goes through BrowserPages.userLoad.
describe('the toolbar and a page that asks to stay (148)', () => {
  async function staying() {
    const confirmLeave = vi.fn(async () => true)
    const kit = createBrowserKit({ confirmLeave })
    const handlers = browserHandlers(() => kit.pages)
    const view = await kit.viewOf('s1')
    view.staysOn = true
    return { ...kit, handlers, view, confirmLeave }
  }
  const flush = async (): Promise<void> => {
    for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setTimeout(resolve, 0))
  }

  it('navigate stays first, asks once and ends on the new address after Leave', async () => {
    const { handlers, view, confirmLeave } = await staying()
    await handlers.navigate('s1', 'example.com')
    await flush()
    expect(confirmLeave).toHaveBeenCalledTimes(1)
    expect(view.url()).toBe('https://example.com/')
  })

  it('back, forward and reload ask too; back without canGoBack calls nothing', async () => {
    const { handlers, view, confirmLeave } = await staying()
    await handlers.back('s1')
    await flush()
    expect(confirmLeave).not.toHaveBeenCalled()
    view.back = true
    view.forward = true
    await handlers.back('s1')
    await flush()
    await handlers.forward('s1')
    await flush()
    await handlers.reload('s1')
    await flush()
    expect(confirmLeave).toHaveBeenCalledTimes(3)
    expect([view.wentBack, view.wentForward, view.reloaded]).toEqual([1, 1, 1])
  })
})

import { describe, expect, it } from 'vitest'
import { switchWindowsWith } from '../src/main/remote/clientInstance'
import { createBrowserKit } from './fakes/fakeBrowserHost'

describe('the switch parks the browser pages of the main window (122d FIX 1)', () => {
  it('a page shown in the main window goes to the parking window, stays alive and is not placed again; a parked page is left alone', async () => {
    const { pages, viewOf } = createBrowserKit()
    const shown = await viewOf('s1')
    const parked = await viewOf('s2')
    expect(pages.setBounds('s1', 'panel', { x: 10, y: 50, width: 640, height: 900 })).toBe('shown')
    const parkedLog = parked.log.length
    expect(pages.state('s1').placement).toBe('panel')

    pages.parkPanelPages()

    expect(shown.log.at(-1)).toBe('place parking 1280x1600 zoom 1')
    expect(pages.state('s1')).toMatchObject({ exists: true, placement: 'parked' })
    expect(shown.closed).toBe(false)
    expect(parked.log).toHaveLength(parkedLog)
    const after = shown.log.length
    pages.parkPanelPages()
    expect(shown.log).toHaveLength(after)
    // The page still works: the panel of the next page places it again.
    expect(pages.setBounds('s1', 'panel', { x: 10, y: 50, width: 640, height: 900 })).toBe('shown')
  })

  it('a page in a window of its own is not moved by it', async () => {
    const { pages, viewOf } = createBrowserKit()
    const view = await viewOf('s1')
    await pages.popOut('s1')
    const before = view.log.length
    pages.parkPanelPages()
    expect(view.log).toHaveLength(before)
    expect(pages.state('s1').placement).toBe('window')
  })

  it('the pages are parked before any window closes and before the reload; the main window, a parking window and a destroyed one stay', () => {
    const order: string[] = []
    const win = (name: string, over: Partial<{ isMain: boolean; destroyed: boolean; focusable: boolean }> = {}): { isMain: boolean; destroyed: boolean; focusable: boolean; close(): void } => ({
      isMain: false,
      destroyed: false,
      focusable: true,
      close: () => void order.push(`close ${name}`),
      ...over
    })
    switchWindowsWith({
      windows: () => [win('main', { isMain: true }), win('diff'), win('parking', { focusable: false }), win('gone', { destroyed: true })],
      parkPages: () => void order.push('park'),
      reloadMain: () => void order.push('reload')
    })
    expect(order).toEqual(['park', 'close diff', 'reload'])
  })

  it('a failure while parking still closes the other windows and reloads', () => {
    const order: string[] = []
    switchWindowsWith({
      windows: () => [{ isMain: false, destroyed: false, focusable: true, close: () => void order.push('close') }],
      parkPages: () => {
        throw new Error('boom')
      },
      reloadMain: () => void order.push('reload')
    })
    expect(order).toEqual(['close', 'reload'])
  })
})

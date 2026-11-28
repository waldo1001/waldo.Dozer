import { describe, expect, it, vi } from 'vitest'
import { createWaitingCountNotifier, setTaskbarBadge } from '../src/main/overview/taskbarBadge'
import { summary } from './overviewHelpers'

function setup(platform: NodeJS.Platform) {
  const setOverlayIcon = vi.fn()
  const image = { fake: 'image' }
  const createFromDataURL = vi.fn(() => image)
  const deps = { platform, window: { setOverlayIcon }, createFromDataURL }
  return { deps, setOverlayIcon, createFromDataURL, image }
}

describe('setTaskbarBadge (slice 119b, B8)', () => {
  it('does nothing on darwin', () => {
    const t = setup('darwin')
    setTaskbarBadge('data:image/png;base64,AAA', 'x', t.deps)
    setTaskbarBadge(null, '', t.deps)
    expect(t.setOverlayIcon).not.toHaveBeenCalled()
  })
  it('null clears the overlay on win32', () => {
    const t = setup('win32')
    setTaskbarBadge(null, 'ignored', t.deps)
    expect(t.setOverlayIcon).toHaveBeenCalledWith(null, '')
  })
  it('a PNG data URL becomes the overlay', () => {
    const t = setup('win32')
    setTaskbarBadge('data:image/png;base64,AAA', '3 sessions waiting for you', t.deps)
    expect(t.createFromDataURL).toHaveBeenCalledWith('data:image/png;base64,AAA')
    expect(t.setOverlayIcon).toHaveBeenCalledWith(t.image, '3 sessions waiting for you')
  })
  it('rejects a non-PNG value and an oversized one', () => {
    const t = setup('win32')
    expect(() => setTaskbarBadge('data:image/svg+xml;base64,AAA', '', t.deps)).toThrow('Bad badge image')
    expect(() => setTaskbarBadge('data:image/png;base64,' + 'A'.repeat(65536 - 22 + 1), '', t.deps)).toThrow('Bad badge image')
    expect(t.setOverlayIcon).not.toHaveBeenCalled()
  })
  it('accepts exactly 65,536 characters', () => {
    const t = setup('win32')
    setTaskbarBadge('data:image/png;base64,' + 'A'.repeat(65536 - 22), '', t.deps)
    expect(t.setOverlayIcon).toHaveBeenCalledTimes(1)
  })
  it('cuts the description to 100 characters', () => {
    const t = setup('win32')
    setTaskbarBadge('data:image/png;base64,AAA', 'd'.repeat(150), t.deps)
    expect(t.setOverlayIcon).toHaveBeenCalledWith(t.image, 'd'.repeat(100))
  })
  it('without a main window it does nothing', () => {
    const t = setup('win32')
    expect(() => setTaskbarBadge('data:image/png;base64,AAA', '', { ...t.deps, window: undefined })).not.toThrow()
  })
})

describe('waiting count notifier (slice 119b, B6)', () => {
  const waiting = [summary({ id: 'a', status: 'waiting' }), summary({ id: 'b', status: 'idle' })]
  it('on win32 emits only when the count changed', () => {
    const emit = vi.fn()
    const n = createWaitingCountNotifier('win32', emit)
    n.refresh(waiting)
    n.refresh(waiting)
    expect(emit).toHaveBeenCalledTimes(1)
    expect(emit).toHaveBeenCalledWith(1)
    n.refresh([])
    expect(emit).toHaveBeenLastCalledWith(0)
    expect(emit).toHaveBeenCalledTimes(2)
  })
  it('resend emits the current count again (a reloaded window)', () => {
    const emit = vi.fn()
    const n = createWaitingCountNotifier('win32', emit)
    n.refresh(waiting)
    n.resend()
    expect(emit).toHaveBeenCalledTimes(2)
    expect(emit).toHaveBeenLastCalledWith(1)
  })
  it('does not emit off win32', () => {
    const emit = vi.fn()
    const n = createWaitingCountNotifier('darwin', emit)
    n.refresh(waiting)
    n.resend()
    expect(emit).not.toHaveBeenCalled()
  })
})

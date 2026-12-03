import { afterEach, describe, expect, it, vi } from 'vitest'
import { setup } from './fakes/browserToolKit'

// Slice 112a B4, moved in slice 138 (B6): navigate, go_back, go_forward and reload.

afterEach(() => vi.useRealTimers())

describe('navigate (T15, T16)', () => {
  it('T15: an address that is not http or https is an error and loads nothing', async () => {
    const { view, tools } = await setup()
    const result = await tools.navigate({ url: 'file:///x' })
    expect(result).toEqual({ text: 'Only http and https addresses can be opened.', isError: true })
    expect(view.loads).toEqual(['about:blank'])
  })

  it('T16: loaded gives the final address and the title', async () => {
    const { view, tools } = await setup()
    view.outcome = { kind: 'loaded', title: 'Example' }
    const result = await tools.navigate({ url: 'example.com' })
    expect(result).toEqual({ text: 'Opened https://example.com/\nTitle: Example' })
    expect(view.loads.at(-1)).toBe('https://example.com/')
  })

  it('T16: a failed main-frame load is an error with the description; an aborted one (-3) is not a failure', async () => {
    const { view, tools } = await setup()
    view.outcome = { kind: 'failed', code: -105, description: 'ERR_NAME_NOT_RESOLVED' }
    expect(await tools.navigate({ url: 'example.com' })).toEqual({ text: 'Could not open https://example.com/: ERR_NAME_NOT_RESOLVED', isError: true })
    // -3 is an aborted load (a redirect or a second navigation): the load that replaced it decides.
    view.outcome = { kind: 'none' }
    const pending = tools.navigate({ url: 'example.com' })
    await new Promise((r) => setTimeout(r, 0))
    view.fire('failed', -3, 'ERR_ABORTED', 'https://example.com/')
    view.currentTitle = 'Redirected'
    view.fire('loaded')
    expect(await pending).toEqual({ text: 'Opened https://example.com/\nTitle: Redirected' })
  })

  it('T16: nothing for 30 s is "still loading", not an error', async () => {
    vi.useFakeTimers()
    const { view, tools } = await setup()
    view.outcome = { kind: 'none' }
    const pending = tools.navigate({ url: 'example.com' })
    await vi.advanceTimersByTimeAsync(29_999)
    let settled = false
    void pending.then(() => (settled = true))
    await vi.advanceTimersByTimeAsync(0)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(await pending).toEqual({ text: 'Still loading after 30 s: https://example.com/' })
  })

  it('go_back and go_forward refuse when there is nothing to go to, else they go and report the load', async () => {
    const { view, tools } = await setup()
    expect(await tools.go_back({})).toEqual({ text: 'There is no page to go back to.', isError: true })
    expect(await tools.go_forward({})).toEqual({ text: 'There is no page to go forward to.', isError: true })
    expect(view.wentBack + view.wentForward).toBe(0)
    view.back = true
    view.forward = true
    view.currentUrl = 'https://a.example/prev'
    view.outcome = { kind: 'loaded', title: 'Prev' }
    expect(await tools.go_back({})).toEqual({ text: 'Opened https://a.example/prev\nTitle: Prev' })
    expect(await tools.go_forward({})).toEqual({ text: 'Opened https://a.example/prev\nTitle: Prev' })
    expect(view.wentBack).toBe(1)
    expect(view.wentForward).toBe(1)
  })

  it('reload reloads and reports the load', async () => {
    const { view, tools } = await setup()
    view.currentUrl = 'https://a.example/'
    view.outcome = { kind: 'loaded', title: 'A' }
    expect(await tools.reload({})).toEqual({ text: 'Opened https://a.example/\nTitle: A' })
    expect(view.reloaded).toBe(1)
  })
})

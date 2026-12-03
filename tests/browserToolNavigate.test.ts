import { afterEach, describe, expect, it, vi } from 'vitest'
import { setup } from './fakes/browserToolKit'
import { BROWSER_TOOL_LIST } from '../src/main/browser/toolset/index'
import * as load from '../src/main/browser/toolset/load'
import { waitScript } from '../src/main/browser/wait'
import type { FakeView } from './fakes/fakeBrowserHost'

vi.mock('../src/main/browser/toolset/load', async (original) => {
  const real = await original<typeof import('../src/main/browser/toolset/load')>()
  return { ...real, loadOutcome: vi.fn(real.loadOutcome) }
})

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

// Slice 140a (B3): navigate with waitFor.

function scriptWait(view: FakeView, text: string, values: boolean[]): void {
  let n = 0
  view.answers.set('Runtime.evaluate', (params: Record<string, unknown>) => {
    if (params['expression'] !== waitScript(text)) return { result: {} }
    const value = values[Math.min(n, values.length - 1)]
    n += 1
    return { result: { value } }
  })
}
const waitSent = (view: FakeView, text: string): number => view.sent.filter((s) => s.method === 'Runtime.evaluate' && s.params['expression'] === waitScript(text)).length

describe('navigate with waitFor (T9 to T12)', () => {
  it('T9: a loaded page and a text that shows on the second poll', async () => {
    vi.useFakeTimers()
    const { view, tools } = await setup()
    view.outcome = { kind: 'loaded', title: 'Example' }
    scriptWait(view, 'Ready', [false, true])
    const pending = tools.navigate({ url: 'example.com', waitFor: 'Ready' })
    await vi.advanceTimersByTimeAsync(200)
    expect(await pending).toEqual({ text: 'Opened https://example.com/\nTitle: Example\nFound "Ready" after 0.2 s.' })
  })

  it('T10: no wait after a sign-in page, a failed or a timed out load, or with an empty waitFor', async () => {
    vi.useFakeTimers()
    const { view, tools } = await setup()
    scriptWait(view, 'Ready', [true])
    view.outcome = { kind: 'loaded', title: 'Login' }
    vi.mocked(load.loadOutcome).mockImplementationOnce(async () => ({ result: { text: 'Opened https://example.com/\nTitle: Login\nSign in' }, loaded: true, signIn: true }))
    expect(await tools.navigate({ url: 'example.com', waitFor: 'Ready' })).toEqual({ text: 'Opened https://example.com/\nTitle: Login\nSign in' })
    view.outcome = { kind: 'failed', code: -105, description: 'ERR_NAME_NOT_RESOLVED' }
    expect(await tools.navigate({ url: 'example.com', waitFor: 'Ready' })).toEqual({ text: 'Could not open https://example.com/: ERR_NAME_NOT_RESOLVED', isError: true })
    view.outcome = { kind: 'none' }
    const pending = tools.navigate({ url: 'example.com', waitFor: 'Ready' })
    await vi.advanceTimersByTimeAsync(30_000)
    expect(await pending).toEqual({ text: 'Still loading after 30 s: https://example.com/' })
    view.outcome = { kind: 'loaded', title: 'Example' }
    expect(await tools.navigate({ url: 'example.com', waitFor: '' })).toEqual({ text: 'Opened https://example.com/\nTitle: Example' })
    expect(waitSent(view, 'Ready')).toBe(0)
  })

  it('T11: a load that used 34,900 ms leaves no budget: no wait is sent', async () => {
    vi.useFakeTimers()
    const { view, tools } = await setup()
    view.outcome = { kind: 'loaded', title: 'Example' }
    scriptWait(view, 'Ready', [true])
    const real = await vi.importActual<typeof import('../src/main/browser/toolset/load')>('../src/main/browser/toolset/load')
    vi.mocked(load.loadOutcome).mockImplementationOnce(async (page, result) => {
      vi.setSystemTime(Date.now() + 34_900)
      return real.loadOutcome(page, result)
    })
    expect(await tools.navigate({ url: 'example.com', waitFor: 'Ready' })).toEqual({ text: 'Opened https://example.com/\nTitle: Example\nNot found after 0 s: "Ready".' })
    expect(waitSent(view, 'Ready')).toBe(0)
  })

  it('T12: the description and the schema', () => {
    const tool = BROWSER_TOOL_LIST.find((t) => t.name === 'navigate')!
    expect(tool.description).toBe(
      'Open an http or https address in the browser of this session and wait until it has loaded. An address without a scheme gets https://. waitFor: text that must be on the page before the answer comes (at most 10 s). leave: true leaves a page that asks to stay (what is not saved on it is lost).'
    )
    expect(Object.keys(tool.schema)).toEqual(['url', 'waitFor', 'leave'])
  })
})

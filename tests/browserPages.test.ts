import { afterEach, describe, expect, it, vi } from 'vitest'
import { browserTools } from '../src/main/browser/tools'
import { FakeDownload, createBrowserKit } from './fakes/fakeBrowserHost'

// Slice 112a, B2 and B3: one page per session, its start-up, the address guard, placement, the throttled state, closing and crashing.

afterEach(() => vi.useRealTimers())

describe('ensure (T6, T7, T8)', () => {
  it('T6: twice for one session makes one view, started in the order of B2.3', async () => {
    const { pages, host } = createBrowserKit()
    const [a, b] = await Promise.all([pages.ensure('s1'), pages.ensure('s1')])
    await pages.ensure('s1')
    expect(a).toBe(b)
    expect(host.views).toHaveLength(1)
    expect(host.views[0]!.log.slice(0, 6)).toEqual(['place parking 1280x800 zoom 1', 'load about:blank', 'attach', 'Runtime.enable', 'Page.enable', 'Emulation.setFocusEmulationEnabled'])
    expect(host.views[0]!.sentTo('Emulation.setFocusEmulationEnabled')).toEqual([{ enabled: true }])
  })

  it('T7: two profiles get two partitions, two sessions of one profile the same one', async () => {
    const { pages, host } = createBrowserKit()
    await pages.ensure('s1')
    await pages.ensure('s2')
    await pages.ensure('s3')
    expect(host.views.map((v) => v.partition)).toEqual(['persist:claunes-browser-profile-p1', 'persist:claunes-browser-profile-p2', 'persist:claunes-browser-profile-p1'])
    expect(host.views).toHaveLength(3)
    await pages.ensure('chat')
    expect(host.views[3]!.partition).toBe('persist:claunes-browser-account-a1')
  })

  it('T8: a session without an owner is refused and makes no view', async () => {
    const { pages, host } = createBrowserKit()
    await expect(pages.ensure('nobody')).rejects.toThrow('The browser is not available for this session.')
    expect(host.views).toHaveLength(0)
    expect(pages.state('nobody').exists).toBe(false)
  })

  it('a view whose start-up fails is closed and the next ensure starts again', async () => {
    const { pages, host } = createBrowserKit()
    const create = host.create.bind(host)
    let first = true
    host.create = async (...args) => {
      const view = (await create(...args)) as import('./fakes/fakeBrowserHost').FakeView
      if (first) {
        first = false
        view.load = async () => {
          throw new Error('boom')
        }
      }
      return view
    }
    await expect(pages.ensure('s1')).rejects.toThrow('boom')
    expect(host.views[0]!.closed).toBe(true)
    await expect(pages.ensure('s1')).resolves.toBeDefined()
    expect(host.views).toHaveLength(2)
  })
})

describe('state', () => {
  it('has no page before the first ensure; then the fields of the view, with about:blank shown as no address', async () => {
    const { pages, viewOf } = createBrowserKit()
    expect(pages.state('s1')).toEqual({ exists: false, url: '', title: '', loading: false, canGoBack: false, canGoForward: false, placement: 'parked', downloads: [] })
    const view = await viewOf('s1')
    expect(pages.state('s1')).toMatchObject({ exists: true, url: '', placement: 'parked' })
    view.currentUrl = 'https://a.example/'
    view.currentTitle = 'A'
    view.isLoading = true
    view.back = true
    expect(pages.state('s1')).toMatchObject({ exists: true, url: 'https://a.example/', title: 'A', loading: true, canGoBack: true, canGoForward: false })
  })
})

describe('setBounds (T9)', () => {
  it('shows the page fitted to the rect, parks it when too narrow or hidden, and answers no-page for none', async () => {
    const { pages, viewOf } = createBrowserKit()
    expect(pages.setBounds('s1', 'panel', { x: 0, y: 0, width: 640, height: 900 })).toBe('no-page')
    const view = await viewOf('s1')
    expect(pages.setBounds('s1', 'panel', { x: 10, y: 50, width: 640, height: 900 })).toBe('shown')
    expect(view.placements.at(-1)).toEqual({ window: 'main', bounds: { x: 10, y: 50, width: 640, height: 400 }, zoom: 0.5 })
    expect(view.log.at(-1)).toBe('place main 10,50 640x400 zoom 0.5')
    expect(pages.state('s1').placement).toBe('panel')
    expect(pages.setBounds('s1', 'panel', { x: 10, y: 50, width: 300, height: 900 })).toBe('too-narrow')
    expect(view.log.at(-1)).toBe('place parking 1280x800 zoom 1')
    expect(pages.state('s1').placement).toBe('parked')
    expect(pages.setBounds('s1', 'panel', { x: 10, y: 50, width: 640, height: 900 })).toBe('shown')
    expect(pages.setBounds('s1', 'panel', null)).toBe('hidden')
    expect(view.log.at(-1)).toBe('place parking 1280x800 zoom 1')
    expect(pages.state('s1').placement).toBe('parked')
  })

  it('a rect that is not finite or over 10,000 throws', async () => {
    const { pages, viewOf } = createBrowserKit()
    const view = await viewOf('s1')
    const before = view.placements.length
    expect(() => pages.setBounds('s1', 'panel', { x: 0, y: 0, width: Number.NaN, height: 400 })).toThrow('Invalid bounds.')
    expect(() => pages.setBounds('s1', 'panel', { x: 0, y: 0, width: 640, height: Infinity })).toThrow('Invalid bounds.')
    expect(() => pages.setBounds('s1', 'panel', { x: 10_001, y: 0, width: 640, height: 400 })).toThrow('Invalid bounds.')
    expect(() => pages.setBounds('s1', 'panel', { x: 0, y: 0, width: 640 } as never)).toThrow('Invalid bounds.')
    expect(() => pages.setBounds('nope', 'panel', { x: 0, y: 0, width: Number.NaN, height: 1 })).toThrow('Invalid bounds.')
    expect(view.placements).toHaveLength(before)
  })

  it('multiplies the rect by the zoom of the host window and fits that', async () => {
    const { pages, viewOf, host } = createBrowserKit()
    const view = await viewOf('s1')
    host.zooms.main = 1.25
    // 400 x 800 CSS pixels at 1.25 are 500 x 1000 window pixels: the page is 500 wide.
    expect(pages.setBounds('s1', 'panel', { x: 10, y: 20, width: 400, height: 800 })).toBe('shown')
    expect(view.placements.at(-1)).toEqual({ window: 'main', bounds: { x: 13, y: 25, width: 500, height: 313 }, zoom: 500 / 1280 })
  })

  it('B3.3: a panel call for a page that is in its own window moves nothing (112c uses this)', async () => {
    const { pages, viewOf } = createBrowserKit()
    const view = await viewOf('s1')
    const page = await pages.ensure('s1')
    page.placement = 'window'
    const before = view.placements.length
    expect(pages.setBounds('s1', 'panel', { x: 0, y: 0, width: 640, height: 400 })).toBe('elsewhere')
    expect(view.placements).toHaveLength(before)
  })
})

describe('the zoom survives what resets it (review of 112a)', () => {
  it('a navigation, a load and a zoom change put the placed zoom back', async () => {
    const { pages, viewOf } = createBrowserKit()
    const view = await viewOf('s1')
    expect(pages.setBounds('s1', 'panel', { x: 10, y: 50, width: 640, height: 900 })).toBe('shown')
    expect(view.zoom()).toBe(0.5)
    view.navigate('https://other.example/') // the fake resets the zoom to 1, as Electron does for another origin
    expect(view.zoom()).toBe(0.5)
    expect(view.placements.at(-1)).toEqual({ window: 'main', bounds: { x: 10, y: 50, width: 640, height: 400 }, zoom: 0.5 })
    view.zoomFactor = 1
    view.fire('loaded')
    expect(view.zoom()).toBe(0.5)
    view.zoomFactor = 0.9 // the user's wheel
    view.fire('zoom-changed')
    expect(view.zoom()).toBe(0.5)
  })

  it('a parked page keeps zoom 1 and 1280x800 after a navigation', async () => {
    const { viewOf } = createBrowserKit()
    const view = await viewOf('s1')
    view.navigate('https://other.example/')
    expect(view.zoom()).toBe(1)
    expect(view.placements.at(-1)).toEqual({ window: 'parking', bounds: { x: 0, y: 0, width: 1280, height: 800 }, zoom: 1 })
  })

  it('the next setBounds with the same rect is still skipped, a different one moves the view', async () => {
    const { pages, viewOf } = createBrowserKit()
    const view = await viewOf('s1')
    pages.setBounds('s1', 'panel', { x: 0, y: 0, width: 640, height: 900 })
    const n = view.placements.length
    pages.setBounds('s1', 'panel', { x: 0, y: 0, width: 640, height: 900 })
    expect(view.placements).toHaveLength(n)
    pages.setBounds('s1', 'panel', { x: 0, y: 0, width: 800, height: 900 })
    expect(view.placements).toHaveLength(n + 1)
  })
})

describe('a placement that is gone never blocks a load or a state event (review of 112a, round 2)', () => {
  it('a place that throws on the reapply (the main window was closed) still settles the load and publishes the state', async () => {
    vi.useFakeTimers()
    const { pages, states, viewOf } = createBrowserKit()
    const view = await viewOf('s1')
    expect(pages.setBounds('s1', 'panel', { x: 0, y: 0, width: 640, height: 900 })).toBe('shown')
    await vi.advanceTimersByTimeAsync(500)
    view.place = () => {
      throw new Error('The main window is not open.')
    }
    const page = await pages.ensure('s1')
    const loaded = page.load(() => view.fire('loaded'), 'https://a.example/')
    expect(await loaded).toMatchObject({ kind: 'loaded' })
    const before = states('s1').length
    view.navigate('https://b.example/')
    await vi.advanceTimersByTimeAsync(150)
    expect(states('s1')).toHaveLength(before + 1)
    expect(states('s1').at(-1)!.state.url).toBe('https://b.example/')
  })
})

describe('the address guard (T10, T11)', () => {
  it('T10: a popup loads in the same page when the address is openable and opens nothing else', async () => {
    const { viewOf } = createBrowserKit()
    const view = await viewOf('s1')
    view.fire('popup', 'https://a.example/x')
    expect(view.loads).toEqual(['about:blank', 'https://a.example/x'])
    view.fire('popup', 'file:///etc/hosts')
    view.fire('popup', 'javascript:alert(1)')
    expect(view.loads).toEqual(['about:blank', 'https://a.example/x'])
  })

  it('T11: a main-frame navigation to anything but http, https or about is stopped', async () => {
    const { viewOf } = createBrowserKit()
    const view = await viewOf('s1')
    view.fire('will-leave', 'file:///etc/hosts')
    expect(view.stopped).toBe(1)
    view.fire('will-leave', 'https://a.example')
    view.fire('will-leave', 'about:blank')
    view.fire('will-leave', 'http://127.0.0.1:8765/')
    expect(view.stopped).toBe(1)
    view.fire('will-leave', 'chrome://settings')
    view.fire('will-leave', 'not a url')
    expect(view.stopped).toBe(3)
  })
})

describe('close (T12)', () => {
  it('cancels a waiting download, closes the view, forgets the page and the next ensure starts a blank one', async () => {
    const { pages, host, viewOf } = createBrowserKit({ downloadDirs: { s1: '/tmp/claunes-browser-test-never-made/downloads' }, fs: { exists: () => false, mkdir: () => undefined } })
    const view = await viewOf('s1')
    const item = new FakeDownload()
    view.onDownload(item, view)
    expect(pages.state('s1').downloads).toHaveLength(1)
    pages.close('s1')
    expect(item.log).toContain('cancel')
    expect(view.closed).toBe(true)
    expect(pages.state('s1').exists).toBe(false)
    pages.close('s1') // a second close is harmless
    await pages.ensure('s1')
    expect(host.views).toHaveLength(2)
    expect(host.views[1]!.loads).toEqual(['about:blank'])
    expect(host.views[1]).not.toBe(view)
  })

  it('closeAll closes every page', async () => {
    const { pages, host } = createBrowserKit()
    await pages.ensure('s1')
    await pages.ensure('s2')
    pages.closeAll()
    expect(host.views.every((v) => v.closed)).toBe(true)
    expect(pages.state('s1').exists).toBe(false)
    expect(pages.state('s2').exists).toBe(false)
  })

  it('publishes a state without a page', async () => {
    const { pages, states, viewOf } = createBrowserKit()
    await viewOf('s1')
    pages.close('s1')
    expect(states('s1').at(-1)).toMatchObject({ sessionId: 's1', state: { exists: false } })
  })
})

describe('the state event (T13)', () => {
  it('three navigations within 100 ms publish one browser:state with the last address', async () => {
    vi.useFakeTimers()
    const { pages, states, viewOf } = createBrowserKit()
    const view = await viewOf('s1')
    await vi.advanceTimersByTimeAsync(500)
    const before = states('s1').length
    view.navigate('https://a.example/1')
    await vi.advanceTimersByTimeAsync(30)
    view.navigate('https://a.example/2')
    await vi.advanceTimersByTimeAsync(30)
    view.navigate('https://a.example/3')
    expect(states('s1')).toHaveLength(before)
    await vi.advanceTimersByTimeAsync(100)
    const fresh = states('s1').slice(before)
    expect(fresh).toHaveLength(1)
    expect(fresh[0]).toEqual({ sessionId: 's1', state: pages.state('s1') })
    expect(fresh[0]!.state.url).toBe('https://a.example/3')
    view.fire('title')
    await vi.advanceTimersByTimeAsync(100)
    expect(states('s1')).toHaveLength(before + 2)
  })

  it('every one of the events of B2.6 publishes', async () => {
    vi.useFakeTimers()
    const { states, viewOf } = createBrowserKit()
    const view = await viewOf('s1')
    await vi.advanceTimersByTimeAsync(500)
    for (const event of ['navigated', 'title', 'loading', 'loaded']) {
      const before = states('s1').length
      view.fire(event)
      await vi.advanceTimersByTimeAsync(150)
      expect(states('s1'), event).toHaveLength(before + 1)
    }
  })
})

describe('console (B2.9)', () => {
  it('keeps text of the arguments, cut at 500 characters, with the level of the call', async () => {
    const { pages, viewOf } = createBrowserKit()
    const view = await viewOf('s1')
    view.fire('console', { type: 'warning', args: [{ type: 'string', value: 'a' }, { type: 'object', description: 'Object' }, { type: 'number', value: 3 }] })
    view.console('log', 'x'.repeat(600))
    const page = await pages.ensure('s1')
    expect(page.console[0]).toEqual({ level: 'warning', text: 'a Object 3' })
    expect(page.console[1]!.text).toHaveLength(500)
  })
})

describe('a crashed page (T14)', () => {
  it('is closed, and the next tool result says so once', async () => {
    const { pages, host, viewOf } = createBrowserKit()
    const view = await viewOf('s1')
    view.fire('gone')
    expect(view.closed).toBe(true)
    expect(pages.state('s1').exists).toBe(false)
    const tools = browserTools(pages, 's1')
    const first = await tools.read_console({})
    expect(first.text.endsWith('Note: The page crashed and was closed.')).toBe(true)
    expect(host.views).toHaveLength(2)
    expect(host.views[1]!.loads).toEqual(['about:blank'])
    const second = await tools.read_console({})
    expect(second.text).toBe('No console messages.')
  })
})

// Slice 112b, B10 (decisions 1293-1297): two pages of one jar on one origin share one zoom in Electron; every tool action puts its own page's zoom back first,
// runs alone on its jar, and the other shown pages of the jar get theirs back after it.

const TWO_FRAMES = 'new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))'
const BUSY = 'The browser is busy with another session on this profile. Try again.'

/** Sessions s1 and s3 are both on profile p1: one jar. Both pages are on `https://a.example/`. */
async function twoPagesOfOneJar() {
  const kit = createBrowserKit()
  const a = await kit.viewOf('s1')
  const b = await kit.viewOf('s3')
  a.navigate('https://a.example/')
  b.navigate('https://a.example/')
  return { ...kit, a, b }
}

const deferred = <T = void>() => {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('act (T50 to T54, B10.3)', () => {
  it('T50: the page of the action gets its own zoom back first, and the shown page of the jar gets its zoom back after', async () => {
    const { pages, a, b } = await twoPagesOfOneJar()
    expect(pages.setBounds('s1', 'panel', { x: 10, y: 50, width: 640, height: 900 })).toBe('shown')
    expect(b.zoom()).toBe(0.5) // the zoom of one origin on one partition is shared: B sees A's
    const page = await pages.ensure('s3')
    const before = b.log.length
    let seen = -1
    await pages.act(page, async () => {
      seen = b.zoom()
      await b.send('Runtime.evaluate', { expression: 'fn' })
    })
    expect(seen).toBe(1)
    const own = b.log.slice(before)
    expect(own.slice(0, 3)).toEqual(['place parking 1280x800 zoom 1', 'Runtime.evaluate', 'Runtime.evaluate'])
    expect(b.sent.at(-2)!.params).toMatchObject({ expression: TWO_FRAMES, awaitPromise: true })
    expect(b.sent.at(-1)!.params).toEqual({ expression: 'fn' })
    expect(a.placements.at(-1)).toEqual({ window: 'main', bounds: { x: 10, y: 50, width: 640, height: 400 }, zoom: 0.5 })
    expect(a.zoom()).toBe(0.5)
  })

  it('T51: one action at a time per jar, in call order; another jar runs at once', async () => {
    const { pages } = await twoPagesOfOneJar()
    const first = deferred()
    const order: string[] = []
    const pageA = await pages.ensure('s1')
    const pageB = await pages.ensure('s3')
    const pageOther = await pages.ensure('s2')
    const one = pages.act(pageA, async () => {
      order.push('first start')
      await first.promise
      order.push('first end')
    })
    const two = pages.act(pageB, async () => void order.push('second'))
    const three = pages.act(pageB, async () => void order.push('third'))
    await pages.act(pageOther, async () => void order.push('other jar'))
    await new Promise((r) => setTimeout(r, 0))
    expect(order).toEqual(['first start', 'other jar'])
    first.resolve()
    await Promise.all([one, two, three])
    expect(order).toEqual(['first start', 'other jar', 'first end', 'second', 'third'])
  })

  it('T52: a call that waited 20,000 ms rejects as busy, its action never runs, and it leaves the queue', async () => {
    vi.useFakeTimers()
    const { pages } = await twoPagesOfOneJar()
    const pageA = await pages.ensure('s1')
    const pageB = await pages.ensure('s3')
    const never = deferred()
    void pages.act(pageA, () => never.promise)
    let ran = false
    const waiting = pages.act(pageB, async () => void (ran = true))
    const outcome = waiting.then(
      () => 'resolved',
      (error: Error) => error.message
    )
    let settled = false
    void outcome.then(() => (settled = true))
    await vi.advanceTimersByTimeAsync(19_999)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(await outcome).toBe(BUSY)
    expect(ran).toBe(false)
    let third = false
    const later = pages.act(pageB, async () => void (third = true))
    never.resolve()
    await later
    expect(third).toBe(true)
    expect(ran).toBe(false)
  })

  it('T53: a re-zoom that throws, or a restore that throws, never stops the action or its result', async () => {
    const { pages, a, b } = await twoPagesOfOneJar()
    expect(pages.setBounds('s1', 'panel', { x: 0, y: 0, width: 640, height: 400 })).toBe('shown')
    const pageB = await pages.ensure('s3')
    const place = b.place.bind(b)
    b.place = () => {
      throw new Error('The main window is not open.')
    }
    expect(await pages.act(pageB, async () => 'value')).toBe('value')
    b.place = place
    a.place = () => {
      throw new Error('The main window is not open.')
    }
    expect(await pages.act(pageB, async () => 'again')).toBe('again')
  })

  it('T54: an action that rejects still restores the shown page, releases the jar and rejects with its own error', async () => {
    const { pages, a } = await twoPagesOfOneJar()
    expect(pages.setBounds('s1', 'panel', { x: 10, y: 50, width: 640, height: 900 })).toBe('shown')
    const pageB = await pages.ensure('s3')
    const failing = pages.act(pageB, async () => {
      throw new Error('boom')
    })
    const next = pages.act(pageB, async () => 'next ran')
    await expect(failing).rejects.toThrow('boom')
    expect(await next).toBe('next ran')
    expect(a.zoom()).toBe(0.5)
    expect(a.placements.at(-1)).toEqual({ window: 'main', bounds: { x: 10, y: 50, width: 640, height: 400 }, zoom: 0.5 })
  })

  it('the page records its jar partition', async () => {
    const { pages } = await twoPagesOfOneJar()
    expect((await pages.ensure('s1')).jar).toBe('persist:claunes-browser-profile-p1')
    expect((await pages.ensure('s2')).jar).toBe('persist:claunes-browser-profile-p2')
    expect((await pages.ensure('chat')).jar).toBe('persist:claunes-browser-account-a1')
  })
})

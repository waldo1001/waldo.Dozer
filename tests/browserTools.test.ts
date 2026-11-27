import { afterEach, describe, expect, it, vi } from 'vitest'
import { browserTools, READ_PAGE_SCRIPT } from '../src/main/browser/tools'
import { REMOVE_POINTER, pointerScript } from '../src/main/browser/pointer'
import { createBrowserKit } from './fakes/fakeBrowserHost'

// Slice 112a, B4: the twelve tools, on the fake host.

afterEach(() => vi.useRealTimers())

// Slice 112b (B10.4): every tool but read_console first puts its page's zoom back and waits two frames, so each action starts with one
// Runtime.evaluate of its own that these tests step over.
const REZOOM_FRAMES = 'new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))'
const onlyTheFrameWait = (view: { sent: Array<{ method: string; params: Record<string, unknown> }> }, start: number): boolean =>
  view.sent.slice(start).every((s) => s.method === 'Runtime.evaluate' && s.params['expression'] === REZOOM_FRAMES)

async function setup() {
  const kit = createBrowserKit({ pointerColors: () => ({ fill: '#112233', outline: '#445566' }) })
  const view = await kit.viewOf('s1')
  const tools = browserTools(kit.pages, 's1')
  return { ...kit, view, tools }
}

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

describe('a session without a browser', () => {
  it('every tool answers the refusal as an error and throws nothing', async () => {
    const { pages } = createBrowserKit()
    const tools = browserTools(pages, 'nobody')
    for (const name of Object.keys(tools) as Array<keyof typeof tools>) {
      expect(await tools[name]({})).toEqual({ text: 'The browser is not available for this session.', isError: true })
    }
    expect(Object.keys(tools)).toHaveLength(12)
  })
})

describe('click (T17)', () => {
  it('waits two frames, moves, presses and releases at the coordinates', async () => {
    const { view, tools } = await setup()
    const start = view.sent.length
    const result = await tools.click({ x: 100, y: 60 })
    expect(result).toEqual({ text: 'Clicked at (100, 60).' })
    const sent = view.sent.slice(start)
    // The first two are the frame waits of `act` (B10.3) and of the click itself (B4.5).
    expect(sent.map((s) => s.method)).toEqual(['Runtime.evaluate', 'Runtime.evaluate', 'Input.dispatchMouseEvent', 'Input.dispatchMouseEvent', 'Input.dispatchMouseEvent'])
    expect(sent[1]!.params).toMatchObject({ expression: 'new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))', awaitPromise: true })
    expect(sent.slice(2).map((s) => s.params)).toEqual([
      { type: 'mouseMoved', x: 100, y: 60 },
      { type: 'mousePressed', x: 100, y: 60, button: 'left', clickCount: 1 },
      { type: 'mouseReleased', x: 100, y: 60, button: 'left', clickCount: 1 }
    ])
  })

  it('T7: a point outside 1280 x the page height is an error and sends nothing; the last row of the page clicks', async () => {
    const { pages, view, tools } = await setup()
    expect(pages.setBounds('s1', 'panel', { x: 0, y: 0, width: 640, height: 500 })).toBe('shown') // a page of 1280x1000
    const start = view.sent.length
    for (const [x, y] of [[1280, 0], [0, 1000], [-1, 0], [0, -1], [Infinity, 1]] as const) {
      expect(await tools.click({ x, y })).toEqual({ text: 'Coordinates must be inside the 1280x1000 page.', isError: true })
    }
    expect(onlyTheFrameWait(view, start)).toBe(true) // nothing of its own: only the frame wait of `act`
    expect(await tools.click({ x: 1279, y: 999 })).toEqual({ text: 'Clicked at (1279, 999).' })
    expect(await tools.click({ x: 10, y: 999 })).toEqual({ text: 'Clicked at (10, 999).' })
  })

  it('a page never shown is 1280x800 for the click', async () => {
    const { tools } = await setup()
    expect(await tools.click({ x: 0, y: 800 })).toEqual({ text: 'Coordinates must be inside the 1280x800 page.', isError: true })
  })
})

describe('the pointer (T12, T13, T14)', () => {
  const evals = (view: { sent: Array<{ method: string; params: Record<string, unknown> }> }, start: number) =>
    view.sent.slice(start).filter((s) => s.method === 'Runtime.evaluate').map((s) => String(s.params['expression']))

  it('T12: a shown page gets the pointer evaluate after the two frames and before the three mouse events; a parked page none', async () => {
    const { pages, view, tools } = await setup()
    expect(pages.setBounds('s1', 'panel', { x: 0, y: 0, width: 640, height: 500 })).toBe('shown')
    const start = view.sent.length
    expect(await tools.click({ x: 5, y: 5 })).toEqual({ text: 'Clicked at (5, 5).' })
    const sent = view.sent.slice(start)
    expect(sent.map((s) => s.method)).toEqual(['Runtime.evaluate', 'Runtime.evaluate', 'Runtime.evaluate', 'Input.dispatchMouseEvent', 'Input.dispatchMouseEvent', 'Input.dispatchMouseEvent'])
    expect(sent[2]!.params['expression']).toBe(pointerScript(5, 5, { fill: '#112233', outline: '#445566' }))
    expect(sent[2]!.params).toMatchObject({ awaitPromise: true })
    pages.setBounds('s1', 'panel', null)
    const parkedStart = view.sent.length
    await tools.click({ x: 5, y: 5 })
    expect(view.sent.slice(parkedStart).map((s) => s.method)).toEqual(['Runtime.evaluate', 'Runtime.evaluate', 'Input.dispatchMouseEvent', 'Input.dispatchMouseEvent', 'Input.dispatchMouseEvent'])
  })

  it('T13: a pointer evaluate that rejects still lets the click go', async () => {
    const { pages, view, tools } = await setup()
    pages.setBounds('s1', 'panel', { x: 0, y: 0, width: 640, height: 500 })
    view.answers.set('Runtime.evaluate', (params: Record<string, unknown>) => {
      if (String(params['expression']).includes('claunes.pointer')) throw new Error('boom')
      return { result: {} }
    })
    const start = view.sent.length
    expect(await tools.click({ x: 5, y: 5 })).toEqual({ text: 'Clicked at (5, 5).' })
    expect(view.sent.slice(start).filter((s) => s.method === 'Input.dispatchMouseEvent')).toHaveLength(3)
  })

  it('T14: screenshot removes the pointer before it captures', async () => {
    const { pages, view, tools } = await setup()
    pages.setBounds('s1', 'panel', { x: 0, y: 0, width: 640, height: 500 })
    const start = view.sent.length
    await tools.screenshot({})
    expect(evals(view, start)).toContain(REMOVE_POINTER)
    expect(view.captures).toHaveLength(1)
  })
})

describe('screenshot (T18, T7)', () => {
  it('T7: captures 1280 x the page height (the view resized, not a CDP clip) and returns the picture then a line', async () => {
    const { pages, view, tools } = await setup()
    expect(pages.setBounds('s1', 'panel', { x: 0, y: 0, width: 640, height: 500 })).toBe('shown') // zoom 0.5, a page of 1280x1000
    view.captureData = 'QUJD'
    const result = await tools.screenshot({})
    expect(view.captures).toEqual([{ width: 1280, height: 1000 }])
    expect(view.sentTo('Page.captureScreenshot')).toEqual([])
    expect(result.image).toBe('QUJD')
    expect(result.text).toBe('Screenshot of about:blank (1280x1000).')
    expect(result.isError).toBeUndefined()
  })

  it('a page parked at its last height is captured at that height; one never shown at 800', async () => {
    const { pages, view, tools } = await setup()
    await tools.screenshot({})
    pages.setBounds('s1', 'panel', { x: 0, y: 0, width: 640, height: 500 })
    pages.setBounds('s1', 'panel', null)
    await tools.screenshot({})
    expect(view.captures).toEqual([{ width: 1280, height: 800 }, { width: 1280, height: 1000 }])
  })

  it('a capture that gives nothing is an error result', async () => {
    const { view, tools } = await setup()
    view.captureData = null
    expect(await tools.screenshot({})).toEqual({ text: 'The screenshot failed.', isError: true })
  })
})

describe('read_page (T19)', () => {
  it('formats the url, title, text and numbered elements', async () => {
    const { view, tools } = await setup()
    view.evaluate(READ_PAGE_SCRIPT, {
      url: 'https://a.example/',
      title: 'A page',
      text: 'Hello\nworld',
      cut: true,
      elements: [
        { role: 'button', name: 'Go', x: 100, y: 60, off: false },
        { role: 'a', name: 'More', x: 50, y: 1900, off: true }
      ]
    })
    const result = await tools.read_page({})
    expect(result.text).toBe(
      [
        'Size: 1280x800',
        'URL: https://a.example/',
        'Title: A page',
        '',
        'Text:',
        'Hello',
        'world',
        '(text cut at 20,000 characters)',
        '',
        'Elements:',
        '1. button "Go" at (100, 60)',
        '2. a "More" at (50, 1900) (off screen, scroll first)'
      ].join('\n')
    )
    expect(view.sentTo('Runtime.evaluate').at(-1)).toMatchObject({ expression: READ_PAGE_SCRIPT, returnByValue: true })
  })

  it('T7: starts with Size: 1280x<height> on its own line, before URL:', async () => {
    const { pages, view, tools } = await setup()
    pages.setBounds('s1', 'panel', { x: 0, y: 0, width: 640, height: 500 })
    view.evaluate(READ_PAGE_SCRIPT, { url: 'https://a.example/', title: 'T', text: 'Hi', cut: false, elements: [] })
    expect((await tools.read_page({})).text.startsWith('Size: 1280x1000\nURL: https://a.example/')).toBe(true)
  })

  it('without a cut and without elements', async () => {
    const { view, tools } = await setup()
    view.evaluate(READ_PAGE_SCRIPT, { url: 'https://a.example/', title: 'T', text: 'Hi', cut: false, elements: [] })
    expect((await tools.read_page({})).text).toBe('Size: 1280x800\nURL: https://a.example/\nTitle: T\n\nText:\nHi\n\nElements: none')
  })

  it('the script reads at most 200 elements and 20,000 characters, as the spec says', () => {
    expect(READ_PAGE_SCRIPT).toContain('20000')
    expect(READ_PAGE_SCRIPT).toContain('200')
    expect(READ_PAGE_SCRIPT).toContain('a[href], button, input, select, textarea, [role="button"], [role="link"], [contenteditable="true"]')
    expect(READ_PAGE_SCRIPT).toContain('getBoundingClientRect')
  })
})

describe('type (T20)', () => {
  it('over 10,000 characters is an error and sends nothing', async () => {
    const { view, tools } = await setup()
    const start = view.sent.length
    expect(await tools.type({ text: 'a'.repeat(10_001) })).toEqual({ text: 'Text is longer than 10,000 characters.', isError: true })
    expect(onlyTheFrameWait(view, start)).toBe(true) // nothing of its own: only the frame wait of `act`
  })
  it('inserts the text', async () => {
    const { view, tools } = await setup()
    expect(await tools.type({ text: 'abc' })).toEqual({ text: 'Typed 3 characters.' })
    expect(view.sentTo('Input.insertText')).toEqual([{ text: 'abc' }])
    expect(await tools.type({ text: 'a'.repeat(10_000) })).toEqual({ text: 'Typed 10000 characters.' })
  })
})

describe('press_key (T21)', () => {
  it('Enter is a keyDown with the code, the virtual key and a carriage return, then a keyUp without the text', async () => {
    const { view, tools } = await setup()
    expect(await tools.press_key({ key: 'Enter' })).toEqual({ text: 'Pressed Enter.' })
    expect(view.sentTo('Input.dispatchKeyEvent')).toEqual([
      { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' },
      { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }
    ])
  })
  it('Space has the key " " and the text of one space; ArrowDown has no text', async () => {
    const { view, tools } = await setup()
    await tools.press_key({ key: 'Space' })
    await tools.press_key({ key: 'ArrowDown' })
    const sent = view.sentTo('Input.dispatchKeyEvent')
    expect(sent[0]).toEqual({ type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' })
    expect(sent[1]).toEqual({ type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 })
    expect(sent[2]).toEqual({ type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 })
  })
  it('an unknown key lists the known ones and sends nothing', async () => {
    const { view, tools } = await setup()
    const start = view.sent.length
    const result = await tools.press_key({ key: 'F5' })
    expect(result.isError).toBe(true)
    expect(result.text.startsWith('Unknown key. Use one of: Enter, Tab,')).toBe(true)
    expect(result.text.endsWith('PageDown, Space.')).toBe(true)
    expect(onlyTheFrameWait(view, start)).toBe(true) // nothing of its own: only the frame wait of `act`
  })
})

describe('scroll (T22)', () => {
  it('more than 5,000 either way is an error', async () => {
    const { view, tools } = await setup()
    const start = view.sent.length
    expect(await tools.scroll({ dy: 6000 })).toEqual({ text: 'Scroll by at most 5,000 pixels.', isError: true })
    expect(await tools.scroll({ dy: 0, dx: -5001 })).toEqual({ text: 'Scroll by at most 5,000 pixels.', isError: true })
    expect(onlyTheFrameWait(view, start)).toBe(true) // nothing of its own: only the frame wait of `act`
  })
  it('wheels at the middle of the page, waits two frames and reports where the page is', async () => {
    const { view, tools } = await setup()
    view.evaluate('scrollY', { x: 0, y: 600 })
    const result = await tools.scroll({ dy: 600 })
    expect(view.sentTo('Input.dispatchMouseEvent')).toEqual([{ type: 'mouseWheel', x: 640, y: 400, deltaX: 0, deltaY: 600 }])
    expect(result).toEqual({ text: 'Scrolled. The page is at (0, 600).' })
    const methods = view.sent.map((s) => s.method)
    expect(methods.slice(-3)).toEqual(['Input.dispatchMouseEvent', 'Runtime.evaluate', 'Runtime.evaluate'])
  })
})

describe('run_javascript (T23)', () => {
  it('a long value is cut at 20,000 characters', async () => {
    const { view, tools } = await setup()
    view.answers.set('Runtime.evaluate', { result: { value: 'x'.repeat(30_000) } })
    const result = await tools.run_javascript({ code: '1' })
    expect(result.text).toBe(`${JSON.stringify('x'.repeat(30_000)).slice(0, 20_000)}\n(cut at 20,000 characters)`)
    expect(result.text.endsWith('(cut at 20,000 characters)')).toBe(true)
    expect(view.sentTo('Runtime.evaluate').at(-1)).toMatchObject({ expression: '1', awaitPromise: true, returnByValue: true, userGesture: true, timeout: 10_000 })
  })
  it('an exception is an error with its description, else its text', async () => {
    const { view, tools } = await setup()
    view.answers.set('Runtime.evaluate', { exceptionDetails: { text: 'Uncaught', exception: { description: 'ReferenceError: x is not defined' } } })
    expect(await tools.run_javascript({ code: 'x' })).toEqual({ text: 'ReferenceError: x is not defined', isError: true })
    view.answers.set('Runtime.evaluate', { exceptionDetails: { text: 'Uncaught' } })
    expect(await tools.run_javascript({ code: 'x' })).toEqual({ text: 'Uncaught', isError: true })
  })
  it('a value is JSON; undefined is the word undefined', async () => {
    const { view, tools } = await setup()
    view.answers.set('Runtime.evaluate', { result: { value: { a: [1, 2] } } })
    expect((await tools.run_javascript({ code: '1' })).text).toBe('{"a":[1,2]}')
    view.answers.set('Runtime.evaluate', { result: { type: 'undefined' } })
    expect((await tools.run_javascript({ code: '1' })).text).toBe('undefined')
  })
})

describe('read_console (T24)', () => {
  it('lists the last 200 of 205 messages, oldest first', async () => {
    const { view, tools } = await setup()
    for (let i = 1; i <= 205; i++) view.console(i % 2 ? 'log' : 'error', `m${i}`)
    const lines = (await tools.read_console({})).text.split('\n')
    expect(lines).toHaveLength(200)
    expect(lines[0]).toBe('error: m6')
    expect(lines[199]).toBe('log: m205')
  })
  it('says so when there is none', async () => {
    const { tools } = await setup()
    expect((await tools.read_console({})).text).toBe('No console messages.')
  })
})

describe('notes (B4.1)', () => {
  it('are added to the result as "Note: ..." once and then forgotten', async () => {
    const { pages, tools } = await setup()
    const page = await pages.ensure('s1')
    page.notes.push('first', 'second')
    expect((await tools.read_console({})).text).toBe('No console messages.\n\nNote: first\n\nNote: second')
    expect((await tools.read_console({})).text).toBe('No console messages.')
  })
  it('also follow an error result', async () => {
    const { pages, tools } = await setup()
    const page = await pages.ensure('s1')
    page.notes.push('n')
    expect(await tools.navigate({ url: 'ftp://x' })).toEqual({ text: 'Only http and https addresses can be opened.\n\nNote: n', isError: true })
  })
})

// Slice 112b, B10.4 (decisions 1293-1297): every tool but read_console goes through `act`.

const FRAMES = 'new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))'
const BUSY = 'The browser is busy with another session on this profile. Try again.'

async function twoPagesOfOneJar() {
  const kit = createBrowserKit()
  const a = await kit.viewOf('s1')
  const b = await kit.viewOf('s3')
  a.navigate('https://a.example/')
  b.navigate('https://a.example/')
  const toolsB = browserTools(kit.pages, 's3')
  return { ...kit, a, b, toolsB }
}

describe('shared zoom and the queue in the tools (T55, T56)', () => {
  it('T55: a click puts its own zoom back first, then waits two frames, then runs its own frames and the three mouse events', async () => {
    const { pages, b, toolsB } = await twoPagesOfOneJar()
    expect(pages.setBounds('s1', 'panel', { x: 10, y: 50, width: 640, height: 900 })).toBe('shown')
    expect(b.zoom()).toBe(0.5)
    const start = b.log.length
    const start2 = b.sent.length
    expect(await toolsB.click({ x: 5, y: 5 })).toEqual({ text: 'Clicked at (5, 5).' })
    expect(b.log.slice(start, start + 2)).toEqual(['place parking 1280x800 zoom 1', 'Runtime.evaluate'])
    const sent = b.sent.slice(start2)
    expect(sent.map((s) => s.method)).toEqual(['Runtime.evaluate', 'Runtime.evaluate', 'Input.dispatchMouseEvent', 'Input.dispatchMouseEvent', 'Input.dispatchMouseEvent'])
    expect(sent[0]!.params).toMatchObject({ expression: FRAMES, awaitPromise: true })
    expect(sent[1]!.params).toMatchObject({ expression: FRAMES, awaitPromise: true })
  })

  it('T55: read_console answers at once while an action of its jar is held, and sends no place', async () => {
    const { pages, b, toolsB } = await twoPagesOfOneJar()
    const pageA = await pages.ensure('s1')
    let release!: () => void
    const held = pages.act(pageA, () => new Promise<void>((resolve) => (release = resolve)))
    const placed = b.placements.length
    const sent = b.sent.length
    expect(await toolsB.read_console({})).toEqual({ text: 'No console messages.' })
    expect(b.placements).toHaveLength(placed)
    expect(b.sent).toHaveLength(sent)
    release()
    await held
  })

  it('T56: a tool that waited 20,000 ms for its jar is a busy error and loads nothing', async () => {
    vi.useFakeTimers()
    const { pages, b, toolsB } = await twoPagesOfOneJar()
    const pageA = await pages.ensure('s1')
    const never = new Promise<void>(() => undefined)
    void pages.act(pageA, () => never)
    const pending = toolsB.navigate({ url: 'https://b.example/' })
    await vi.advanceTimersByTimeAsync(20_000)
    expect(await pending).toEqual({ text: BUSY, isError: true })
    expect(b.loads).toEqual(['about:blank'])
  })
})

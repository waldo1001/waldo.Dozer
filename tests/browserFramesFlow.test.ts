import { describe, expect, it } from 'vitest'
import { locateScript } from '../src/main/browser/elements'
import { READ_PAGE_SCRIPT, type ReadValue } from '../src/main/browser/readPage'
import { registeredBrowserTools } from '../src/main/browser/server'
import { waitScript } from '../src/main/browser/wait'
import { setup } from './fakes/browserToolKit'

// Slice 143 (T2, T3): the whole case of issue #20 on the fake host: open a page whose app lives in a frame, wait for it, read it, untick a checkbox
// in a column that is scrolled out of view; and which tools a session is offered.

const grid: ReadValue = {
  url: 'http://127.0.0.1:8765/',
  title: 'Users',
  password: false,
  dialogs: [],
  frames: [{ n: 1, src: 'http://127.0.0.1:8765/app.html', readable: true, x: 0, y: 0, w: 1280, h: 800 }],
  texts: [{ frame: 1, text: 'USER.J' }],
  cut: false,
  elements: [{ n: 12, role: 'checkbox', name: 'Register Time', row: 'USER.J', state: 'checked', x: 436, y: 342, frame: 1, off: true, dialog: 0, value: null, invalid: false, message: '' }],
  total: 1,
  grids: [],
  inert: 0
}

describe('T2: navigate, read_page, click and wait_for on the fixture case', () => {
  it('four calls in turn, each answering its own line', async () => {
    const { view, tools } = await setup()
    view.outcome = { kind: 'loaded', title: 'Users' }
    view.evaluate(READ_PAGE_SCRIPT, grid)
    view.evaluate(waitScript('USER.J'), true)
    view.evaluate(locateScript(12, true), { kind: 'ok', x: 436, y: 342, label: 'checkbox "Register Time" in row "USER.J"' })
    view.evaluate(waitScript('Saving'), false)

    const opened = await tools.navigate({ url: 'example.com', waitFor: 'USER.J' })
    expect(opened.isError).toBeUndefined()
    expect(opened.text.endsWith('Found "USER.J" after 0 s.')).toBe(true)

    const read = await tools.read_page({})
    expect(read.text).toMatch(/^12\. checkbox "Register Time" in row "USER\.J" \[checked\] at \(.*\) \(frame 1\) \(off screen\)$/m)

    const clicked = await tools.click({ element: 12 })
    expect(clicked.isError).toBeUndefined()
    expect(clicked.text.startsWith('Clicked checkbox "Register Time" in row "USER.J" at (436, 342).')).toBe(true)

    expect(await tools.wait_for({ gone: 'Saving' })).toEqual({ text: '"Saving" is gone after 0 s.' })
  })
})

describe('T3: the tools a session is offered', () => {
  it('read holds read_page and wait_for; action holds click, type, scroll, navigate and run_javascript', () => {
    expect(registeredBrowserTools('read')).toEqual(expect.arrayContaining(['read_page', 'wait_for']))
    expect(registeredBrowserTools('action')).toEqual(expect.arrayContaining(['click', 'type', 'scroll', 'navigate', 'run_javascript']))
  })
})

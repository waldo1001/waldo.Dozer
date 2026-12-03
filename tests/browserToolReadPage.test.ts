import { describe, expect, it } from 'vitest'
import { READ_PAGE_SCRIPT, formatRead, type ReadValue } from '../src/main/browser/readPage'
import { BROWSER_TOOL_LIST } from '../src/main/browser/toolset'
import { setup } from './fakes/browserToolKit'

// Slice 112a B4, moved in slice 138 (B6), rewritten in slice 139 (B3): read_page.

const value = (over: Partial<ReadValue> = {}): ReadValue => ({
  url: 'https://a.example/',
  title: 'A page',
  password: false,
  dialogs: [],
  frames: [],
  texts: [{ frame: 0, text: 'Hello' }],
  cut: false,
  elements: [{ n: 1, role: 'button', name: 'Go', row: '', state: '', x: 100, y: 60, frame: 0, off: false, dialog: 0, value: null, invalid: false, message: '' }],
  total: 1,
  grids: [],
  inert: 0,
  ...over
})

describe('read_page', () => {
  it('T7: sends the script once and answers formatRead, with the sign-in hint on a sign-in address', async () => {
    const { view, tools } = await setup()
    const v = value({ url: 'https://login.microsoftonline.com/x' })
    view.currentUrl = 'https://a.example/' // the answer's own address decides, not the view's
    view.evaluate(READ_PAGE_SCRIPT, v)
    const before = view.sentTo('Runtime.evaluate').filter((p) => p['expression'] === READ_PAGE_SCRIPT).length
    const result = await tools.read_page({})
    expect(result.text).toBe(formatRead(v, 800, true))
    const sent = view.sentTo('Runtime.evaluate').filter((p) => p['expression'] === READ_PAGE_SCRIPT)
    expect(sent).toHaveLength(before + 1)
    expect(sent.at(-1)).toMatchObject({ expression: READ_PAGE_SCRIPT, returnByValue: true })
  })

  it('a password field makes it a sign-in page too', async () => {
    const { view, tools } = await setup()
    const v = value({ password: true })
    view.evaluate(READ_PAGE_SCRIPT, v)
    expect((await tools.read_page({})).text).toBe(formatRead(v, 800, true))
  })

  it('starts with Size: 1280x<height> on its own line, before URL:', async () => {
    const { pages, view, tools } = await setup()
    pages.setBounds('s1', 'panel', { x: 0, y: 0, width: 640, height: 500 })
    view.evaluate(READ_PAGE_SCRIPT, value())
    expect((await tools.read_page({})).text.startsWith('Size: 1280x1000\nURL: https://a.example/')).toBe(true)
  })

  it('T8: an exception is the error of today', async () => {
    const { view, tools } = await setup()
    view.answers.set('Runtime.evaluate', { exceptionDetails: {} })
    expect(await tools.read_page({})).toEqual({ text: 'The page could not be read.', isError: true })
  })

  it('T9: description and kind', () => {
    const tool = BROWSER_TOOL_LIST.find((t) => t.name === 'read_page')!
    expect(tool.kind).toBe('read')
    expect(tool.description).toBe(
      'Read the page and its frames: address, title, whether it asks for a sign-in, open dialogs, the fields the page marks invalid, visible text, numbered links, buttons and fields with their state, value and coordinates, and numbered grids.'
    )
  })
})

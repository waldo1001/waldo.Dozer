import { describe, expect, it } from 'vitest'
import { READ_PAGE_SCRIPT } from '../src/main/browser/tools'
import { setup } from './fakes/browserToolKit'

// Slice 112a B4, moved in slice 138 (B6): read_page.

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

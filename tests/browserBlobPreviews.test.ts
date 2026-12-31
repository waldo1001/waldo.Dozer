import { describe, expect, it } from 'vitest'
import { READ_PAGE_SCRIPT, formatRead, type ReadValue } from '../src/main/browser/readPage'
import { blobSite, openableUrl, tabLabel } from '../src/shared/browser'
import { createBrowserKit, FakeDownload, type FakeView } from './fakes/fakeBrowserHost'
import { FakeNode, runRead } from './fakes/fakeDom'

// Slice 256: previews a web page makes itself (blob:). Nothing here loads a page.

const DOWNLOADS = { s1: '/tmp/dozer-browser-test-never-made/downloads' }
const noFs = { exists: () => false, mkdir: () => undefined, removeDir: () => undefined }
const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))
const ID = '42bb4eef-9812-4382-866c-697421c18cf7'
const PREVIEW = `blob:https://a.example/${ID}`

/** Tab 1 of `s1` and its view. */
async function one(over: Parameters<typeof createBrowserKit>[0] = {}) {
  const kit = createBrowserKit(over)
  const page = await kit.pages.ensure('s1')
  return { ...kit, page, view: page.view as FakeView }
}

describe('the site of a blob: address (T1, T2)', () => {
  it('T1: the host, with its port, of the http or https site that made it', () => {
    expect(blobSite('blob:https://a.example/1')).toBe('a.example')
    expect(blobSite('blob:https://a.example:8443/1')).toBe('a.example:8443')
    expect(blobSite('blob:http://127.0.0.1:8765/1')).toBe('127.0.0.1:8765')
  })

  it('T2: null for every other address', () => {
    for (const url of ['blob:null/1', 'blob:file:///x', 'blob:blob:https://a.example/1', 'https://a.example/', 'data:text/html,x', '', 'not a url']) expect(blobSite(url), url).toBeNull()
  })
})

describe('what a page may open (T3 to T6)', () => {
  it('T3: a tab for a blob: of a site; none for one without a site', async () => {
    const kit = await one()
    expect(kit.view.askTab('blob:https://a.example/1')).toBe(true)
    const before = kit.pages.state('s1')
    expect(kit.view.askTab('blob:null/1')).toBe(false)
    expect(kit.view.askTab('blob:file:///x')).toBe(false)
    expect(kit.pages.state('s1')).toEqual(before)
  })

  it('T4: the leave guard lets a blob: of a site load and stops one without a site', async () => {
    const kit = await one()
    kit.view.fire('will-leave', 'blob:https://a.example/1')
    await settle()
    expect(kit.view.stopped).toBe(0)
    kit.view.fire('will-leave', 'blob:null/1')
    await settle()
    expect(kit.view.stopped).toBe(1)
  })

  it('T5: a blob: navigation is counted, so it is not ended by the stop of the address before it', async () => {
    const kit = await one()
    kit.view.fire('will-leave', 'foo://x')
    kit.view.fire('will-leave', 'blob:https://a.example/1')
    await settle()
    expect(kit.view.stopped).toBe(0)
  })

  it('T6: the toolbar and the tools stay closed', () => {
    expect(openableUrl('blob:https://a.example/1')).toBeNull()
  })
})

describe('the name of the tab (T7, T8)', () => {
  it('T7: a title that is only the address or its id gives the site', () => {
    for (const title of [ID, PREVIEW, '']) expect(tabLabel({ title, url: PREVIEW }), title).toBe('a.example')
    expect(tabLabel({ title: ID, url: `${PREVIEW}#page=2` })).toBe('a.example')
  })

  it('T8: a real title stays, and an http address keeps its rule', () => {
    expect(tabLabel({ title: 'Invoice 4711', url: PREVIEW })).toBe('Invoice 4711')
    expect(tabLabel({ title: 'f.pdf', url: 'https://a.example/f.pdf' })).toBe('f.pdf')
  })
})

describe('the download bar (T9)', () => {
  it('T9: a blob: file names the site that made it, a data: file none', async () => {
    const kit = await one({ downloadDirs: DOWNLOADS, fs: noFs })
    kit.view.onDownload(new FakeDownload('a.pdf', 10, 'blob:https://a.example:8443/1'), kit.view)
    kit.view.onDownload(new FakeDownload('b.txt', 10, 'data:text/plain,x'), kit.view)
    expect(kit.pages.state('s1').downloads.map((d) => ({ name: d.name, site: d.site }))).toEqual([
      { name: 'a.pdf', site: 'a.example:8443' },
      { name: 'b.txt', site: '' }
    ])
  })
})

describe('read_page on a PDF (T10 to T12)', () => {
  const value: ReadValue = { url: 'blob:https://a.example/1', title: '', password: false, dialogs: [], frames: [], texts: [], cut: false, elements: [], total: 0, grids: [], inert: 0 }

  it('T10: says to use screenshot instead of the text', () => {
    expect(formatRead({ ...value, pdf: true }, 800, false)).toBe(
      [
        'Size: 1280x800',
        'URL: blob:https://a.example/1',
        'Title: ',
        'Sign-in: no',
        '',
        'Text:',
        'This tab shows a PDF; its text cannot be read here. Use screenshot to see it.',
        '',
        'Elements: none'
      ].join('\n')
    )
  })

  it('T11: without the field the line is absent', () => {
    expect(formatRead(value, 800, false)).not.toContain('This tab shows a PDF')
  })

  it('T12: an ordinary page has no pdf field', () => {
    expect('pdf' in runRead([new FakeNode('p', {}, 'Hello')])).toBe(false)
  })
})

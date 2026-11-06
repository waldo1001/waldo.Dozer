import { afterEach, describe, expect, it, vi } from 'vitest'
import { handleCopy, installCleanCopy } from '../src/renderer/src/copy/installCleanCopy'

/** Plain-object stand-ins with only the members handleCopy reads. */
interface FakeNode {
  nodeType: number
  nodeName: string
  localName?: string
  parentNode: FakeNode | null
  parentElement?: FakeNode | null
  classList?: { contains(c: string): boolean }
  childNodes: FakeNode[]
  attributes?: { name: string; value: string }[]
  textContent?: string
  isContentEditable?: boolean
}

function fakeEl(tag: string, classes: string[] = [], parent: FakeNode | null = null, children: FakeNode[] = []): FakeNode {
  const n: FakeNode = {
    nodeType: 1,
    nodeName: tag.toUpperCase(),
    localName: tag,
    parentNode: parent,
    parentElement: parent,
    classList: { contains: (c) => classes.includes(c) },
    childNodes: children,
    attributes: classes.length > 0 ? [{ name: 'class', value: classes.join(' ') }] : []
  }
  for (const c of children) {
    c.parentNode = n
    c.parentElement = n
  }
  return n
}
const fakeText = (text: string): FakeNode => ({
  nodeType: 3,
  nodeName: '#text',
  parentNode: null,
  childNodes: [],
  textContent: text
})

interface Setup {
  event: { defaultPrevented: boolean; clipboardData: { setData: ReturnType<typeof vi.fn> } | null; preventDefault: ReturnType<typeof vi.fn> }
  doc: Document
  setData: ReturnType<typeof vi.fn>
}

function setup(opts: { active?: FakeNode; collapsed?: boolean; clone?: () => FakeNode; defaultPrevented?: boolean; noClipboard?: boolean } = {}): Setup {
  const body = fakeEl('body')
  const p = fakeEl('p', [], body, [fakeText('hello')])
  body.childNodes = [p]
  const setData = vi.fn()
  const range = {
    commonAncestorContainer: p,
    cloneContents: opts.clone ?? (() => ({ nodeType: 11, nodeName: '#document-fragment', parentNode: null, childNodes: [fakeEl('p', [], null, [fakeText('hello')])] }))
  }
  const selection = {
    isCollapsed: opts.collapsed ?? false,
    rangeCount: 1,
    getRangeAt: () => range,
    toString: () => 'hello'
  }
  const doc = {
    activeElement: opts.active ?? body,
    body,
    getSelection: () => selection
  } as unknown as Document
  const event = {
    defaultPrevented: opts.defaultPrevented ?? false,
    clipboardData: opts.noClipboard ? null : { setData },
    preventDefault: vi.fn()
  }
  return { event, doc, setData }
}

const run = (s: Setup): void => handleCopy(s.event as unknown as ClipboardEvent, s.doc)

afterEach(() => vi.restoreAllMocks())

describe('handleCopy', () => {
  it('T18 writes plain text then clean html and prevents the default', () => {
    const s = setup()
    run(s)
    expect(s.setData).toHaveBeenCalledTimes(2)
    expect(s.setData.mock.calls[0]).toEqual(['text/plain', 'hello'])
    expect(s.setData.mock.calls[1]?.[0]).toBe('text/html')
    expect(String(s.setData.mock.calls[1]?.[1]).startsWith('<meta charset="utf-8"><p>')).toBe(true)
    expect(s.event.preventDefault).toHaveBeenCalledTimes(1)
  })

  it('T19 does nothing when the event is already prevented', () => {
    const s = setup({ defaultPrevented: true })
    run(s)
    expect(s.setData).not.toHaveBeenCalled()
    expect(s.event.preventDefault).not.toHaveBeenCalled()
  })

  it('T20 does nothing without clipboardData', () => {
    const s = setup({ noClipboard: true })
    run(s)
    expect(s.event.preventDefault).not.toHaveBeenCalled()
  })

  it('T21 leaves text fields, editable content and the terminal alone', () => {
    const textarea = setup({ active: fakeEl('textarea') })
    run(textarea)
    expect(textarea.setData).not.toHaveBeenCalled()

    const editable = fakeEl('div')
    editable.isContentEditable = true
    const ed = setup({ active: editable })
    run(ed)
    expect(ed.setData).not.toHaveBeenCalled()

    const xterm = fakeEl('div', ['xterm'])
    const term = setup({ active: fakeEl('span', [], xterm) })
    run(term)
    expect(term.setData).not.toHaveBeenCalled()
  })

  it('T22 does nothing for a collapsed selection', () => {
    const s = setup({ collapsed: true })
    run(s)
    expect(s.setData).not.toHaveBeenCalled()
    expect(s.event.preventDefault).not.toHaveBeenCalled()
  })

  it('T23 falls back to the default copy when building fails, with one content-free warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const s = setup({
      clone: () => {
        throw new Error('secret selection text')
      }
    })
    run(s)
    expect(s.event.preventDefault).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledWith('clean copy failed; default copy used')
  })
})

describe('handleCopy: hidden and empty (slice 39)', () => {
  const fragment = (...children: FakeNode[]): FakeNode => ({
    nodeType: 11,
    nodeName: '#document-fragment',
    parentNode: null,
    childNodes: children
  })

  it('T25 falls back to the default copy when nothing is left', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const s = setup({ clone: () => fragment() })
    run(s)
    expect(s.setData).not.toHaveBeenCalled()
    expect(s.event.preventDefault).not.toHaveBeenCalled()
    expect(warn).not.toHaveBeenCalled()
  })

  it('T26 leaves hidden content out of the HTML; plain text is the selection text', () => {
    const hidden = fakeEl('div', [], null, [fakeText('SECRET')])
    hidden.attributes = [{ name: 'hidden', value: '' }]
    const s = setup({ clone: () => fragment(hidden, fakeEl('p', [], null, [fakeText('seen')])) })
    run(s)
    const html = s.setData.mock.calls.find((c) => c[0] === 'text/html')?.[1] as string
    expect(html).toContain('seen')
    expect(html).not.toContain('SECRET')
    expect(s.setData).toHaveBeenCalledWith('text/plain', 'hello')
  })
})

describe('installCleanCopy', () => {
  it('T24 adds the copy listener and removes the same function', () => {
    const doc = { addEventListener: vi.fn(), removeEventListener: vi.fn() } as unknown as Document
    const off = installCleanCopy(doc)
    expect(doc.addEventListener).toHaveBeenCalledTimes(1)
    const [type, fn] = (doc.addEventListener as unknown as ReturnType<typeof vi.fn>).mock.calls[0] ?? []
    expect(type).toBe('copy')
    off()
    expect(doc.removeEventListener).toHaveBeenCalledWith('copy', fn)
  })
})

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { Markdown } from '../src/renderer/src/chat/Markdown'
import { CopyUrlItem, copyUrlLabel, linkMenuAt, LinkMenuView, linkToCopy } from '../src/renderer/src/chat/LinkMenu'
import { sessionLinkAnchor } from '../src/renderer/src/sessionLinks/openSessionLink'

const ID = '0a1b2c3d-0000-4000-8000-000000000001'
const LINK = `claunes://session/${ID}`
const src = (path: string): string => readFileSync(join(__dirname, '../src/renderer/src', path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

describe('linkToCopy (slice 192, P1)', () => {
  it('web links and a whole session link are returned as they are', () => {
    for (const href of ['https://example.com', 'http://a.test/x?b=1#c', LINK]) expect(linkToCopy(href)).toBe(href)
  })
  it('everything else gets no menu', () => {
    for (const href of [undefined, '', './docs/l.md', '/Users/test/a.md', 'file:///Users/test/a.md', 'mailto:a@b.c', '#top', LINK + '/x']) expect(linkToCopy(href)).toBeNull()
  })
})

describe('linkMenuAt (slice 192, rule 5)', () => {
  it('opens at the cursor and prevents the native menu', () => {
    const preventDefault = vi.fn()
    expect(linkMenuAt({ preventDefault, clientX: 5, clientY: 9 }, { width: 1000, height: 800 })).toEqual({ x: 5, y: 9 })
    expect(preventDefault).toHaveBeenCalledTimes(1)
  })
  it('stays inside the window', () => {
    const preventDefault = vi.fn()
    expect(linkMenuAt({ preventDefault, clientX: 990, clientY: 790 }, { width: 1000, height: 800 })).toEqual({ x: 816, y: 756 })
    expect(linkMenuAt({ preventDefault, clientX: 50, clientY: 30 }, { width: 100, height: 20 })).toEqual({ x: 0, y: 0 })
  })
})

describe('Copy link item (slice 192)', () => {
  it('labels', () => {
    expect(copyUrlLabel('idle')).toBe('Copy link')
    expect(copyUrlLabel('copied')).toBe('Copied')
    expect(copyUrlLabel('failed')).toBe('Could not copy')
  })
  it('renders a menu item and never writes on render', () => {
    const write = vi.fn(async (_text: string) => undefined)
    const out = renderToStaticMarkup(createElement(CopyUrlItem, { url: 'https://example.com', onDone: () => undefined, write }))
    expect(out).toContain('role="menuitem"')
    expect(out).toContain('type="button"')
    expect(out).toContain('>Copy link<')
    expect(write).not.toHaveBeenCalled()
  })
  it('the menu view is a div.sl-menu at the given place', () => {
    const out = renderToStaticMarkup(createElement(LinkMenuView, { url: 'https://example.com', x: 12, y: 34, onClose: () => undefined }))
    expect(out).toContain('class="sl-menu"')
    expect(out).toContain('role="menu"')
    expect(out).toContain('left:12px')
    expect(out).toContain('top:34px')
    expect(out).toContain('>Copy link<')
  })
})

describe('LinkMenuView key (slice 192, added after the review)', () => {
  it('a link that grows while the reply streams in gets a new copy item (the controller keeps the url it was made with)', () => {
    const keyOf = (url: string): unknown => {
      const view = LinkMenuView({ url, x: 1, y: 2, onClose: () => undefined }) as { props: { children: { key: unknown; props: { url: string } } } }
      expect(view.props.children.props.url).toBe(url)
      return view.props.children.key
    }
    const short = keyOf('https://a.test/x')
    const long = keyOf('https://a.test/x?b=1')
    expect(short).toBe('https://a.test/x')
    expect(long).toBe('https://a.test/x?b=1')
    expect(short).not.toBe(long)
  })
})

describe('wiring (slice 192)', () => {
  it('sessionLinkAnchor takes an optional onContextMenu', () => {
    const handler = vi.fn()
    const withHandler = sessionLinkAnchor(() => undefined, ID, LINK, handler) as { props: { onContextMenu?: unknown } }
    expect(withHandler.props.onContextMenu).toBe(handler)
    const without = sessionLinkAnchor(() => undefined, ID, LINK) as { props: { onContextMenu?: unknown } }
    expect(without.props.onContextMenu).toBeUndefined()
  })
  it('a web link renders as before, with no menu on render', () => {
    const out = renderToStaticMarkup(createElement(Markdown, { text: '[site](https://example.com/x)' }))
    expect(out).toBe('<p><a href="https://example.com/x" target="_blank" rel="noreferrer noopener" title="https://example.com/x">site</a></p>')
  })
  it('LinkMenu.tsx reuses the copy controller and a portal into document.body', () => {
    const s = src('chat/LinkMenu.tsx')
    expect(s).toContain('createCopyLinkController(')
    expect(s).toContain('link: url')
    expect(s).toContain('createPortal(')
    expect(s).toContain('document.body')
  })
  it('Markdown.tsx uses the hook in MdLink and keeps the path branch free of it', () => {
    const s = src('chat/Markdown.tsx')
    expect(s).toContain('useLinkMenu(linkToCopy(href))')
    const from = s.indexOf('if (open && ref) {')
    const to = s.indexOf('className="md-inert"', from)
    expect(from).toBeGreaterThan(-1)
    expect(to).toBeGreaterThan(from)
    expect(s.slice(from, to)).not.toContain('onContextMenu')
  })
})

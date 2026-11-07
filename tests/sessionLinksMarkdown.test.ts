import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { Markdown } from '../src/renderer/src/chat/Markdown'
import { OpenSessionLinkContext, sessionLinkAnchor } from '../src/renderer/src/sessionLinks/openSessionLink'
import { remarkSessionLinks } from '../src/renderer/src/sessionLinks/remarkSessionLinks'

const ID = '0a1b2c3d-0000-4000-8000-000000000001'
const LINK = `claunes://session/${ID}`

function html(text: string, withContext = true): string {
  const md = createElement(Markdown, { text })
  return renderToStaticMarkup(withContext ? createElement(OpenSessionLinkContext.Provider, { value: () => undefined }, md) : md)
}

describe('session links in Markdown (48b)', () => {
  it('a bare link in text is an anchor with the link as href and text, and a click calls the context with the id', () => {
    const out = html(`See ${LINK} now`)
    expect(out).toContain(`<a href="${LINK}" class="md-path" rel="noreferrer noopener" title="Open this session">${LINK}</a>`)
    // The click, on the element the anchor is built from (the repo has no DOM to dispatch a click in).
    const open = vi.fn()
    const preventDefault = vi.fn()
    const anchor = sessionLinkAnchor(open, ID, LINK) as { props: { onClick(e: { preventDefault(): void }): void } }
    anchor.props.onClick({ preventDefault })
    expect(preventDefault).toHaveBeenCalledTimes(1)
    expect(open).toHaveBeenCalledWith(ID)
  })
  it('inline code that is exactly a link is clickable too', () => {
    const out = html(`use \`${LINK}\` here`)
    expect(out).toContain('class="md-path"')
    expect(out).toContain('role="button"')
    expect(out).toContain(LINK)
  })
  it('a link in a fenced block stays text', () => {
    const out = html('```\n' + LINK + '\n```')
    expect(out).not.toContain('md-path')
    expect(out).not.toContain('<a ')
  })
  it('inline code that only holds a link among other words stays plain', () => {
    expect(html(`\`see ${LINK}\``)).not.toContain('md-path')
  })
  it('with no context the anchor is inert', () => {
    const out = html(`See ${LINK}`, false)
    expect(out).toContain('class="md-inert"')
    expect(out).not.toContain('md-path')
  })
  it('a javascript: link still loses its URL and an https link is unchanged', () => {
    expect(html('[x](javascript:alert(1))')).not.toContain('javascript:')
    const web = html('[site](https://example.com/x)')
    expect(web).toContain('href="https://example.com/x"')
    expect(web).toContain('target="_blank"')
  })
  it('an uppercase or short id is not a link', () => {
    expect(html('claunes://session/ABC')).not.toContain('<a ')
    expect(html(`claunes://session/${ID.toUpperCase()}`)).not.toContain('<a ')
  })
})

describe('remarkSessionLinks', () => {
  type Node = { type: string; value?: string; url?: string; children?: Node[] }
  const run = (tree: Node): Node => {
    remarkSessionLinks()(tree)
    return tree
  }
  it('splits a text node around two links', () => {
    const tree = run({ type: 'paragraph', children: [{ type: 'text', value: `a ${LINK} b ${LINK}` }] })
    expect(tree.children?.map((n) => n.type)).toEqual(['text', 'link', 'text', 'link'])
    expect(tree.children?.[1]).toMatchObject({ type: 'link', url: LINK, children: [{ type: 'text', value: LINK }] })
    expect(tree.children?.[2]).toEqual({ type: 'text', value: ' b ' })
  })
  it('leaves code, inlineCode, link, linkReference and definition alone', () => {
    for (const type of ['code', 'inlineCode']) {
      const node: Node = { type, value: LINK }
      expect(run({ type: 'root', children: [node] }).children).toEqual([{ type, value: LINK }])
    }
    for (const type of ['link', 'linkReference', 'definition']) {
      const tree = run({ type: 'root', children: [{ type, url: 'x', children: [{ type: 'text', value: LINK }] }] })
      expect(tree.children?.[0]?.children).toEqual([{ type: 'text', value: LINK }])
    }
  })
  it('does not take an id that runs on into more id characters', () => {
    const tree = run({ type: 'paragraph', children: [{ type: 'text', value: `${LINK}a` }] })
    expect(tree.children?.map((n) => n.type)).toEqual(['text'])
  })
})

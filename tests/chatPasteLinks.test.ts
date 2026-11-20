import { describe, expect, it, vi } from 'vitest'
import type { CopyNode } from '../src/renderer/src/copy/cleanCopy'
import {
  collectLinks,
  insertLinks,
  PASTE_HTML_LIMIT,
  pasteWithLinks,
  urlVisible,
  webUrl,
  type PastedLink
} from '../src/renderer/src/chat/pasteLinks'

const text = (t: string): CopyNode => ({ kind: 'text', text: t })
const el = (tag: string, attrs: Record<string, string>, children: CopyNode[]): CopyNode => ({
  kind: 'element',
  tag,
  attrs,
  classes: [],
  children
})
const a = (href: string, children: CopyNode[]): CopyNode => el('a', { href }, children)

describe('paste links from mail (slice 95)', () => {
  it('exports the HTML limit', () => {
    expect(PASTE_HTML_LIMIT).toBe(1_000_000)
  })

  // 1-3 collectLinks
  it('T1 collectLinks collapses whitespace in the link text', () => {
    const nodes = [el('p', {}, [text('Read the '), a('https://x.be/n', [text('release  notes')]), text(' today')])]
    expect(collectLinks(nodes)).toEqual([{ text: 'release notes', href: 'https://x.be/n' }])
  })

  it('T1b collectLinks collapses a non-breaking space and trims', () => {
    const nbsp = String.fromCharCode(0xa0)
    expect(nbsp).toBe('\u00a0')
    const input = `${nbsp}a${nbsp}\n b `
    expect(input.includes(nbsp)).toBe(true)
    expect(collectLinks([a('https://x.be', [text(input)])])).toEqual([{ text: 'a b', href: 'https://x.be' }])
  })

  it('T2 collectLinks skips style and head subtrees, image-only links and links without href', () => {
    const nodes = [
      el('head', {}, [a('https://h.be', [text('in head')])]),
      el('style', {}, [a('https://s.be', [text('in style')])]),
      a('https://img.be', [el('img', { src: 'x.png' }, [])]),
      el('a', { name: 'anchor' }, [text('no href')]),
      a('https://ok.be', [text('ok')])
    ]
    expect(collectLinks(nodes)).toEqual([{ text: 'ok', href: 'https://ok.be' }])
  })

  it('T3 collectLinks keeps document order across nested elements', () => {
    const nodes = [
      el('div', {}, [el('p', {}, [a('https://1.be', [text('one')])]), el('p', {}, [el('span', {}, [a('https://2.be', [text('two')])])])]),
      a('https://3.be', [el('b', {}, [text('three')])])
    ]
    expect(collectLinks(nodes).map((l) => l.text)).toEqual(['one', 'two', 'three'])
  })

  // 4-7 webUrl
  it('T4 webUrl returns the string as written', () => {
    expect(webUrl('https://x.be')).toBe('https://x.be')
    expect(webUrl(' http://x.be/a ')).toBe('http://x.be/a')
  })

  it('T5 webUrl gives null for other schemes, relative and anchor hrefs and junk', () => {
    for (const href of ['mailto:a@b.be', 'tel:+32', 'javascript:alert(1)', '#top', '/rel', 'file:///x', 'not a url']) {
      expect(webUrl(href), href).toBeNull()
    }
  })

  it('T6 webUrl unwraps Safe Links, and keeps a Safe Links URL without url=', () => {
    expect(webUrl('https://eur01.safelinks.protection.outlook.com/?url=https%3A%2F%2Fx.be%2Fa%20b&data=1')).toBe('https://x.be/a b')
    const bare = 'https://eur01.safelinks.protection.outlook.com/?data=1'
    expect(webUrl(bare)).toBe(bare)
  })

  it('T7 webUrl gives null when the Safe Links target is not http(s)', () => {
    expect(webUrl('https://eur01.safelinks.protection.outlook.com/?url=javascript%3Ax&data=1')).toBeNull()
  })

  // 8 urlVisible
  it('T8 urlVisible', () => {
    expect(urlVisible('https://x.be', 'https://x.be/')).toBe(true)
    expect(urlVisible('www.x.be', 'https://x.be')).toBe(true)
    expect(urlVisible('X.be', 'http://x.be')).toBe(true)
    expect(urlVisible('release notes', 'https://x.be')).toBe(false)
  })

  // 9 the examples table
  const rows: Array<{ name: string; plain: string; links: PastedLink[]; out: string | null }> = [
    {
      name: 'text becomes a Markdown link',
      plain: 'Read the release notes today.',
      links: [{ text: 'release notes', href: 'https://x.be/n' }],
      out: 'Read the [release notes](https://x.be/n) today.'
    },
    { name: 'URL already visible', plain: 'See https://x.be', links: [{ text: 'https://x.be', href: 'https://x.be/' }], out: null },
    { name: 'mailto skipped', plain: 'Mail waldo@x.be', links: [{ text: 'waldo@x.be', href: 'mailto:waldo@x.be' }], out: null },
    {
      name: 'same text twice, in order',
      plain: 'Click here and here.',
      links: [
        { text: 'here', href: 'https://a.be' },
        { text: 'here', href: 'https://b.be' }
      ],
      out: 'Click [here](https://a.be) and [here](https://b.be).'
    },
    {
      name: 'line break inside the match',
      plain: 'Open the\nreport',
      links: [{ text: 'the report', href: 'https://r.be' }],
      out: 'Open [the\nreport](https://r.be)'
    },
    {
      name: 'Safe Links unwrapped and encoded',
      plain: 'Doc',
      links: [{ text: 'Doc', href: 'https://eur01.safelinks.protection.outlook.com/?url=https%3A%2F%2Fx.be%2Fa%20b&data=1' }],
      out: '[Doc](https://x.be/a%20b)'
    },
    { name: 'URL already follows', plain: 'Site <https://x.be>', links: [{ text: 'Site', href: 'https://x.be' }], out: null },
    {
      name: 'brackets escaped, parentheses encoded',
      plain: '[v2] notes',
      links: [{ text: '[v2] notes', href: 'https://x.be/(a)' }],
      out: '[\\[v2\\] notes](https://x.be/%28a%29)'
    }
  ]
  for (const row of rows) {
    it(`T9 pasteWithLinks: ${row.name}`, () => {
      expect(pasteWithLinks(row.plain, 'x', () => row.links)).toBe(row.out)
    })
  }

  // 10-12 pasteWithLinks guards
  it('T10 pasteWithLinks: empty html is null and extract is not called', () => {
    const spy = vi.fn(() => [{ text: 'a', href: 'https://a.be' }])
    expect(pasteWithLinks('a', '', spy)).toBeNull()
    expect(spy).not.toHaveBeenCalled()
  })

  it('T11 pasteWithLinks: html above the limit is null without extract; at the limit it is called', () => {
    const spy = vi.fn(() => [] as PastedLink[])
    expect(pasteWithLinks('a', 'x'.repeat(1_000_001), spy)).toBeNull()
    expect(spy).not.toHaveBeenCalled()
    pasteWithLinks('a', 'x'.repeat(1_000_000), spy)
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it('T12 pasteWithLinks: empty plain text is null', () => {
    expect(pasteWithLinks('', '<a>', () => [{ text: 'a', href: 'https://a.be' }])).toBeNull()
  })

  // 13-14 insertLinks
  it('T13 insertLinks skips a link whose text is missing and still finds the next after the cursor', () => {
    const out = insertLinks('one two three', [
      { text: 'one', href: 'https://1.be' },
      { text: 'missing', href: 'https://m.be' },
      { text: 'three', href: 'https://3.be' }
    ])
    expect(out).toBe('[one](https://1.be) two [three](https://3.be)')
  })

  it('T14 insertLinks does not match a text before the cursor', () => {
    const out = insertLinks('here then there', [
      { text: 'there', href: 'https://t.be' },
      { text: 'here', href: 'https://h.be' }
    ])
    // "here" occurs only inside "there" before the cursor and not after it: the second link is skipped.
    expect(out).toBe('here then [there](https://t.be)')
  })

  // P13 (decision 1112): whole words only
  it('T15 insertLinks does not match inside a longer word before, and keeps searching', () => {
    expect(insertLinks('Click there or here', [{ text: 'here', href: 'https://h.be' }])).toBe('Click there or [here](https://h.be)')
  })

  it('T16 insertLinks rejects a capitalised word that ends in the text, then finds the real one', () => {
    expect(insertLinks('There is a new version, download it here.', [{ text: 'here', href: 'https://h.be' }])).toBe(
      'There is a new version, download it [here](https://h.be).'
    )
  })

  it('T17 insertLinks rejects a match that runs into a longer word after it', () => {
    expect(insertLinks('Use heresy or here', [{ text: 'here', href: 'https://h.be' }])).toBe('Use heresy or [here](https://h.be)')
    expect(insertLinks('heresy', [{ text: 'here', href: 'https://h.be' }])).toBe('heresy')
  })

  it('T18 insertLinks checks letters and digits of any script', () => {
    expect(insertLinks('caf\u00e9here and 2here and here', [{ text: 'here', href: 'https://h.be' }])).toBe(
      'caf\u00e9here and 2here and [here](https://h.be)'
    )
  })

  it('T19 insertLinks still matches text that starts and ends with punctuation inside a word', () => {
    expect(insertLinks('see(v2)x', [{ text: '(v2)', href: 'https://v.be' }])).toBe('see[(v2)](https://v.be)x')
    expect(insertLinks('abc[v2] notes', [{ text: '[v2] notes', href: 'https://x.be/n' }])).toBe('abc[\\[v2\\] notes](https://x.be/n)')
  })
})

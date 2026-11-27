/**
 * Paste links from mail (slice 95): the composer keeps the plain text of a paste exactly and adds `[text](url)` for each web
 * link of the clipboard's HTML, found in order. Pure and free of DOM globals; `pasteLinksDom.ts` holds the DOM adapter.
 */
import type { CopyNode } from '../copy/cleanCopy'

export interface PastedLink {
  text: string
  href: string
}

/** P11: above this many characters of `text/html` the paste stays plain. */
export const PASTE_HTML_LIMIT = 1_000_000

/** B3: subtrees that never hold visible link text. */
const SKIPPED = new Set(['style', 'script', 'head', 'title', 'template'])

/** `\s` covers U+00A0 in JavaScript. */
const collapse = (s: string): string => s.replace(/\s+/g, ' ').trim()

function textOf(nodes: CopyNode[]): string {
  let out = ''
  for (const node of nodes) {
    if (node.kind === 'text') out += node.text
    else if (!SKIPPED.has(node.tag)) out += textOf(node.children)
  }
  return out
}

/** B3: every `a` with an `href` and a non-empty text, depth first, in document order. */
export function collectLinks(nodes: CopyNode[]): PastedLink[] {
  const links: PastedLink[] = []
  const walk = (list: CopyNode[]): void => {
    for (const node of list) {
      if (node.kind !== 'element' || SKIPPED.has(node.tag)) continue
      const href = node.attrs.href
      if (node.tag === 'a' && href !== undefined) {
        const text = collapse(textOf(node.children))
        if (text !== '') links.push({ text, href })
      }
      walk(node.children)
    }
  }
  walk(nodes)
  return links
}

const SAFE_LINKS_HOST = /(^|\.)safelinks\.protection\.outlook\.com$/i

/** B6: the http(s) address of a link as written (Safe Links unwrapped), or null. Never `url.href`: `https://x.be` stays so. */
export function webUrl(href: string): string | null {
  let written = href.trim()
  let url: URL
  try {
    url = new URL(written)
  } catch {
    return null
  }
  if (SAFE_LINKS_HOST.test(url.hostname)) {
    const target = url.searchParams.get('url')
    if (target !== null && target !== '') {
      try {
        url = new URL(target)
      } catch {
        return null
      }
      written = target
    }
  }
  return url.protocol === 'http:' || url.protocol === 'https:' ? written : null
}

function bare(s: string): string {
  return s
    .toLowerCase()
    .replace(/^mailto:/, '')
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/$/, '')
}

/** B7: the link text already shows the address. */
export function urlVisible(text: string, url: string): boolean {
  return bare(text) === bare(url)
}

const escapeRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&')
const escapeText = (s: string): string => s.replace(/[\\[\]]/g, (c) => `\\${c}`)
const ENCODED: Record<string, string> = { ' ': '%20', '(': '%28', ')': '%29', '<': '%3C', '>': '%3E' }
const encodeUrl = (s: string): string => s.replace(/[ ()<>]/g, (c) => ENCODED[c]!)

const WORD_START = /^[\p{L}\p{N}]/u
const WORD_END = /[\p{L}\p{N}]$/u

/** P13 (decision 1112): a text that starts or ends with a letter or digit matches whole words only. Two code units cover one code point. */
function wholeWord(plain: string, text: string, start: number, end: number): boolean {
  if (WORD_START.test(text) && WORD_END.test(plain.slice(Math.max(0, start - 2), start))) return false
  if (WORD_END.test(text) && WORD_START.test(plain.slice(end, end + 2))) return false
  return true
}

/** B4 step 3: after the text, within three of ` \t<([:`, the address itself follows. */
function urlFollows(plain: string, end: number, url: string, href: string): boolean {
  let at = end
  for (let skipped = 0; skipped < 3 && ' \t<([:'.includes(plain.charAt(at)) && at < plain.length; skipped++) at++
  const rest = plain.slice(at)
  return rest.startsWith(url) || rest.startsWith(href)
}

/** B4: writes each link into the plain text, in order, from a cursor that only moves forward. */
export function insertLinks(plain: string, links: PastedLink[]): string {
  let out = ''
  let copied = 0
  let cursor = 0
  for (const link of links) {
    const url = webUrl(link.href)
    if (url === null || link.text === '') continue
    const pattern = new RegExp(link.text.split(/\s+/).map(escapeRegex).join('\\s+'), 'g')
    pattern.lastIndex = cursor
    let found = pattern.exec(plain)
    // B4 step 2 + P13: a match inside a longer word is rejected and the search goes on from just after its start.
    while (found !== null && !wholeWord(plain, link.text, found.index, found.index + found[0].length)) {
      pattern.lastIndex = found.index + 1
      found = pattern.exec(plain)
    }
    if (found === null) continue
    const start = found.index
    const end = start + found[0].length
    if (urlVisible(found[0], url) || urlFollows(plain, end, url, link.href.trim())) {
      cursor = end
      continue
    }
    out += plain.slice(copied, start) + `[${escapeText(found[0])}](${encodeUrl(url)})`
    copied = end
    cursor = end
  }
  return out + plain.slice(copied)
}

/** B2: the text to insert, or null when the browser's own paste should run. */
export function pasteWithLinks(plain: string, html: string, extract: (html: string) => PastedLink[]): string | null {
  if (html === '' || html.length > PASTE_HTML_LIMIT || plain === '') return null
  const out = insertLinks(plain, extract(html))
  return out === plain ? null : out
}

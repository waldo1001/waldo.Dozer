/**
 * Clean copy (slice 38): the HTML that Cmd+C puts on the clipboard keeps structure only (paragraphs, bold, lists,
 * headings, code, links, tables). Pure and free of DOM globals, so tests build `CopyNode` trees by hand.
 */
import { isExternalHref } from '../../../shared/externalUrl'

export type CopyNode =
  | { kind: 'text'; text: string }
  | { kind: 'element'; tag: string; attrs: Record<string, string>; classes: string[]; children: CopyNode[] }

/** One range: its cloned contents and its ancestor shells, outermost first (children of the shells are ignored). */
export interface CopyRange {
  ancestors: CopyNode[]
  contents: CopyNode[]
}

const META = '<meta charset="utf-8">'
/** What cleanCopyHtml returns when nothing is left to write (slice 39). */
export const EMPTY_CLEAN_COPY = META

/** Kept with no attributes. */
const KEPT = new Set([
  'p', 'br', 'hr', 'strong', 'b', 'em', 'i', 'del', 's', 'code', 'pre', 'blockquote', 'ul', 'li',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'thead', 'tbody', 'tfoot', 'tr', 'div'
])
/** Dropped with all content. */
const DROPPED = new Set(['button', 'svg', 'script', 'style', 'input', 'textarea', 'select', 'img', 'template', 'noscript'])
const VOID = new Set(['br', 'hr'])
/** Formatting whose whitespace-only content is written without the tag, so `x<strong> </strong>y` keeps its space (slice 41). */
const INLINE = new Set(['strong', 'b', 'em', 'i', 'del', 's', 'code', 'a'])
/** Written even when empty, so an empty cell cannot shift a column (slice 39). */
const TABLE_PARTS = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td'])
/** Classes under which the app shows newlines through CSS rather than tags. */
const CSS_NEWLINE = new Set(['user-text', 'thinking-text', 'cli-output'])

const TABLE_STYLE = 'border-collapse:collapse'
const CELL_STYLE = 'border:1px solid #d0d0d0;padding:4px 8px;text-align:left;vertical-align:top'

/** Blank means ASCII whitespace only; a non-breaking or other Unicode space is visible (slice 41). */
const isBlank = (s: string): boolean => /^[ \t\r\n\f]*$/.test(s)

const escape = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

interface Context {
  /** An ancestor has a class under which newlines are shown by CSS. */
  cssNewline: boolean
  /** A `pre` is an ancestor: its newlines stay text. */
  inPre: boolean
}

/** The opening tag for a kept element, or null when the element is not written (dropped or unwrapped). */
function openTag(node: Extract<CopyNode, { kind: 'element' }>): { tag: string; open: string } | null {
  const tag = node.tag.toLowerCase()
  if (KEPT.has(tag)) return { tag, open: `<${tag}>` }
  if (tag === 'ol') {
    const start = node.attrs.start
    return { tag, open: start !== undefined && /^\d{1,6}$/.test(start) ? `<ol start="${start}">` : '<ol>' }
  }
  if (tag === 'a') {
    const href = node.attrs.href
    return isExternalHref(href) ? { tag, open: `<a href="${escape(href as string)}">` } : null
  }
  if (tag === 'table') return { tag, open: `<table style="${TABLE_STYLE}">` }
  if (tag === 'th' || tag === 'td') {
    const extra = (['colspan', 'rowspan'] as const)
      .flatMap((name) => {
        const v = node.attrs[name]
        return v !== undefined && /^\d{1,3}$/.test(v) ? [` ${name}="${v}"`] : []
      })
      .join('')
    return { tag, open: `<${tag}${extra} style="${CELL_STYLE}">` }
  }
  return null
}

function withClasses(ctx: Context, classes: string[], tag: string): Context {
  return {
    cssNewline: ctx.cssNewline || classes.some((c) => CSS_NEWLINE.has(c)),
    inPre: ctx.inPre || tag === 'pre'
  }
}

function writeNodes(nodes: CopyNode[], ctx: Context): string {
  return nodes.map((n) => writeNode(n, ctx)).join('')
}

function writeNode(node: CopyNode, ctx: Context): string {
  if (node.kind === 'text') {
    const text = escape(node.text)
    return ctx.cssNewline && !ctx.inPre ? text.replace(/\r\n|\n/g, '<br>') : text
  }
  if ('hidden' in node.attrs) return ''
  const tag = node.tag.toLowerCase()
  if (DROPPED.has(tag)) return ''
  const inner = withClasses(ctx, node.classes, tag)
  if (tag === 'details') {
    // A closed details shows only its summary; both stay unwrapped.
    const shown = 'open' in node.attrs ? node.children : node.children.filter((c) => c.kind === 'element' && c.tag.toLowerCase() === 'summary')
    return writeNodes(shown, inner)
  }
  const open = openTag(node)
  if (open === null) return writeNodes(node.children, inner)
  if (VOID.has(open.tag)) return open.open
  const content = writeNodes(node.children, inner)
  if (isBlank(content) && !TABLE_PARTS.has(open.tag)) {
    return INLINE.has(open.tag) ? content : ''
  }
  return `${open.open}${content}</${open.tag}>`
}

/** Rules 2-7. Returns `<meta charset="utf-8">` + the cleaned ranges. */
export function cleanCopyHtml(ranges: CopyRange[]): string {
  const body = ranges
    .map((range) => {
      // Shells: kept ancestors (not div) wrap the contents, outermost first; every ancestor class counts for rule 6.
      let ctx: Context = { cssNewline: false, inPre: false }
      const shells: { tag: string; open: string }[] = []
      let contents = range.contents
      const ancestors = range.ancestors
      for (const [i, a] of ancestors.entries()) {
        if (a.kind !== 'element') continue
        // A range inside hidden content writes nothing (slice 41).
        if ('hidden' in a.attrs) return ''
        if (a.tag.toLowerCase() === 'details' && !('open' in a.attrs)) {
          const next = ancestors[i + 1]
          if (next === undefined) {
            contents = contents.filter((c) => c.kind === 'element' && c.tag.toLowerCase() === 'summary')
          } else if (next.kind !== 'element' || next.tag.toLowerCase() !== 'summary') {
            return ''
          }
        }
        const tag = a.tag.toLowerCase()
        ctx = withClasses(ctx, a.classes, tag)
        if (tag === 'div' || DROPPED.has(tag)) continue
        const open = openTag(a)
        if (open !== null && !VOID.has(open.tag)) shells.push(open)
      }
      const inner = writeNodes(contents, ctx)
      if (isBlank(inner)) return ''
      return shells.reduceRight((acc, s) => `${s.open}${acc}</${s.tag}>`, inner)
    })
    .join('')
  return isBlank(body) ? EMPTY_CLEAN_COPY : `${META}${body}`
}

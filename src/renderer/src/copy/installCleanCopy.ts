/**
 * Clean copy (slice 38), the DOM adapter: one `copy` listener on the document writes structure-only HTML next to the
 * plain text. Text fields and the terminal keep their own copy; any failure falls back to Chromium's default copy.
 */
import { cleanCopyHtml, EMPTY_CLEAN_COPY, type CopyNode, type CopyRange } from './cleanCopy'

const ELEMENT_NODE = 1
const TEXT_NODE = 3

function toElementNode(el: Element, children: CopyNode[]): CopyNode {
  const attrs: Record<string, string> = {}
  for (const a of Array.from(el.attributes)) attrs[a.name.toLowerCase()] = a.value
  const classes = (attrs.class ?? '').split(/\s+/).filter((c) => c !== '')
  return { kind: 'element', tag: el.localName ?? el.nodeName.toLowerCase(), attrs, classes, children }
}

/** Converts a DOM node (Element, Text, DocumentFragment) to CopyNode[]; comments and other kinds give []. */
export function toCopyNodes(node: Node): CopyNode[] {
  if (node.nodeType === TEXT_NODE) return [{ kind: 'text', text: node.textContent ?? '' }]
  if (node.nodeType === ELEMENT_NODE) {
    return [toElementNode(node as Element, Array.from(node.childNodes).flatMap(toCopyNodes))]
  }
  if (node.nodeType === 11) return Array.from(node.childNodes).flatMap(toCopyNodes)
  return []
}

/** Rule 2: the element ancestors of `start` up to `body` (exclusive), outermost first, as childless CopyNodes. */
export function ancestorsOf(start: Node, body: Node): CopyNode[] {
  const chain: CopyNode[] = []
  let cur: Node | null = start
  while (cur !== null && cur !== body) {
    if (cur.nodeType === ELEMENT_NODE) chain.unshift(toElementNode(cur as Element, []))
    cur = cur.parentNode
  }
  return chain
}

function inTextField(active: Element | null): boolean {
  if (active === null) return false
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(active.nodeName) || (active as HTMLElement).isContentEditable) return true
  for (let cur: Element | null = active; cur !== null; cur = cur.parentElement) {
    if (cur.classList.contains('xterm')) return true
  }
  return false
}

/** Rules 1 and 8. Exported for tests. */
export function handleCopy(event: ClipboardEvent, doc: Document): void {
  if (event.defaultPrevented) return
  const data = event.clipboardData
  if (data === null) return
  if (inTextField(doc.activeElement)) return
  const selection = doc.getSelection()
  if (selection === null || selection.isCollapsed || selection.rangeCount === 0) return
  try {
    const ranges: CopyRange[] = []
    for (let i = 0; i < selection.rangeCount; i++) {
      const range = selection.getRangeAt(i)
      const common = range.commonAncestorContainer
      const start = common.nodeType === ELEMENT_NODE ? common : common.parentNode
      ranges.push({
        ancestors: start === null ? [] : ancestorsOf(start, doc.body),
        contents: toCopyNodes(range.cloneContents())
      })
    }
    const html = cleanCopyHtml(ranges)
    if (html === EMPTY_CLEAN_COPY) return
    data.setData('text/plain', selection.toString())
    data.setData('text/html', html)
    event.preventDefault()
  } catch {
    console.warn('clean copy failed; default copy used')
  }
}

/** Adds the listener; returns a function that removes it. Called once in main.tsx. */
export function installCleanCopy(doc: Document): () => void {
  const listener = (event: Event): void => handleCopy(event as ClipboardEvent, doc)
  doc.addEventListener('copy', listener)
  return () => doc.removeEventListener('copy', listener)
}

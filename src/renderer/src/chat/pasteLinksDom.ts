/**
 * Paste links from mail (slice 95), the DOM adapter: reads the links of the clipboard's HTML and inserts text at the caret.
 * Covered by the smoke; the rules are in `pasteLinks.ts`.
 */
import { toCopyNodes } from '../copy/installCleanCopy'
import { collectLinks, type PastedLink } from './pasteLinks'

/** B10: an inert document (no script runs, nothing loads), then the links of its body. */
export function linksFromHtml(html: string): PastedLink[] {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  return collectLinks(toCopyNodes(doc.body))
}

/** B5: the native insert keeps one undo step and fires `onChange`; the fallback writes the draft through `fallback`. */
export function insertAtCaret(el: HTMLTextAreaElement, value: string, fallback: (next: string, caret: number) => void): void {
  el.focus()
  if (document.execCommand('insertText', false, value)) return
  const start = el.selectionStart
  const end = el.selectionEnd
  fallback(el.value.slice(0, start) + value + el.value.slice(end), start + value.length)
}

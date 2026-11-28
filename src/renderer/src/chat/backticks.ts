/**
 * Slice 43 (decisions 295-312): the backtick rules of the user's message and of the composer. Pure, no DOM, no React, no imports.
 * A limited rule set on purpose (P10), not CommonMark: a fenced block (B1-B3), inline code on one line (B4), nothing else.
 */

export type InlineSpan = { kind: 'text'; text: string } | { kind: 'code'; marker: string; raw: string }
export type LineRole = 'open' | 'body' | 'close'
export interface BacktickLine {
  /** The line without its line break. */
  text: string
  /** null outside a block. */
  role: LineRole | null
  /** True on the closing fence, or on the last line of a block that never closes. */
  lastOfBlock: boolean
  /** Inline spans; a block line is one text span, an empty line none. */
  spans: InlineSpan[]
}
export type UserSegment = { kind: 'text'; spans: InlineSpan[] } | { kind: 'block'; raw: string }

import { isWindowsRenderer } from '../lib/platformKeys'

export const CODE_BLOCK_HINT = 'Code block: Enter adds a line, ⌘Enter sends'
/** Slice 119a (B2): the hint with the platform's own modifier. */
export function codeBlockHint(windows: boolean = isWindowsRenderer()): string {
  return windows ? 'Code block: Enter adds a line, Ctrl+Enter sends' : CODE_BLOCK_HINT
}
export const COMPOSER_PLAIN_ABOVE = 100_000

const OPEN_FENCE = /^ {0,3}(`{3,})([^`]*)$/
const CLOSE_FENCE = /^ {0,3}(`+)[ \t]*$/

/** B4: a run of N backticks pairs with the next run of exactly N on the same line; an unpaired run stays text. */
function inlineSpans(line: string): InlineSpan[] {
  const spans: InlineSpan[] = []
  let text = ''
  const flush = (): void => {
    if (text) spans.push({ kind: 'text', text })
    text = ''
  }
  let i = 0
  while (i < line.length) {
    if (line.charAt(i) !== '`') {
      text += line.charAt(i)
      i++
      continue
    }
    let n = 0
    while (line.charAt(i + n) === '`') n++
    // Find the next run of exactly n backticks.
    let j = i + n
    let found = -1
    while (j < line.length) {
      if (line.charAt(j) !== '`') {
        j++
        continue
      }
      let m = 0
      while (line.charAt(j + m) === '`') m++
      if (m === n) {
        found = j
        break
      }
      j += m
    }
    if (found < 0) {
      text += line.slice(i, i + n)
      i += n
      continue
    }
    flush()
    spans.push({ kind: 'code', marker: '`'.repeat(n), raw: line.slice(i + n, found) })
    i = found + n
  }
  flush()
  return spans
}

export function parseLines(text: string): BacktickLine[] {
  const out: BacktickLine[] = []
  let fence = 0 // length of the opening run while a block is open, else 0
  for (const row of text.split('\n')) {
    const plain: InlineSpan[] = row ? [{ kind: 'text', text: row }] : []
    if (fence === 0) {
      const open = OPEN_FENCE.exec(row)
      if (open?.[1]) {
        fence = open[1].length
        out.push({ text: row, role: 'open', lastOfBlock: false, spans: plain })
      } else {
        out.push({ text: row, role: null, lastOfBlock: false, spans: row ? inlineSpans(row) : [] })
      }
      continue
    }
    const close = CLOSE_FENCE.exec(row)
    if (close?.[1] && close[1].length >= fence) {
      fence = 0
      out.push({ text: row, role: 'close', lastOfBlock: true, spans: plain })
    } else {
      out.push({ text: row, role: 'body', lastOfBlock: false, spans: plain })
    }
  }
  // B3: a block that never closes ends at the last line.
  const last = out[out.length - 1]
  if (fence > 0 && last) last.lastOfBlock = true
  return out
}

/** B5: a raw span that starts and ends with a space (and is not all spaces) loses one space at each end. */
export function inlineCodeText(raw: string): string {
  if (raw.length >= 2 && raw.startsWith(' ') && raw.endsWith(' ') && raw.trim() !== '') return raw.slice(1, -1)
  return raw
}

function appendSpans(into: InlineSpan[], spans: InlineSpan[]): void {
  for (const span of spans) {
    const last = into[into.length - 1]
    if (span.kind === 'text' && last && last.kind === 'text') last.text += span.text
    else into.push(span.kind === 'text' ? { kind: 'text', text: span.text } : span)
  }
}

/** B7/B8: runs of non-block lines become one text segment (joined by `\n`), each block one segment; the break next to a block is dropped. */
export function userSegments(text: string): UserSegment[] {
  const lines = parseLines(text.replace(/\r\n/g, '\n').replace(/\r/g, '\n'))
  const segments: UserSegment[] = []
  let pending: BacktickLine[] = []
  let block: string[] = []
  const flushText = (): void => {
    if (pending.length === 0) return
    const spans: InlineSpan[] = []
    pending.forEach((line, index) => {
      if (index > 0) appendSpans(spans, [{ kind: 'text', text: '\n' }])
      appendSpans(spans, line.spans)
    })
    // A single empty line (the line break after a block) shows nothing.
    if (spans.length > 0) segments.push({ kind: 'text', spans })
    pending = []
  }
  for (const line of lines) {
    if (line.role === null) {
      pending.push(line)
      continue
    }
    if (line.role === 'open') flushText()
    block.push(line.text)
    if (line.lastOfBlock) {
      segments.push({ kind: 'block', raw: block.join('\n') })
      block = []
    }
  }
  flushText()
  return segments
}

/** The line of a caret: a caret at the end of a line is on that line; past the end it counts as the last line. */
function lineIndexAt(text: string, caret: number): number {
  const at = Math.max(0, caret)
  let start = 0
  let index = 0
  for (;;) {
    const nl = text.indexOf('\n', start)
    if (nl < 0 || at <= nl) return index
    start = nl + 1
    index++
  }
}

/** B12: the caret's line is the opening fence, a body line or the closing fence. A caret past the end counts as the last line. */
export function caretInCodeBlock(text: string, caret: number): boolean {
  return parseLines(text)[lineIndexAt(text, caret)]?.role != null
}

/** B13/B14/P18: Enter adds a line inside a block unless Cmd or Ctrl is held; the selection's start decides. */
export function enterAction(text: string, selectionStart: number, mods: { meta: boolean; ctrl: boolean }): 'send' | 'newline' {
  if (mods.meta || mods.ctrl) return 'send'
  return caretInCodeBlock(text, selectionStart) ? 'newline' : 'send'
}

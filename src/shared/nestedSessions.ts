/** Slice 62 (decisions 581-604): the fixed first line of a nested message. The only place that knows its form. Pure. */

export const NESTED_MAX_OPEN = 5
export const NESTED_TITLE_MAX = 80

/** 'parent': came from the parent (shown in the child); 'child': came from a nested session (shown in the parent). */
export type NestedDirection = 'parent' | 'child'
export interface NestedFrom {
  direction: NestedDirection
  sessionId: string
  title: string
}

const HEADER = /^\[Claunes\] From (parent|nested) session "(.*)" claunes:\/\/session\/([0-9a-f-]{36})$/

/** The header line. A title is one line: line breaks in it become a space, so the header stays the first line. */
export function nestedHeader(from: NestedFrom): string {
  const who = from.direction === 'parent' ? 'parent' : 'nested'
  return `[Claunes] From ${who} session "${from.title.replace(/\s*[\r\n]+\s*/g, ' ')}" claunes://session/${from.sessionId}`
}

/** B1: the header when the FIRST line of `text` is one, with the body after the first line break; else null. */
export function parseNestedHeader(text: string): { from: NestedFrom; body: string } | null {
  const cut = text.indexOf('\n')
  const first = cut === -1 ? text : text.slice(0, cut)
  const match = HEADER.exec(first)
  if (!match) return null
  return {
    from: { direction: match[1] === 'parent' ? 'parent' : 'child', title: match[2] as string, sessionId: match[3] as string },
    body: cut === -1 ? '' : text.slice(cut + 1)
  }
}

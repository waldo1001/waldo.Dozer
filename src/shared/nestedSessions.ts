import { OLD_HEADER_PREFIX } from './oldNames'
import { COMPUTER_TOKEN, decodeComputer, encodeComputer, SESSION_LINK_PREFIXES } from './sessionLinks'

/**
 * Slice 62 (decisions 581-604): the fixed first line of a nested message. The only place that knows its form. Pure.
 * Slice 190e (P3): the app writes `[Dozer] From ... dozer://session/<id>` and still reads the old first line (`[Claunes] ...`, `claunes://session/<id>`).
 */
const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
/** The start of a header line in a regular expression, written or old form; the regular expressions of the notices use it too. */
export const HEADER_LEAD = `(?:${escaped('[Dozer] ')}|${escaped(OLD_HEADER_PREFIX)})`
/** The scheme and path of a session link in a regular expression, written or old form. */
export const LINK_SCHEME = `(?:${SESSION_LINK_PREFIXES.map(escaped).join('|')})`

export const NESTED_MAX_OPEN = 5
export const NESTED_TITLE_MAX = 80

export const MESSAGE_MAX = 20_000
export const MESSAGE_CARDLESS_MAX = 5
export const LIST_MAX = 50

/**
 * 'parent': came from the parent (shown in the child); 'child': came from a nested session (shown in the parent).
 * Slice 121 (B1, decision 1393): 'peer': came from any other session.
 */
export type NestedDirection = 'parent' | 'child' | 'peer'
export interface NestedFrom {
  direction: NestedDirection
  sessionId: string
  title: string
  /** Slice 258a (B1.6): the computer the message came from, as this computer calls it; absent for this computer. */
  computer?: string
}

const HEADER = new RegExp(`^${HEADER_LEAD}From (parent session|nested session|session) "(.*)" ${LINK_SCHEME}([0-9a-f-]{36})(?:@(${COMPUTER_TOKEN}))?$`)

/** The header line. A title is one line: line breaks in it become a space, so the header stays the first line. */
export function nestedHeader(from: NestedFrom): string {
  const who = from.direction === 'parent' ? 'parent session' : from.direction === 'child' ? 'nested session' : 'session'
  return `[Dozer] From ${who} "${from.title.replace(/\s*[\r\n]+\s*/g, ' ')}" dozer://session/${from.sessionId}${from.computer === undefined ? '' : `@${encodeComputer(from.computer)}`}`
}

/** B1: the header when the FIRST line of `text` is one, with the body after the first line break; else null. */
export function parseNestedHeader(text: string): { from: NestedFrom; body: string } | null {
  const cut = text.indexOf('\n')
  const first = cut === -1 ? text : text.slice(0, cut)
  const match = HEADER.exec(first)
  if (!match) return null
  const computer = match[4] === undefined ? null : decodeComputer(match[4])
  return {
    from: {
      direction: match[1] === 'parent session' ? 'parent' : match[1] === 'nested session' ? 'child' : 'peer',
      title: match[2] as string,
      sessionId: match[3] as string,
      ...(computer === null ? {} : { computer })
    },
    body: cut === -1 ? '' : text.slice(cut + 1)
  }
}

import { OLD_SESSION_LINK_PREFIX } from './oldNames'

/**
 * Slice 48 (decisions 366-389): a link to a Dozer session, `dozer://session/<id>`. The only place that knows its form. Pure.
 * Slice 190e (P3, decision 2139): the app writes only `dozer://session/<id>` and still reads `claunes://session/<id>` (`oldNames.ts`) in old messages, notes and prompts.
 */

export const SESSION_LINK_PREFIX = 'dozer://session/'

/** Both forms a link can have in what the app reads, the written one first. */
export const SESSION_LINK_PREFIXES: readonly string[] = [SESSION_LINK_PREFIX, OLD_SESSION_LINK_PREFIX]

const ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const SCHEME = `(?:${SESSION_LINK_PREFIXES.map((prefix) => prefix.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('|')})`
const WHOLE = new RegExp(`^${SCHEME}(${ID})$`)
/** In running text the id must not run on into more id characters. A new regular expression per call: no `lastIndex` state is shared. */
const inText = (): RegExp => new RegExp(`${SCHEME}(${ID})(?![0-9A-Za-z_-])`, 'g')

/** The prefix a link in `text` starts with at `index`, or null. */
export function linkPrefixAt(text: string, index: number): string | null {
  return SESSION_LINK_PREFIXES.find((prefix) => text.startsWith(prefix, index)) ?? null
}

/** The index of the first link prefix of either form at or after `from`, or -1. */
export function indexOfLinkPrefix(text: string, from: number): number {
  const found = SESSION_LINK_PREFIXES.map((prefix) => text.indexOf(prefix, from)).filter((i) => i !== -1)
  return found.length === 0 ? -1 : Math.min(...found)
}

export function sessionLinkOf(id: string): string {
  return `${SESSION_LINK_PREFIX}${id}`
}

/** The id when the WHOLE string is a link, else null. */
export function parseSessionLink(text: string): string | null {
  const match = WHOLE.exec(text)
  return match ? (match[1] as string) : null
}

/** The ids of the links in `text`: unique, in order of appearance. */
export function findSessionLinks(text: string): string[] {
  const ids: string[] = []
  for (const match of text.matchAll(inText())) {
    const id = match[1] as string
    if (!ids.includes(id)) ids.push(id)
  }
  return ids
}

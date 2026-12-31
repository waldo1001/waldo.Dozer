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
/** Slice 258a (B1.2): one character of the computer in a link, `%XX` for all but `[A-Za-z0-9_-]`. A token ends at the first other character. */
const TOKEN_CHAR = '(?:[A-Za-z0-9_-]|%[0-9A-F]{2})'
export const COMPUTER_TOKEN = `${TOKEN_CHAR}+`
const WHOLE_REF = new RegExp(`^${SCHEME}(${ID})(?:@(${COMPUTER_TOKEN}))?$`)
/**
 * In running text the id must not run on into more id characters. Slice 258a (B1.5): nor into a computer, so only links of this computer are
 * found. A new regular expression per call: no `lastIndex` state is shared.
 */
const inText = (): RegExp => new RegExp(`${SCHEME}(${ID})(?![0-9A-Za-z_-])(?!@${TOKEN_CHAR})`, 'g')
/** Every link in a text, with its computer when it has one: the whole link, the id and the token. */
const refsInText = (): RegExp => new RegExp(`(${SCHEME}(${ID}))(?![0-9A-Za-z_-])(?:@(${COMPUTER_TOKEN}))?`, 'g')

/** Slice 258a (B1.7): the computer a link names while it crosses: "the one that sends this text". */
export const SENDER_TOKEN = '%00'
export interface SessionRef {
  id: string
  /** The name of the computer, or null for the computer that reads the link. */
  computer: string | null
}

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

/** Slice 258a (B1.2): the name of a computer as the token after `@`. */
export function encodeComputer(name: string): string {
  return encodeURIComponent(name).replace(/[.!~*'()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`)
}

/** The name of a token, or null when it does not decode, is empty or is the sender token. */
export function decodeComputer(token: string): string | null {
  if (token === SENDER_TOKEN) return null
  try {
    return decodeURIComponent(token) || null
  } catch {
    return null
  }
}

/** Slice 258a (B1.3): the WHOLE string as a link, with or without a computer; null for anything else, also a token that does not decode. */
export function parseSessionRef(text: string): SessionRef | null {
  const match = WHOLE_REF.exec(text)
  if (!match) return null
  const id = match[1] as string
  if (match[2] === undefined) return { id, computer: null }
  const computer = decodeComputer(match[2])
  return computer === null ? null : { id, computer }
}

export function sessionRefOf(ref: SessionRef): string {
  return `${sessionLinkOf(ref.id)}${ref.computer === null ? '' : `@${encodeComputer(ref.computer)}`}`
}

/** Slice 258a (B1.5): every link in `text`, with its computer: unique by id and computer (ignoring case), in order of appearance. */
export function findSessionRefs(text: string): SessionRef[] {
  const refs: SessionRef[] = []
  const seen = new Set<string>()
  for (const match of text.matchAll(refsInText())) {
    const id = match[2] as string
    const token = match[3]
    const computer = token === undefined ? null : decodeComputer(token)
    if (token !== undefined && computer === null) continue
    const key = `${id}@${computer?.toLowerCase() ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    refs.push({ id, computer })
  }
  return refs
}

/** Slice 258a (B1.7): a text as it leaves for `peer`: its own links lose the name, links of this computer get the sender token. */
export function toWire(text: string, peer: string): string {
  return text.replace(refsInText(), (whole: string, link: string, _id: string, token: string | undefined) => {
    if (token === undefined) return `${link}@${SENDER_TOKEN}`
    return decodeComputer(token)?.toLowerCase() === peer.toLowerCase() ? link : whole
  })
}

/** Slice 258a (B1.7): a text as it arrives from `peer`: the sender token becomes the name `peer` has here. */
export function fromWire(text: string, peer: string): string {
  return text.replace(refsInText(), (whole: string, link: string, _id: string, token: string | undefined) => (token === SENDER_TOKEN ? `${link}@${encodeComputer(peer)}` : whole))
}

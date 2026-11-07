/** Slice 48 (decisions 366-389): a link to a Claunes session, `claunes://session/<id>`. The only place that knows its form. Pure. */

export const SESSION_LINK_PREFIX = 'claunes://session/'

const ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const WHOLE = new RegExp(`^claunes://session/(${ID})$`)
/** In running text the id must not run on into more id characters. A new regular expression per call: no `lastIndex` state is shared. */
const inText = (): RegExp => new RegExp(`claunes://session/(${ID})(?![0-9A-Za-z_-])`, 'g')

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

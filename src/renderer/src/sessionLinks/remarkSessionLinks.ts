import { COMPUTER_TOKEN, SESSION_LINK_PREFIX, findSessionRefs, indexOfLinkPrefix, linkPrefixAt } from '../../../shared/sessionLinks'

/** Slice 48b (B23): a minimal mdast node; the walk needs nothing more. */
interface MdNode {
  type: string
  value?: string
  url?: string
  title?: string | null
  children?: MdNode[]
}

/** Nodes that are left alone: their text is code or already a link. */
const SKIP: ReadonlySet<string> = new Set(['code', 'inlineCode', 'link', 'linkReference', 'definition'])

/** What can belong to a link after its prefix: the id, and since slice 258h `@` and the computer. */
const RUN = /^[0-9A-Za-z_@%-]*/
const TOKEN = new RegExp(`^@${COMPUTER_TOKEN}`)

/** The links in `value` as `[start, end, link]`. `src/shared/sessionLinks.ts` stays the only place that knows the form (and the rule about ids that run on). */
function linksIn(value: string): Array<[number, number, string]> {
  const found: Array<[number, number, string]> = []
  let from = indexOfLinkPrefix(value, 0)
  while (from !== -1) {
    const prefix = linkPrefixAt(value, from) ?? SESSION_LINK_PREFIX
    // The prefix and everything a link can go on with, so the "id must not run on" rule sees the next character.
    const window = prefix + (RUN.exec(value.slice(from + prefix.length)) as RegExpExecArray)[0]
    const ref = findSessionRefs(window)[0]
    let end = from + prefix.length
    if (ref !== undefined && window.startsWith(`${prefix}${ref.id}`)) {
      end += ref.id.length
      if (ref.computer !== null) end += (TOKEN.exec(value.slice(end)) as RegExpExecArray)[0].length
      found.push([from, end, value.slice(from, end)])
    }
    from = indexOfLinkPrefix(value, end)
  }
  return found
}

function split(node: MdNode): MdNode[] | null {
  const value = node.value ?? ''
  const links = linksIn(value)
  if (links.length === 0) return null
  const out: MdNode[] = []
  let at = 0
  for (const [start, end, link] of links) {
    if (start > at) out.push({ type: 'text', value: value.slice(at, start) })
    out.push({ type: 'link', url: link, title: null, children: [{ type: 'text', value: link }] })
    at = end
  }
  if (at < value.length) out.push({ type: 'text', value: value.slice(at) })
  return out
}

function walk(node: MdNode): void {
  if (!node.children || SKIP.has(node.type)) return
  const next: MdNode[] = []
  for (const child of node.children) {
    if (child.type === 'text') {
      next.push(...(split(child) ?? [child]))
    } else {
      walk(child)
      next.push(child)
    }
  }
  node.children = next
}

/** Slice 48b (B23): turns a session link in a Markdown text node into a link node. Hand-written, no new dependency. */
export function remarkSessionLinks(): (tree: unknown) => void {
  return (tree) => walk(tree as MdNode)
}

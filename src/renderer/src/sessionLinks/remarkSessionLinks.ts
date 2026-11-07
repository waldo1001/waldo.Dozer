import { SESSION_LINK_PREFIX, findSessionLinks, sessionLinkOf } from '../../../shared/sessionLinks'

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

/** The links in `value` as `[start, end, link]`. `src/shared/sessionLinks.ts` stays the only place that knows the form (and the rule about ids that run on). */
function linksIn(value: string): Array<[number, number, string]> {
  const found: Array<[number, number, string]> = []
  let from = value.indexOf(SESSION_LINK_PREFIX)
  while (from !== -1) {
    // A window one character past the longest link, so the "id must not run on" rule of `findSessionLinks` sees the next character.
    const window = value.slice(from, from + sessionLinkOf('0'.repeat(36)).length + 1)
    const id = findSessionLinks(window)[0]
    const link = id === undefined ? null : sessionLinkOf(id)
    if (link !== null && window.startsWith(link)) {
      found.push([from, from + link.length, link])
      from = value.indexOf(SESSION_LINK_PREFIX, from + link.length)
    } else {
      from = value.indexOf(SESSION_LINK_PREFIX, from + SESSION_LINK_PREFIX.length)
    }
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

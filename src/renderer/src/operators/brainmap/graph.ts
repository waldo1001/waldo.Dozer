import type { MemoryNote } from '../../../../shared/contracts'

/** Slice 211c (B8.1): the notes as a graph. Pure; the same notes give the same graph. */
export interface GraphNode {
  file: string
  title: string
  chars: number
  changedAt: string
}
export type MapGraph = { nodes: GraphNode[]; edges: [string, string][] }

/** One node per note; one edge per unordered pair of notes where one links to the other. A link to a missing file or to the note itself draws nothing. */
export function graphOf(notes: readonly MemoryNote[]): MapGraph {
  const files = new Set(notes.map((n) => n.file))
  const nodes = notes.map((n) => ({ file: n.file, title: n.title, chars: n.chars, changedAt: n.changedAt }))
  const seen = new Set<string>()
  const edges: [string, string][] = []
  for (const n of notes) {
    for (const link of n.links) {
      if (link === n.file || !files.has(link)) continue
      const pair: [string, string] = n.file < link ? [n.file, link] : [link, n.file]
      const key = JSON.stringify(pair)
      if (seen.has(key)) continue
      seen.add(key)
      edges.push(pair)
    }
  }
  edges.sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) : a[0] < b[0] ? -1 : 1))
  return { nodes, edges }
}

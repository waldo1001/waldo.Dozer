import { describe, expect, it } from 'vitest'
import type { MemoryNote } from '../src/shared/contracts'
import { graphOf } from '../src/renderer/src/operators/brainmap/graph'

// Slice 211c (B8.1): one node per note, one edge per unordered pair of notes where one links to the other.
const note = (file: string, links: string[] = [], over: Partial<MemoryNote> = {}): MemoryNote => ({
  file,
  title: file.replace(/\.md$/, ''),
  chars: 100,
  changedAt: '2026-12-22T10:00:00.000Z',
  loaded: true,
  links,
  ...over
})

describe('graphOf', () => {
  it('draws one edge for A links B and B links A', () => {
    const g = graphOf([note('a.md', ['b.md']), note('b.md', ['a.md']), note('c.md')])
    expect(g.nodes.map((n) => n.file)).toEqual(['a.md', 'b.md', 'c.md'])
    expect(g.edges).toEqual([['a.md', 'b.md']])
  })

  it('draws no edge for a link to a missing file or to itself', () => {
    const g = graphOf([note('a.md', ['gone.md', 'a.md']), note('b.md')])
    expect(g.edges).toEqual([])
  })

  it('draws one edge for a link that is listed twice', () => {
    expect(graphOf([note('a.md', ['b.md', 'b.md']), note('b.md')]).edges).toEqual([['a.md', 'b.md']])
  })

  it('keeps file, title, chars and changedAt on a node', () => {
    const g = graphOf([note('a.md', [], { title: 'Alpha', chars: 42, changedAt: '2026-12-01T00:00:00.000Z' })])
    expect(g.nodes).toEqual([{ file: 'a.md', title: 'Alpha', chars: 42, changedAt: '2026-12-01T00:00:00.000Z' }])
  })
})

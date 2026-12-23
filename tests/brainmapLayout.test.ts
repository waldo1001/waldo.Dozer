import { describe, expect, it } from 'vitest'
import type { MemoryNote } from '../src/shared/contracts'
import { graphOf } from '../src/renderer/src/operators/brainmap/graph'
import { MAP_H, MAP_MARGIN, MAP_W, layoutOf, nodeAt, radiusOf, shortTitle, strengthOf } from '../src/renderer/src/operators/brainmap/layout'

// Slice 211c (B8.2): a deterministic layout in a 1000 x 600 space.
const note = (file: string, links: string[] = [], title = file.replace(/\.md$/, '')): MemoryNote => ({
  file,
  title,
  chars: 100,
  changedAt: '2026-12-22T10:00:00.000Z',
  loaded: true,
  links
})
const dist = (p: { x: number; y: number }): number => Math.hypot(p.x - 500, p.y - 300)

describe('layoutOf', () => {
  const notes = [note('a.md', ['b.md']), note('b.md', ['a.md', 'c.md']), note('c.md'), note('d.md'), note('e.md', ['a.md'])]

  it('gives the same positions twice for the same input', () => {
    expect(layoutOf(graphOf(notes))).toEqual(layoutOf(graphOf(notes)))
  })

  it('keeps every node inside the margin', () => {
    const many = Array.from({ length: 40 }, (_, i) => note(`n${i}.md`, i > 0 ? [`n${i - 1}.md`, `n${(i * 7) % 40}.md`] : []))
    for (const n of layoutOf(graphOf(many))) {
      expect(n.x).toBeGreaterThanOrEqual(MAP_MARGIN)
      expect(n.x).toBeLessThanOrEqual(MAP_W - MAP_MARGIN)
      expect(n.y).toBeGreaterThanOrEqual(MAP_MARGIN)
      expect(n.y).toBeLessThanOrEqual(MAP_H - MAP_MARGIN)
    }
  })

  it('puts a note without an edge farther from the centre than a note with one', () => {
    const out = layoutOf(graphOf([note('a.md', ['b.md']), note('b.md', ['a.md']), note('c.md')]))
    const by = Object.fromEntries(out.map((n) => [n.file, n]))
    expect(dist(by['c.md']!)).toBeGreaterThan(dist(by['a.md']!))
    expect(dist(by['c.md']!)).toBeGreaterThan(dist(by['b.md']!))
  })

  it('moves two linked notes to about the edge distance, and two unlinked ones apart', () => {
    const out = layoutOf(graphOf([note('a.md', ['b.md']), note('b.md')]))
    const d = Math.hypot(out[0]!.x - out[1]!.x, out[0]!.y - out[1]!.y)
    expect(d).toBeGreaterThan(100)
    expect(d).toBeLessThan(200)
  })

  it('handles zero and one note', () => {
    expect(layoutOf(graphOf([]))).toEqual([])
    const one = layoutOf(graphOf([note('a.md')]))
    expect(one).toHaveLength(1)
    expect(one[0]!.file).toBe('a.md')
  })
})

describe('radiusOf, nodeAt and shortTitle', () => {
  it('maps length to 6..16 pixels', () => {
    expect(radiusOf(0)).toBe(6)
    expect(radiusOf(20000)).toBe(16)
    expect(radiusOf(5000)).toBeCloseTo(11, 5)
  })

  it('finds the node under a point', () => {
    const nodes = [
      { file: 'a.md', title: 'A', chars: 0, changedAt: '', x: 100, y: 100 },
      { file: 'b.md', title: 'B', chars: 20000, changedAt: '', x: 300, y: 100 }
    ]
    expect(nodeAt(nodes, 103, 102)?.file).toBe('a.md')
    expect(nodeAt(nodes, 312, 100)?.file).toBe('b.md')
    expect(nodeAt(nodes, 200, 100)).toBeNull()
    expect(nodeAt(nodes, 110, 100)).toBeNull()
    expect(nodeAt(nodes, 110, 100, 4)?.file).toBe('a.md')
  })

  it('cuts a title to 24 characters', () => {
    expect(shortTitle('Short')).toBe('Short')
    expect(shortTitle('x'.repeat(24))).toBe('x'.repeat(24))
    expect([...shortTitle('y'.repeat(40))]).toHaveLength(24)
    expect(shortTitle('y'.repeat(40)).endsWith('…')).toBe(true)
  })
})

describe('strengthOf', () => {
  const now = Date.parse('2026-12-23T12:00:00.000Z')
  it('is full for a note changed in the last 7 days and 55% after', () => {
    expect(strengthOf('2026-12-20T12:00:00.000Z', now)).toBe(1)
    expect(strengthOf('2026-12-10T12:00:00.000Z', now)).toBe(0.55)
    expect(strengthOf('not a date', now)).toBe(0.55)
  })
})

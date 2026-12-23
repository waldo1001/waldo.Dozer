import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { MemoryNote, OperatorMemory } from '../src/shared/contracts'

vi.mock('../src/renderer/src/lib/api', () => ({
  api: {
    operators: { noteRead: vi.fn(), inboxRead: vi.fn() },
    on: () => () => undefined
  }
}))

import { BrainmapView } from '../src/renderer/src/operators/brainmap/Brainmap'
import { MemoryTabView } from '../src/renderer/src/operators/memory/MemoryTab'

// Slice 211c (B8.5): the Brainmap as static markup; the Memory tab's fourth button.
// The spec names this file tests/brainmapView.test.ts; that differs from the existing tests/brainMapView.test.ts only in case, which clobbers it on macOS and Windows (P1).
const note = (file: string): MemoryNote => ({ file, title: file, chars: 10, changedAt: '2026-12-22T10:00:00.000Z', loaded: true, links: [] })
const memory = (notes: MemoryNote[]): OperatorMemory => ({ notes, removed: [], notesChars: 0, cap: 40_000, log: [], inbox: [], filed: [], filedCount: 0 })

describe('BrainmapView', () => {
  it('renders the empty sentence and no canvas without notes', () => {
    const out = renderToStaticMarkup(createElement(BrainmapView, { notes: [], onOpen: () => undefined }))
    expect(out).toContain('Notes appear here as dots, joined where one links to another.')
    expect(out).not.toContain('<canvas')
  })

  it('renders a canvas with notes', () => {
    const out = renderToStaticMarkup(createElement(BrainmapView, { notes: [note('a.md'), note('b.md')], onOpen: () => undefined }))
    expect(out).toContain('<canvas')
    expect(out).not.toContain('Notes appear here')
  })
})

describe('MemoryTabView with the Brainmap', () => {
  const props = { operatorId: 'o1', operatorName: 'Tank', keepMemory: true, loadError: null, onPart: () => undefined }

  it('has four part buttons, the last called Brainmap', () => {
    const out = renderToStaticMarkup(createElement(MemoryTabView, { ...props, memory: memory([]), part: 'notes' }))
    expect(out).toMatch(/>Notes<[\s\S]*>Log<[\s\S]*>Inbox<[\s\S]*>Brainmap</)
  })

  it('shows the map on the Brainmap part', () => {
    const out = renderToStaticMarkup(createElement(MemoryTabView, { ...props, memory: memory([note('a.md')]), part: 'brainmap' }))
    expect(out).toContain('<canvas')
    expect(out).not.toContain('New note')
  })
})

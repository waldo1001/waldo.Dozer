import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { InboxItem, MemoryNote, OperatorMemory } from '../src/shared/contracts'

vi.mock('../src/renderer/src/lib/api', () => ({
  api: {
    operators: { noteRead: vi.fn(), inboxRead: vi.fn() },
    on: () => () => undefined
  }
}))

import { MemoryTabView, type MemoryTabViewProps } from '../src/renderer/src/operators/memory/MemoryTab'

// Slice 211b (B7.3 to B7.7): the Memory tab as static markup of its view.
const note = (over: Partial<MemoryNote> = {}): MemoryNote => ({
  file: 'a.md',
  title: 'Alpha',
  chars: 100,
  changedAt: '2026-12-22T10:00:00.000Z',
  loaded: true,
  links: [],
  ...over
})
const item = (name: string): InboxItem => ({
  name,
  size: 12,
  addedAt: '2026-12-22T10:00:00.000Z'
})
const memory = (over: Partial<OperatorMemory> = {}): OperatorMemory => ({
  notes: [],
  removed: [],
  notesChars: 0,
  cap: 40_000,
  log: [],
  inbox: [],
  filed: [],
  filedCount: 0,
  ...over
})

function render(over: Partial<MemoryTabViewProps> = {}): string {
  const props: MemoryTabViewProps = {
    operatorId: 'o1',
    operatorName: 'Tank',
    keepMemory: true,
    memory: memory(),
    loadError: null,
    part: 'notes',
    onPart: () => undefined,
    ...over
  }
  return renderToStaticMarkup(createElement(MemoryTabView, props))
}

describe('MemoryTabView (B7)', () => {
  it('shows the three part buttons before the map exists, and the counter on Notes', () => {
    const out = render()
    for (const label of ['>Notes<', '>Log<', '>Inbox<']) expect(out).toContain(label)
    expect(out).not.toContain('>Brainmap<')
    expect(out).toContain('Notes: 0 of 40,000 characters in every conversation')
    expect(out).toContain('New note')
  })

  it('with keepMemory off shows only the no-memory sentence', () => {
    const out = render({ keepMemory: false })
    expect(out).toContain('This operator keeps no memory. Turn on Keep memory on the Settings tab.')
    expect(out).not.toContain('>Notes<')
    expect(out).not.toContain('New note')
  })

  it('shows the three empty-state sentences', () => {
    expect(render({ part: 'notes' })).toContain('No notes yet. Your operator writes them as it learns, or add one yourself.')
    expect(render({ part: 'log' })).toContain('Nothing logged yet.')
    expect(render({ part: 'inbox' })).toContain('Nothing waiting.')
  })

  it('lists notes newest first with a not loaded pill, and the Removed notes fold', () => {
    const out = render({
      memory: memory({
        notes: [note({ file: 'a.md', title: 'Alpha' }), note({ file: 'b.md', title: 'Beta', loaded: false })],
        removed: [
          {
            file: 'x-20261201-000000.md',
            title: 'X',
            removedAt: '2026-12-01T00:00:00.000Z'
          },
          {
            file: 'y-20261202-000000.md',
            title: 'Y',
            removedAt: '2026-12-02T00:00:00.000Z'
          }
        ]
      })
    })
    expect(out).toContain('Alpha')
    expect(out).toMatch(/Beta[\s\S]*not loaded/)
    expect(out.match(/not loaded/g)).toHaveLength(1)
    expect(out).toContain('Removed notes (2)')
    expect(out).toContain('Restore')
    expect(out).not.toContain('No notes yet.')
  })

  it('shows the log lines as they come and the Filed fold with its count', () => {
    expect(
      render({
        part: 'log',
        memory: memory({ log: ['- 2026-12-22 14:05 did this'] })
      })
    ).toContain('- 2026-12-22 14:05 did this')
    const inbox = render({
      part: 'inbox',
      memory: memory({
        inbox: [item('note-1.md')],
        filed: [item('old.md')],
        filedCount: 12
      })
    })
    expect(inbox).toContain('note-1.md')
    expect(inbox).toContain('Filed (12)')
    expect(inbox).not.toContain('Nothing waiting.')
  })

  it('shows a load error and a loading state', () => {
    expect(render({ memory: null, loadError: 'Boom.' })).toContain('<p class="form-error">Boom.</p>')
    expect(render({ memory: null })).toContain('Loading')
  })
})

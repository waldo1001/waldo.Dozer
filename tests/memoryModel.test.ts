import { describe, expect, it, vi } from 'vitest'
import type { MemoryNote, OperatorMemory } from '../src/shared/contracts'

vi.mock('../src/renderer/src/lib/api', () => ({
  api: { operators: {}, on: () => () => undefined }
}))

import {
  NOTES_VIRTUAL_DIR,
  counterText,
  isNotLoaded,
  keepsMemory,
  noteFileOfRef,
  notesNewestFirst,
  problemWithInboxFile,
  problemWithNewTitle,
  sizeText,
  whenText
} from '../src/renderer/src/operators/memory/model'

// Slice 211b (B7): the pure rules of the Memory tab.
const note = (over: Partial<MemoryNote> = {}): MemoryNote => ({
  file: 'a.md',
  title: 'A',
  chars: 100,
  changedAt: '2026-12-22T10:00:00.000Z',
  loaded: true,
  links: [],
  ...over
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

describe('counterText (B7.5)', () => {
  it('counts every note, loaded or not, with thousands separators', () => {
    const m = memory({
      notesChars: 31_200,
      notes: [note({ chars: 30_000, loaded: true }), note({ file: 'b.md', title: 'B', chars: 1_200, loaded: false })]
    })
    expect(counterText(m)).toBe('Notes: 31,200 of 40,000 characters in every conversation')
  })
  it('reads 0 for no notes', () => {
    expect(counterText(memory())).toBe('Notes: 0 of 40,000 characters in every conversation')
  })
})

describe('notesNewestFirst (B7.5)', () => {
  it('sorts by change time, newest first, then by file name', () => {
    const list = [
      note({ file: 'old.md', changedAt: '2026-12-01T00:00:00.000Z' }),
      note({ file: 'b.md', changedAt: '2026-12-22T00:00:00.000Z' }),
      note({ file: 'a.md', changedAt: '2026-12-22T00:00:00.000Z' })
    ]
    expect(notesNewestFirst(list).map((n) => n.file)).toEqual(['a.md', 'b.md', 'old.md'])
    expect(list[0]!.file).toBe('old.md')
  })
})

describe('isNotLoaded (B7.5)', () => {
  it('is true only for a note that is not in every conversation', () => {
    expect(isNotLoaded(note({ loaded: false }))).toBe(true)
    expect(isNotLoaded(note({ loaded: true }))).toBe(false)
  })
})

describe('keepsMemory (B7.2)', () => {
  it('reads a record without the flag as true for a Dozer folder and false for an existing one', () => {
    expect(keepsMemory({ homeKind: 'dozer' })).toBe(true)
    expect(keepsMemory({ homeKind: 'existing' })).toBe(false)
    expect(keepsMemory({ homeKind: 'existing', keepMemory: true })).toBe(true)
    expect(keepsMemory({ homeKind: 'dozer', keepMemory: false })).toBe(false)
  })
})

describe('problemWithNewTitle (B2.1 as main counts it)', () => {
  const notes = [note({ file: 'customers.md', title: 'Customers' })]
  it('names the three problems', () => {
    expect(problemWithNewTitle('  ', notes)).toBe('Give the note a title.')
    expect(problemWithNewTitle('x'.repeat(61), notes)).toBe('Titles can be 60 characters at most.')
    expect(problemWithNewTitle('CUSTOMERS', notes)).toBe('Another note is already called CUSTOMERS.')
  })
  it('lets a note keep its own title and accepts a free one', () => {
    expect(problemWithNewTitle('customers', notes, 'customers.md')).toBeNull()
    expect(problemWithNewTitle('Projects', notes)).toBeNull()
  })
})

describe('problemWithInboxFile (B7.7)', () => {
  it('refuses a file over 5 MB and takes one of exactly 5 MB', () => {
    expect(problemWithInboxFile(5 * 1024 * 1024 + 1)).toBe('A file can be 5 MB at most.')
    expect(problemWithInboxFile(5 * 1024 * 1024)).toBeNull()
  })
})

describe('noteFileOfRef (B7.5)', () => {
  it('maps a resolved link to the note file inside the virtual folder only', () => {
    expect(noteFileOfRef({ path: `${NOTES_VIRTUAL_DIR}/customers.md`, line: null })).toBe('customers.md')
    expect(noteFileOfRef({ path: '/elsewhere/customers.md', line: null })).toBeNull()
    expect(noteFileOfRef({ path: `${NOTES_VIRTUAL_DIR}/sub/x.md`, line: null })).toBeNull()
  })
})

describe('sizeText and whenText', () => {
  it('writes sizes for people', () => {
    expect(sizeText(12)).toBe('12 bytes')
    expect(sizeText(1)).toBe('1 byte')
    expect(sizeText(1536)).toBe('1.5 KB')
    expect(sizeText(3 * 1024 * 1024)).toBe('3.0 MB')
  })
  it('writes the date and time in local time', () => {
    expect(whenText('2026-12-22T10:00:00.000Z')).toMatch(/^2026-12-2[23] \d\d:\d\d$/)
  })
})

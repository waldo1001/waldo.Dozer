import { describe, expect, it } from 'vitest'
import { fileOfTitle, linksOf, loadedNotes, logLine, titleOfNote, MEMORY_SERVER, MEMORY_TOOLS, NOTES_CAP } from '../src/shared/operatorMemory'

// Slice 211a (B1.3, B1.4, B2.9, B3.2): the pure rules of operator memory.

describe('fileOfTitle', () => {
  it('lower-cases and joins runs of other characters with one dash', () => {
    expect(fileOfTitle('Customers & Leads', new Set())).toBe('customers-leads.md')
  })
  it('falls back to note.md when nothing is left', () => {
    expect(fileOfTitle('!!!', new Set())).toBe('note.md')
  })
  it('adds -2, -3 for a taken name', () => {
    expect(fileOfTitle('Customers & Leads', new Set(['customers-leads.md']))).toBe('customers-leads-2.md')
    expect(fileOfTitle('Customers & Leads', new Set(['customers-leads.md', 'customers-leads-2.md']))).toBe('customers-leads-3.md')
  })
  it('cuts the name to 60 characters before .md', () => {
    expect(fileOfTitle('a'.repeat(80), new Set())).toBe(`${'a'.repeat(60)}.md`)
  })
})

describe('titleOfNote', () => {
  it('reads the first heading line', () => {
    expect(titleOfNote('a.md', '# Hello\n\ntext')).toBe('Hello')
  })
  it('uses the file name without .md when there is no heading', () => {
    expect(titleOfNote('a.md', 'just text')).toBe('a')
  })
})

describe('linksOf', () => {
  it('returns the file names of other notes, each once, dropping ./ and #fragment, ignoring URLs and unknown files', () => {
    expect(linksOf('[x](b.md) [y](./c.md#top) [z](https://e.org/b.md) [w](d.md) [again](b.md)', new Set(['b.md', 'c.md']))).toEqual(['b.md', 'c.md'])
  })
})

describe('loadedNotes', () => {
  it('skips a note that does not fit and still takes a smaller, older one', () => {
    const notes = [
      { file: 'a.md', chars: 30_000 },
      { file: 'b.md', chars: 15_000 },
      { file: 'c.md', chars: 9_000 }
    ]
    expect([...loadedNotes(notes)]).toEqual(['a.md', 'c.md'])
  })
  it('has the cap of the spec', () => {
    expect(NOTES_CAP).toBe(40_000)
  })
})

describe('logLine', () => {
  it('trims, turns line breaks into spaces and stamps local time', () => {
    expect(logLine(' did\nthis ', new Date(2026, 11, 22, 14, 5))).toBe('- 2026-12-22 14:05 did this')
  })
})

describe('names', () => {
  it('has the server and the nine tools', () => {
    expect(MEMORY_SERVER).toBe('dozer-memory')
    expect(MEMORY_TOOLS).toHaveLength(9)
  })
})

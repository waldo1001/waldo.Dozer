import { describe, expect, it } from 'vitest'
import { memoryAppend } from '../src/main/operators/memory/prompt'

// Slice 211a (B3.1 to B3.4, P12): the text a conversation is told about its memory.

const note = (title: string, file: string, text: string, loaded = true) => ({ title, file, text, loaded })

describe('memoryAppend', () => {
  it('starts with # Your memory and holds the seven numbered rules', () => {
    const text = memoryAppend({ notes: [], log: [], inbox: [] })
    expect(text.startsWith('# Your memory\n\nYou have a memory that lasts across conversations. Use the memory tools; they never ask the user.\n')).toBe(true)
    for (let i = 1; i <= 7; i++) expect(text).toContain(`\n${i}. `)
    expect(text).not.toContain('\n8. ')
    expect(text).toContain('7. Never put passwords, keys or tokens in memory.\nA note can be 20,000 characters at most and a title 60.\n')
    expect(text).toContain('6. Never delete a note or an inbox item. Remove a note you no longer need with the remove tool.')
  })

  it('lists loaded notes as ### <title> (<file>) in the order given, and an unloaded one only under Notes not loaded', () => {
    const text = memoryAppend({
      notes: [note('Customers', 'customers.md', 'Acme pays late.'), note('Projects', 'projects.md', 'See [Customers](customers.md).'), note('Old', 'old.md', 'x'.repeat(50), false)],
      log: [],
      inbox: []
    })
    expect(text).toContain('## Notes\n\n### Customers (customers.md)\nAcme pays late.\n\n### Projects (projects.md)\nSee [Customers](customers.md).\n\n## Notes not loaded (read them with read_note)\n- Old (old.md)\n')
    expect(text.indexOf('### Customers')).toBeLessThan(text.indexOf('### Projects'))
    expect(text).not.toContain('### Old')
    expect(text).not.toContain('x'.repeat(50))
  })

  it('reads (none) under an empty part and leaves the not-loaded heading out when every note is loaded', () => {
    const empty = memoryAppend({ notes: [], log: [], inbox: [] })
    expect(empty).toContain('## Notes\n(none)\n')
    expect(empty).toContain('## Log, newest first\n(none)\n')
    expect(empty).toContain('## Inbox, waiting\n(none)')
    expect(empty).not.toContain('Notes not loaded')
    const loaded = memoryAppend({ notes: [note('A', 'a.md', 'x')], log: [], inbox: [] })
    expect(loaded).not.toContain('Notes not loaded')
  })

  it('holds 30 log lines of 40 and every waiting inbox name', () => {
    const log = Array.from({ length: 40 }, (_, i) => `- 2026-12-22 14:05 line ${i}`)
    const text = memoryAppend({ notes: [], log, inbox: ['note-1.md', 'a b.pdf'] })
    expect(text).toContain('- 2026-12-22 14:05 line 0\n')
    expect(text).toContain('- 2026-12-22 14:05 line 29')
    expect(text).not.toContain('line 30')
    expect(text).toContain('## Inbox, waiting\n- note-1.md\n- a b.pdf')
  })
})

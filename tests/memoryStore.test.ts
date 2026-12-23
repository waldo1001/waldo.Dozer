import { existsSync, mkdtempSync, readdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createMemoryStore } from '../src/main/operators/memory/store'

// Slice 211a (B1.2): the folder, its modes, and that nothing is ever deleted.

const NOW = (): Date => new Date(2026, 11, 22, 14, 5, 9)

function scratch(): string {
  return join(mkdtempSync(join(tmpdir(), 'dozer-memory-store-')), 'memory')
}

function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesUnder(join(dir, e.name)) : [join(dir, e.name)]))
}

describe('the folder', () => {
  it.skipIf(process.platform === 'win32')('has its five sub-folders at 0700 after the first call and writes files at 0600 (POSIX modes)', () => {
    const dir = scratch()
    const store = createMemoryStore(dir, NOW)
    store.saveNote({ title: 'Customers', text: 'Acme pays late.' })
    for (const sub of ['notes', 'removed', 'log', 'inbox', join('inbox', 'done')]) {
      expect(statSync(join(dir, sub)).mode & 0o777, sub).toBe(0o700)
    }
    expect(statSync(dir).mode & 0o777).toBe(0o700)
    expect(statSync(join(dir, 'notes', 'customers.md')).mode & 0o777).toBe(0o600)
  })

  it('never lets the count of files drop across save, rename, remove, restore and file', () => {
    const dir = scratch()
    const store = createMemoryStore(dir, NOW)
    let seen = 0
    const check = (): void => {
      const n = filesUnder(dir).length
      expect(n).toBeGreaterThanOrEqual(seen)
      seen = n
    }
    store.saveNote({ title: 'One', text: 'x' })
    check()
    store.saveNote({ title: 'Two', text: '[one](one.md)' })
    check()
    store.saveNote({ title: 'One', text: 'y' })
    check()
    store.saveNote({ title: 'Uno', text: 'y', file: 'one.md' })
    check()
    store.addLog('did a thing')
    check()
    store.removeNote('two.md')
    check()
    const removed = readdirSync(join(dir, 'removed'))[0]!
    store.restoreNote(removed)
    check()
    const added = store.addInboxText('call Bob')
    expect(added.ok).toBe(true)
    check()
    if (added.ok) store.fileInboxItem(added.name)
    check()
    expect(seen).toBeGreaterThanOrEqual(4)
  })
})

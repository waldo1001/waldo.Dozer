import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { createMemoryStore } from '../src/main/operators/memory/store'
import { memoryHandlersOf, memoryServer } from '../src/main/operators/memory/tools'
import { dayOf, MEMORY_SERVER } from '../src/shared/operatorMemory'

// Slice 211a (B5.2, B5.3): the nine tools, through the handlers the fake SDK uses.

function setup() {
  const dir = join(mkdtempSync(join(tmpdir(), 'dozer-memory-tools-')), 'memory')
  const store = createMemoryStore(dir, () => new Date(2026, 11, 22, 14, 5, 9))
  const onChanged = vi.fn()
  const config = memoryServer(store, onChanged)
  const handlers = memoryHandlersOf(config)
  if (!handlers) throw new Error('no handlers')
  return { dir, store, onChanged, config, h: handlers }
}

describe('memoryServer', () => {
  it('is an sdk server called dozer-memory with handlers for the nine tools', () => {
    const { config, h } = setup()
    expect((config as unknown as { name: string }).name).toBe(MEMORY_SERVER)
    expect(Object.keys(h).sort()).toEqual(['add_log', 'file_inbox_item', 'list_inbox', 'list_notes', 'read_inbox_item', 'read_note', 'remove_note', 'rename_note', 'save_note'])
    expect(memoryHandlersOf({})).toBeUndefined()
    expect(memoryHandlersOf(undefined)).toBeUndefined()
  })

  it('save_note answers Saved <title> (<file>). and writes the file', async () => {
    const { dir, h } = setup()
    expect(await h['save_note']!({ title: 'Customers', text: 'Acme pays late.' })).toEqual({ text: 'Saved Customers (customers.md).', isError: false })
    expect(readFileSync(join(dir, 'notes', 'customers.md'), 'utf8')).toBe('# Customers\n\nAcme pays late.')
  })

  it('read_note, list_notes, rename_note and remove_note', async () => {
    const { h } = setup()
    await h['save_note']!({ title: 'Customers', text: 'Acme pays late.' })
    expect(await h['read_note']!({ title: 'Customers' })).toEqual({ text: 'Acme pays late.', isError: false })
    expect(await h['read_note']!({ title: 'Nobody' })).toEqual({ text: 'No note is called Nobody.', isError: true })
    expect(await h['list_notes']!({})).toEqual({ text: `Customers (customers.md), 15 characters, changed ${dayOf(new Date())}`, isError: false }) // the day is the file's own mtime
    expect(await h['rename_note']!({ title: 'Customers', new_title: 'Clients' })).toEqual({ text: 'Renamed to Clients (clients.md).', isError: false })
    expect(await h['rename_note']!({ title: 'Customers', new_title: 'X' })).toEqual({ text: 'No note is called Customers.', isError: true })
    expect(await h['remove_note']!({ title: 'Clients' })).toEqual({ text: 'Removed Clients. The user can bring it back.', isError: false })
    expect(await h['list_notes']!({})).toEqual({ text: 'No notes yet.', isError: false })
  })

  it('returns the error text of the rule as an error', async () => {
    const { h } = setup()
    expect(await h['save_note']!({ title: '', text: 'x' })).toEqual({ text: 'Give the note a title.', isError: true })
  })

  it('add_log answers Logged. and the month file has one line', async () => {
    const { dir, h } = setup()
    expect(await h['add_log']!({ text: 'shipped the report' })).toEqual({ text: 'Logged.', isError: false })
    expect(readFileSync(join(dir, 'log', '2026-12.md'), 'utf8')).toBe('- 2026-12-22 14:05 shipped the report\n')
  })

  it('list_inbox, file_inbox_item and read_inbox_item', async () => {
    const { dir, store, h } = setup()
    expect(await h['list_inbox']!({})).toEqual({ text: 'Nothing waiting.', isError: false })
    const added = store.addInboxText('call Bob')
    if (!added.ok) throw new Error('add failed')
    expect(await h['list_inbox']!({})).toEqual({ text: `${added.name}, 8 bytes`, isError: false })
    expect(await h['read_inbox_item']!({ name: added.name })).toEqual({ text: 'call Bob', isError: false })
    expect(await h['file_inbox_item']!({ name: added.name })).toEqual({ text: `Filed ${added.name}.`, isError: false })
    expect(await h['file_inbox_item']!({ name: added.name })).toEqual({ text: 'No such inbox item.', isError: true })
    store.addInboxFile('x.bin', new Uint8Array([0, 1, 2]))
    expect(await h['read_inbox_item']!({ name: 'x.bin' })).toEqual({ text: `x.bin is not text. Open it with your Read tool at ${join(dir, 'inbox', 'x.bin')}.`, isError: false })
    expect(await h['read_inbox_item']!({ name: 'nope' })).toEqual({ text: 'No such inbox item.', isError: true })
  })

  it('says a text file over 200,000 characters is not text', async () => {
    const { store, h } = setup()
    store.addInboxFile('long.txt', new Uint8Array(200_001).fill(97))
    const out = await h['read_inbox_item']!({ name: 'long.txt' })
    expect(out.text).toContain('long.txt is not text.')
  })

  it('calls onChanged once per successful tool and not for a refused one or a read', async () => {
    const { h, onChanged, store } = setup()
    await h['save_note']!({ title: 'A', text: 'x' })
    expect(onChanged).toHaveBeenCalledTimes(1)
    await h['add_log']!({ text: 'x' })
    expect(onChanged).toHaveBeenCalledTimes(2)
    await h['save_note']!({ title: '', text: 'x' })
    await h['read_note']!({ title: 'A' })
    await h['list_notes']!({})
    expect(onChanged).toHaveBeenCalledTimes(2)
    const added = store.addInboxText('hi')
    if (!added.ok) throw new Error('add failed')
    await h['file_inbox_item']!({ name: added.name })
    await h['rename_note']!({ title: 'A', new_title: 'B' })
    await h['remove_note']!({ title: 'B' })
    expect(onChanged).toHaveBeenCalledTimes(5)
  })
})

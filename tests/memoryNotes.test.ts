import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createMemoryStore } from '../src/main/operators/memory/store'

// Slice 211a (B2.1 to B2.5): notes.

let clock = new Date(2026, 11, 22, 14, 5, 9)
const now = (): Date => clock

function setup() {
  clock = new Date(2026, 11, 22, 14, 5, 9)
  const dir = join(mkdtempSync(join(tmpdir(), 'dozer-memory-notes-')), 'memory')
  return { dir, store: createMemoryStore(dir, now) }
}

describe('saveNote', () => {
  it('creates notes/<file>.md that starts with # <title>, and a second save with the same title keeps the file', () => {
    const { dir, store } = setup()
    const first = store.saveNote({ title: 'Customers', text: 'Acme pays late.' })
    expect(first).toMatchObject({ ok: true, file: 'customers.md' })
    expect(readFileSync(join(dir, 'notes', 'customers.md'), 'utf8')).toBe('# Customers\n\nAcme pays late.')
    const second = store.saveNote({ title: 'Customers', text: 'Acme pays on time now.' })
    expect(second).toMatchObject({ ok: true, file: 'customers.md' })
    expect(readdirSync(join(dir, 'notes'))).toEqual(['customers.md'])
    expect(readFileSync(join(dir, 'notes', 'customers.md'), 'utf8')).toBe('# Customers\n\nAcme pays on time now.')
  })

  it('refuses an empty title, a 61 character title and a title taken in another case, and a text of 20,001 characters', () => {
    const { store } = setup()
    store.saveNote({ title: 'Customers', text: 'x' })
    expect(store.saveNote({ title: '   ', text: 'x' })).toEqual({ ok: false, error: 'Give the note a title.' })
    expect(store.saveNote({ title: 'a'.repeat(61), text: 'x' })).toEqual({ ok: false, error: 'Titles can be 60 characters at most.' })
    expect(store.saveNote({ title: 'customers', text: 'x' })).toEqual({ ok: false, error: 'Another note is already called customers.' })
    expect(store.saveNote({ title: 'Big', text: 'x'.repeat(20_001) })).toEqual({ ok: false, error: 'A note can be 20,000 characters at most.' })
    expect(store.saveNote({ title: 'Big', text: 'x'.repeat(20_000) }).ok).toBe(true)
  })

  it('answers changed for an old base version, and writes with overwrite', () => {
    const { dir, store } = setup()
    const first = store.saveNote({ title: 'Customers', text: 'one' })
    if (!first.ok) throw new Error('save failed')
    clock = new Date(2026, 11, 22, 14, 6, 9)
    store.saveNote({ title: 'Customers', text: 'two (operator)' })
    const stale = store.saveNote({ title: 'Customers', text: 'three (user)', file: 'customers.md', base: { version: first.version } })
    expect(stale).toEqual({ ok: false, reason: 'changed' })
    expect(readFileSync(join(dir, 'notes', 'customers.md'), 'utf8')).toBe('# Customers\n\ntwo (operator)')
    const forced = store.saveNote({ title: 'Customers', text: 'three (user)', file: 'customers.md', base: { version: first.version, overwrite: true } })
    expect(forced.ok).toBe(true)
    expect(readFileSync(join(dir, 'notes', 'customers.md'), 'utf8')).toBe('# Customers\n\nthree (user)')
  })

  it('accepts the current version as base', () => {
    const { store } = setup()
    const first = store.saveNote({ title: 'Customers', text: 'one' })
    if (!first.ok) throw new Error('save failed')
    const read = store.readNote('customers.md')
    if (!read.ok) throw new Error('read failed')
    expect(read.version).toBe(first.version)
    expect(store.saveNote({ title: 'Customers', text: 'two', file: 'customers.md', base: { version: read.version } }).ok).toBe(true)
  })
})

describe('rename', () => {
  it('moves the file, changes the heading and repoints links of other notes', () => {
    const { dir, store } = setup()
    store.saveNote({ title: 'Customers', text: 'Acme.' })
    store.saveNote({ title: 'Projects', text: 'See [a](customers.md) and [b](./customers.md#top) and [c](other.md).' })
    const renamed = store.saveNote({ title: 'Clients', text: 'Acme.', file: 'customers.md' })
    expect(renamed).toMatchObject({ ok: true, file: 'clients.md' })
    expect(existsSync(join(dir, 'notes', 'customers.md'))).toBe(false)
    expect(readFileSync(join(dir, 'notes', 'clients.md'), 'utf8')).toBe('# Clients\n\nAcme.')
    expect(readFileSync(join(dir, 'notes', 'projects.md'), 'utf8')).toBe('# Projects\n\nSee [a](clients.md) and [b](./clients.md#top) and [c](other.md).')
  })

  it('repoints only the target when the link text holds the same string', () => {
    const { dir, store } = setup()
    store.saveNote({ title: 'Customers', text: 'Acme.' })
    store.saveNote({ title: 'Projects', text: 'See [customers.md](customers.md) and [./customers.md](./customers.md) and [x](customers.md "t").' })
    store.saveNote({ title: 'Clients', text: 'Acme.', file: 'customers.md' })
    expect(readFileSync(join(dir, 'notes', 'projects.md'), 'utf8')).toBe('# Projects\n\nSee [customers.md](clients.md) and [./customers.md](./clients.md) and [x](clients.md "t").')
  })

  it('refuses a new title that another note has', () => {
    const { store } = setup()
    store.saveNote({ title: 'A', text: 'x' })
    store.saveNote({ title: 'B', text: 'y' })
    expect(store.saveNote({ title: 'b', text: 'x', file: 'a.md' })).toEqual({ ok: false, error: 'Another note is already called b.' })
  })
})

describe('remove and restore', () => {
  it('moves the note into removed/ with a time suffix and brings it back', () => {
    const { dir, store } = setup()
    store.saveNote({ title: 'Customers', text: 'Acme.' })
    expect(store.removeNote('customers.md')).toEqual({ ok: true })
    expect(existsSync(join(dir, 'notes', 'customers.md'))).toBe(false)
    expect(readdirSync(join(dir, 'removed'))).toEqual(['customers-20261222-140509.md'])
    expect(store.removed()).toMatchObject([{ file: 'customers-20261222-140509.md', title: 'Customers' }])
    expect(store.restoreNote('customers-20261222-140509.md')).toMatchObject({ ok: true, file: 'customers.md' })
    expect(readFileSync(join(dir, 'notes', 'customers.md'), 'utf8')).toBe('# Customers\n\nAcme.')
    expect(readdirSync(join(dir, 'removed'))).toEqual([])
  })

  it('restores under <title> (restored) when the title was taken meanwhile', () => {
    const { dir, store } = setup()
    store.saveNote({ title: 'Customers', text: 'old' })
    store.removeNote('customers.md')
    store.saveNote({ title: 'Customers', text: 'new' })
    const restored = store.restoreNote(readdirSync(join(dir, 'removed'))[0]!)
    expect(restored.ok).toBe(true)
    if (!restored.ok) return
    expect(store.readNote(restored.file)).toMatchObject({ ok: true, title: 'Customers (restored)', text: 'old' })
    expect(readFileSync(join(dir, 'notes', 'customers.md'), 'utf8')).toBe('# Customers\n\nnew')
  })

  it('refuses an unknown note', () => {
    const { store } = setup()
    expect(store.removeNote('nope.md')).toEqual({ ok: false, error: 'No such note.' })
    expect(store.restoreNote('nope.md')).toEqual({ ok: false, error: 'No such note.' })
  })

  it('never reaches outside the folder with a crafted name', () => {
    const { store } = setup()
    expect(store.readNote('../log/x.md')).toEqual({ ok: false, error: 'No such note.' })
    expect(store.removeNote('../inbox/x')).toEqual({ ok: false, error: 'No such note.' })
  })
})

describe('hardening', () => {
  it('treats a link or folder named <x>.md in notes/ as a taken file name', () => {
    const { dir, store } = setup()
    store.saveNote({ title: 'One', text: 'x' })
    const outside = join(dir, '..', 'outside.md')
    writeFileSync(outside, 'keep me')
    symlinkSync(outside, join(dir, 'notes', 'two.md'))
    mkdirSync(join(dir, 'notes', 'three.md'))
    expect(store.saveNote({ title: 'Two', text: 'y' })).toMatchObject({ ok: true, file: 'two-2.md' })
    expect(readFileSync(outside, 'utf8')).toBe('keep me')
    expect(store.saveNote({ title: 'Three', text: 'y' })).toMatchObject({ ok: true, file: 'three-2.md' })
    expect(store.saveNote({ title: 'Uno', text: 'x', file: 'one.md' })).toMatchObject({ ok: true, file: 'uno.md' })
    // A rename onto a taken name picks the next free one and leaves the link alone.
    symlinkSync(outside, join(dir, 'notes', 'four.md'))
    expect(store.saveNote({ title: 'Four', text: 'x', file: 'uno.md' })).toMatchObject({ ok: true, file: 'four-2.md' })
    expect(readFileSync(outside, 'utf8')).toBe('keep me')
  })

  it('leaves no temp file behind and does not reuse a stale temp name', () => {
    const { dir, store } = setup()
    store.saveNote({ title: 'One', text: 'x' })
    writeFileSync(join(dir, 'notes', '.one.md.tmp'), 'stale')
    expect(store.saveNote({ title: 'One', text: 'y' }).ok).toBe(true)
    expect(readdirSync(join(dir, 'notes'), { encoding: 'utf8' }).filter((n) => n.endsWith('.tmp'))).toEqual(['.one.md.tmp'])
  })
})

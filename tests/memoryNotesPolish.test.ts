import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryStore } from '../src/main/operators/memory/store'
import { afterRenameResult, newNoteRequest, resultError } from '../src/renderer/src/operators/memory/model'

// Slice 219b (B4, B5): New note is create-only; a Rename that hits a changed note reads it again.

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'dozer-memory-polish-'))
  dirs.push(root)
  const dir = join(root, 'memory')
  return { dir, store: createMemoryStore(dir, () => new Date(2026, 11, 23, 10, 0, 0)) }
}
const file = (dir: string): string => readFileSync(join(dir, 'notes', 'customers.md'), 'utf8')

describe('saveNote with createOnly (B4)', () => {
  it('T12: creates the note on an empty folder', () => {
    const { dir, store } = setup()
    expect(store.saveNote({ title: 'Customers', text: 'a', createOnly: true })).toMatchObject({ ok: true, file: 'customers.md' })
    expect(file(dir)).toBe('# Customers\n\na')
  })

  it('T13: refuses a title that exists and keeps the text', () => {
    const { dir, store } = setup()
    store.saveNote({ title: 'Customers', text: 'a' })
    expect(store.saveNote({ title: 'Customers', text: 'b', createOnly: true })).toEqual({ ok: false, error: 'Another note is already called Customers.' })
    expect(file(dir)).toBe('# Customers\n\na')
  })

  it('T14: refuses the title in another case too', () => {
    const { dir, store } = setup()
    store.saveNote({ title: 'Customers', text: 'a' })
    expect(store.saveNote({ title: 'customers', text: 'b', createOnly: true })).toEqual({ ok: false, error: 'Another note is already called customers.' })
    expect(file(dir)).toBe('# Customers\n\na')
  })

  it('T15: without createOnly it still replaces the text (the model tool)', () => {
    const { dir, store } = setup()
    store.saveNote({ title: 'Customers', text: 'a' })
    expect(store.saveNote({ title: 'Customers', text: 'b' })).toMatchObject({ ok: true })
    expect(file(dir)).toBe('# Customers\n\nb')
  })

  it('T16: with file set, createOnly is ignored', () => {
    const { dir, store } = setup()
    const first = store.saveNote({ title: 'Customers', text: 'a' })
    if (!first.ok) throw new Error('save')
    expect(store.saveNote({ file: 'customers.md', title: 'Customers', text: 'b', base: { version: first.version }, createOnly: true })).toMatchObject({ ok: true })
    expect(file(dir)).toBe('# Customers\n\nb')
  })
})

describe('the decisions of NotesPart (B4.4, B5)', () => {
  it('T18: a new note is sent as create-only', () => {
    expect(newNoteRequest('Projects', '')).toEqual({ title: 'Projects', text: '', createOnly: true })
  })

  it('T19: only a rename refused as changed reads the note again, and the form shows the conflict', () => {
    const changed = { ok: false, reason: 'changed' } as const
    expect(afterRenameResult(changed)).toBe('reread')
    expect(resultError(changed)).toBe('This note changed on disk.')
    expect(afterRenameResult({ ok: false, error: 'Another note is already called X.' })).toBe('error')
    expect(afterRenameResult({ ok: true })).toBe('done')
  })
})

import { existsSync, mkdirSync, rmSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createMemoryStore } from '../src/main/operators/memory/store'
import { INBOX_FILE_MAX, INBOX_MAX } from '../src/shared/operatorMemory'

// Slice 211a (B1.4, B1.5, B2.6 to B2.8): inbox and log.

function setup() {
  const dir = join(mkdtempSync(join(tmpdir(), 'dozer-memory-inbox-')), 'memory')
  const now = (): Date => new Date(2026, 11, 22, 14, 5, 9)
  return { dir, store: createMemoryStore(dir, now) }
}

describe('inbox', () => {
  it('names a text item note-<stamp>.md', () => {
    const { dir, store } = setup()
    expect(store.addInboxText('call Bob')).toEqual({ ok: true, name: 'note-20261222-140509.md' })
    expect(readFileSync(join(dir, 'inbox', 'note-20261222-140509.md'), 'utf8')).toBe('call Bob')
  })

  it('stores a dropped file with unsafe characters replaced, and -2 for the same name again', () => {
    const { dir, store } = setup()
    expect(store.addInboxFile('a b?.pdf', new Uint8Array([1, 2, 3]))).toEqual({ ok: true, name: 'a b_.pdf' })
    expect(store.addInboxFile('a b?.pdf', new Uint8Array([4]))).toEqual({ ok: true, name: 'a b_-2.pdf' })
    expect(readdirSync(join(dir, 'inbox')).sort()).toEqual(['a b_-2.pdf', 'a b_.pdf', 'done'])
  })

  it('never lets a name leave the inbox folder', () => {
    const { dir, store } = setup()
    const added = store.addInboxFile('../../evil', new Uint8Array([1]))
    expect(added.ok).toBe(true)
    if (!added.ok) return
    expect(added.name).not.toContain('/')
    expect(existsSync(join(dir, 'inbox', added.name))).toBe(true)
    const dots = store.addInboxFile('..', new Uint8Array([1]))
    expect(dots).toMatchObject({ ok: true })
    if (dots.ok) expect(dots.name).not.toMatch(/^\.+$/)
  })

  it('refuses a file of 5 MB + 1 byte and accepts exactly 5 MB', () => {
    const { store } = setup()
    expect(store.addInboxFile('big.bin', new Uint8Array(INBOX_FILE_MAX + 1))).toEqual({ ok: false, error: 'A file can be 5 MB at most.' })
    expect(store.addInboxFile('big.bin', new Uint8Array(INBOX_FILE_MAX)).ok).toBe(true)
  })

  it('refuses empty text and text over 20,000 characters', () => {
    const { store } = setup()
    expect(store.addInboxText('  ')).toEqual({ ok: false, error: 'Type something first.' })
    expect(store.addInboxText('x'.repeat(20_001))).toEqual({ ok: false, error: 'Text can be 20,000 characters at most.' })
  })

  it('refuses the 21st waiting item with the inbox-full text, for text and file alike', () => {
    const { store } = setup()
    for (let i = 0; i < INBOX_MAX; i++) expect(store.addInboxFile(`f${i}.txt`, new Uint8Array([1])).ok).toBe(true)
    const full = { ok: false, error: 'The inbox is full. Let the operator file what is waiting first.' }
    expect(store.addInboxFile('one-more.txt', new Uint8Array([1]))).toEqual(full)
    expect(store.addInboxText('one more')).toEqual(full)
  })

  it('files an item into inbox/done, with a suffix on a clash, and a filed item no longer counts as waiting', () => {
    const { dir, store } = setup()
    store.addInboxFile('a.txt', new Uint8Array([1]))
    expect(store.fileInboxItem('a.txt')).toEqual({ ok: true, name: 'a.txt' })
    expect(existsSync(join(dir, 'inbox', 'a.txt'))).toBe(false)
    expect(existsSync(join(dir, 'inbox', 'done', 'a.txt'))).toBe(true)
    store.addInboxFile('a.txt', new Uint8Array([2]))
    store.fileInboxItem('a.txt')
    expect(readdirSync(join(dir, 'inbox', 'done')).sort()).toEqual(['a-2.txt', 'a.txt'])
    expect(store.inbox()).toEqual([])
    expect(store.filed().count).toBe(2)
  })

  it('answers No such inbox item. for an unknown or crafted name', () => {
    const { store } = setup()
    expect(store.fileInboxItem('nope.txt')).toEqual({ ok: false, error: 'No such inbox item.' })
    expect(store.fileInboxItem('../notes/x.md')).toEqual({ ok: false, error: 'No such inbox item.' })
    expect(store.fileInboxItem('done')).toEqual({ ok: false, error: 'No such inbox item.' })
  })

  it('previews text, and says other for binary and for large files', () => {
    const { store } = setup()
    store.addInboxText('call Bob')
    store.addInboxFile('x.bin', new Uint8Array([0, 1, 2]))
    expect(store.readInbox('note-20261222-140509.md', false)).toEqual({ ok: true, kind: 'text', text: 'call Bob' })
    expect(store.readInbox('x.bin', false)).toEqual({ ok: true, kind: 'other', size: 3 })
    store.addInboxFile('big.txt', new Uint8Array(1024 * 1024 + 1).fill(97))
    expect(store.readInbox('big.txt', false)).toEqual({ ok: true, kind: 'other', size: 1024 * 1024 + 1 })
    expect(store.readInbox('nope', false)).toEqual({ ok: false, error: 'No such inbox item.' })
  })
})

describe('log', () => {
  it('appends one stamped line to this month and refuses empty and over-long text', () => {
    const { dir, store } = setup()
    expect(store.addLog('shipped\nthe report')).toEqual({ ok: true })
    expect(store.addLog('second')).toEqual({ ok: true })
    expect(readFileSync(join(dir, 'log', '2026-12.md'), 'utf8')).toBe('- 2026-12-22 14:05 shipped the report\n- 2026-12-22 14:05 second\n')
    expect(store.addLog('x'.repeat(501))).toEqual({ ok: false, error: 'A log line can be 500 characters at most.' })
    expect(store.addLog('')).toEqual({ ok: false, error: 'Say what happened.' })
    expect(store.log(10)).toEqual(['- 2026-12-22 14:05 second', '- 2026-12-22 14:05 shipped the report'])
  })

  // POSIX links: Windows needs rights to make one.
  it.skipIf(process.platform === 'win32')('refuses to append through a symlinked month file', () => {
    const { dir, store } = setup()
    store.addLog('first')
    const outside = join(dir, '..', 'outside.txt')
    writeFileSync(outside, 'keep me')
    const month = join(dir, 'log', '2026-12.md')
    rmSync(month)
    symlinkSync(outside, month)
    expect(store.addLog('second')).toEqual({ ok: false, error: 'The log cannot be written.' })
    expect(readFileSync(outside, 'utf8')).toBe('keep me')
  })
})

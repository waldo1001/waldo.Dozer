import { describe, expect, it } from 'vitest'
import { MAX_ATTACHMENTS, addDrafts, classifyDrop, removeDraft, toSendAttachments, type DraftAttachment } from '../src/renderer/src/chat/attachmentState'
import type { PickedFile } from '../src/shared/contracts'

const picked = (name: string, kind: PickedFile['kind'] = 'text', size = 100): PickedFile => ({ path: `/work/${name}`, name, kind, size })

describe('addDrafts', () => {
  it('adds picked files with increasing ids', () => {
    const result = addDrafts([], [picked('a.txt'), picked('b.png', 'image')])
    expect(result.items.map((i) => [i.id, i.name, i.kind, i.path])).toEqual([
      [1, 'a.txt', 'text', '/work/a.txt'],
      [2, 'b.png', 'image', '/work/b.png']
    ])
    expect(result.problems).toEqual([])
  })
  it('continues ids after the current items', () => {
    const first = addDrafts([], [picked('a.txt')]).items
    const second = addDrafts(first, [picked('b.txt')]).items
    expect(second.map((i) => i.id)).toEqual([1, 2])
  })
  it('skips a file that is already attached, without complaining', () => {
    const first = addDrafts([], [picked('a.txt')]).items
    const second = addDrafts(first, [picked('a.txt')])
    expect(second.items).toHaveLength(1)
    expect(second.problems).toEqual([])
  })
  it('stops at the maximum and says so once', () => {
    const many = Array.from({ length: MAX_ATTACHMENTS + 3 }, (_, i) => picked(`f${i}.txt`))
    const result = addDrafts([], many)
    expect(result.items).toHaveLength(MAX_ATTACHMENTS)
    expect(result.problems).toEqual([`At most ${MAX_ATTACHMENTS} files per message.`])
  })
})

describe('removeDraft', () => {
  it('removes by id and leaves the others', () => {
    const items = addDrafts([], [picked('a.txt'), picked('b.txt')]).items
    expect(removeDraft(items, 1).map((i) => i.name)).toEqual(['b.txt'])
    expect(removeDraft(items, 99)).toHaveLength(2)
  })
})

describe('toSendAttachments', () => {
  it('sends picked files as paths and dropped files as data URLs', () => {
    const items: DraftAttachment[] = [
      { id: 1, name: 'a.txt', size: 5, kind: 'text', path: '/work/a.txt' },
      { id: 2, name: 'b.png', size: 5, kind: 'image', dataUrl: 'data:image/png;base64,AAAA' }
    ]
    expect(toSendAttachments(items)).toEqual([
      { path: '/work/a.txt', name: 'a.txt', kind: 'text' },
      { dataUrl: 'data:image/png;base64,AAAA', name: 'b.png', kind: 'image' }
    ])
  })
})

describe('classifyDrop (a dropped file travels as a data URL, 5 MB)', () => {
  const head = (text: string): Uint8Array => new TextEncoder().encode(text)
  it('accepts an image, a pdf and a text file within 5 MB', () => {
    expect(classifyDrop({ name: 'a.png', size: 10 }, Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toEqual({ ok: true, kind: 'image' })
    expect(classifyDrop({ name: 'a.pdf', size: 10 }, head('%PDF-1.4'))).toEqual({ ok: true, kind: 'pdf' })
    expect(classifyDrop({ name: 'a.ts', size: 10 }, head('let a = 1'))).toEqual({ ok: true, kind: 'text' })
  })
  it('points to the paperclip for a type that needs a path, and for a big file', () => {
    const zip = classifyDrop({ name: 'a.zip', size: 10 }, Uint8Array.from([0x50, 0x4b, 0, 0]))
    expect(zip.ok).toBe(false)
    expect(!zip.ok && zip.reason).toBe('a.zip can only be attached with the paperclip, so Claude can read it from disk.')
    const big = classifyDrop({ name: 'a.png', size: 6 * 1024 * 1024 }, Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    expect(big.ok).toBe(false)
    expect(!big.ok && big.reason).toBe('a.png is larger than 5 MB. Attach it with the paperclip instead.')
  })
  it('rejects an empty file', () => {
    const empty = classifyDrop({ name: 'e.txt', size: 0 }, head(''))
    expect(!empty.ok && empty.reason).toBe('e.txt is empty.')
  })
})

describe('the chat shows the attached names', () => {
  it('reduceEvents keeps the files of a user message and leaves old messages without a files key', async () => {
    const { reduceEvents } = await import('../src/renderer/src/chat/model')
    const at = '2026-11-05T10:00:00.000Z'
    const files = [{ name: 'notes.md', kind: 'text' as const, size: 14, delivery: 'inline' as const }]
    const view = reduceEvents([
      { type: 'user_message', id: 'u1', text: 'see', attachments: [], files, at },
      { type: 'user_message', id: 'u2', text: 'old', attachments: [], at }
    ])
    expect(view.items[0]).toMatchObject({ kind: 'user', files })
    expect('files' in view.items[1]!).toBe(false)
  })
})

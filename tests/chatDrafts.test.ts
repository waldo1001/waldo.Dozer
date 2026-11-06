import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { EMPTY_DRAFT, createDraftStore, sendFailureText, submitDraft } from '../src/renderer/src/chat/drafts'

const picked = (path: string) => ({ name: path.split('/').pop() ?? path, size: 5, kind: 'text' as const, path })
const wrapped = (msg: string): Error => new Error(`Error invoking remote method 'sessions:send': Error: ${msg}`)

describe('draft store (slice 32)', () => {
  it('T1 setText stores the text and counts one draft', () => {
    const store = createDraftStore()
    store.setText('a', 'hi')
    expect(store.get('a').text).toBe('hi')
    expect(store.size()).toBe(1)
  })

  it('T2 a draft of one key never shows up under another', () => {
    const store = createDraftStore()
    const listener = vi.fn()
    store.subscribe('b', listener)
    store.setText('a', 'one')
    store.addAttachments('a', [picked('/x/a.txt')])
    expect(store.get('b')).toBe(EMPTY_DRAFT)
    expect(store.get('a').attachments).toHaveLength(1)
    expect(listener).not.toHaveBeenCalled()
  })

  it('T3 an emptied draft is removed', () => {
    const store = createDraftStore()
    store.setText('a', 'x')
    store.setText('a', '')
    expect(store.size()).toBe(0)
    expect(store.get('a')).toBe(EMPTY_DRAFT)
  })

  it('T4 text is kept exactly as typed', () => {
    const store = createDraftStore()
    store.setText('a', '  keep \n')
    expect(store.get('a').text).toBe('  keep \n')
  })

  it('T5 get is referentially stable until that key changes', () => {
    const store = createDraftStore()
    store.setText('a', 'x')
    const first = store.get('a')
    expect(store.get('a')).toBe(first)
    store.setText('a', 'xy')
    expect(store.get('a')).not.toBe(first)
  })

  it('T6 11 files keep 10 and report the limit; removeAttachment removes by id', () => {
    const store = createDraftStore()
    const problems = store.addAttachments('a', Array.from({ length: 11 }, (_, i) => picked(`/x/f${i}.txt`)))
    expect(store.get('a').attachments).toHaveLength(10)
    expect(problems).toContain('At most 10 files per message.')
    const id = store.get('a').attachments[3]!.id
    store.removeAttachment('a', id)
    expect(store.get('a').attachments).toHaveLength(9)
    expect(store.get('a').attachments.some((item) => item.id === id)).toBe(false)
  })

  it('T7 setSelection is ignored without an entry and does not notify with one', () => {
    const store = createDraftStore()
    store.setSelection('a', 1, 2)
    expect(store.size()).toBe(0)
    store.setText('a', 'hello')
    const listener = vi.fn()
    store.subscribe('a', listener)
    store.setSelection('a', 1, 2)
    expect(store.get('a').selection).toEqual({ start: 1, end: 2 })
    expect(listener).not.toHaveBeenCalled()
  })
})

describe('submitDraft (B4, B5)', () => {
  it('T8 sends the trimmed text and clears at once', async () => {
    const store = createDraftStore()
    store.setText('a', ' hi ')
    const spy = vi.fn().mockResolvedValue(undefined)
    const done = submitDraft(store, 'a', spy)
    expect(spy).toHaveBeenCalledWith('hi', [])
    expect(store.size()).toBe(0)
    await done
    expect(store.size()).toBe(0)
  })

  it('T9 an attachment-only draft sends an empty text and the file', async () => {
    const store = createDraftStore()
    store.addAttachments('a', [picked('/x/note.txt')])
    const spy = vi.fn()
    await submitDraft(store, 'a', spy)
    expect(spy).toHaveBeenCalledWith('', [{ path: '/x/note.txt', name: 'note.txt', kind: 'text' }])
  })

  it('T10 a rejected send restores text, attachments and the error', async () => {
    const store = createDraftStore()
    store.setText('a', ' orig ')
    store.addAttachments('a', [picked('/x/a.txt')])
    await submitDraft(store, 'a', () => Promise.reject(wrapped('nope')))
    const draft = store.get('a')
    expect(draft.text).toBe(' orig ')
    expect(draft.attachments).toHaveLength(1)
    expect(draft.sendError).toBe('Not sent: nope')
  })

  it('T11 a synchronous throw is handled the same and never escapes', async () => {
    const store = createDraftStore()
    store.setText('a', 'orig')
    const promise = submitDraft(store, 'a', () => {
      throw wrapped('nope')
    })
    await expect(promise).resolves.toBeUndefined()
    expect(store.get('a').text).toBe('orig')
    expect(store.get('a').sendError).toBe('Not sent: nope')
  })

  it('T12 typing after the send merges: sent first, blank line, then the new text', async () => {
    const store = createDraftStore()
    store.setText('a', 'sent')
    let reject!: (e: unknown) => void
    const done = submitDraft(store, 'a', () => new Promise<void>((_, r) => (reject = r)))
    store.setText('a', 'later')
    reject(wrapped('nope'))
    await done
    expect(store.get('a').text).toBe('sent\n\nlater')
  })

  it('T13 attaching after the send merges, deduping paths', async () => {
    const store = createDraftStore()
    store.addAttachments('a', [picked('/x/x.txt')])
    let reject!: (e: unknown) => void
    const done = submitDraft(store, 'a', () => new Promise<void>((_, r) => (reject = r)))
    store.addAttachments('a', [picked('/x/y.txt'), picked('/x/x.txt')])
    reject(wrapped('nope'))
    await done
    expect(store.get('a').attachments.map((item) => item.name)).toEqual(['x.txt', 'y.txt'])
  })

  it('T14 overflow on merge drops the newest and says so', async () => {
    const store = createDraftStore()
    store.addAttachments('a', Array.from({ length: 6 }, (_, i) => picked(`/x/s${i}.txt`)))
    let reject!: (e: unknown) => void
    const done = submitDraft(store, 'a', () => new Promise<void>((_, r) => (reject = r)))
    store.addAttachments('a', Array.from({ length: 6 }, (_, i) => picked(`/x/n${i}.txt`)))
    reject(wrapped('nope'))
    await done
    const draft = store.get('a')
    expect(draft.attachments).toHaveLength(10)
    expect(draft.sendError).toContain('Not sent: nope')
    expect(draft.sendError).toContain('At most 10 files per message.')
  })

  it('T15 the failure lands on its own key', async () => {
    const store = createDraftStore()
    store.setText('a', 'for a')
    let reject!: (e: unknown) => void
    const done = submitDraft(store, 'a', () => new Promise<void>((_, r) => (reject = r)))
    store.setText('b', 'other')
    reject(wrapped('nope'))
    await done
    expect(store.get('b').text).toBe('other')
    expect(store.get('b').sendError).toBeNull()
    expect(store.get('a').text).toBe('for a')
  })

  it('T16 the next edit clears the send error and keeps the text', async () => {
    const store = createDraftStore()
    store.setText('a', 'orig')
    await submitDraft(store, 'a', () => Promise.reject(new Error('nope')))
    store.setText('a', 'orig2')
    expect(store.get('a').sendError).toBeNull()
    expect(store.get('a').text).toBe('orig2')
    await submitDraft(store, 'a', () => Promise.reject(new Error('nope')))
    expect(store.get('a').sendError).toBe('Not sent: nope')
    store.addAttachments('a', [picked('/x/a.txt')])
    expect(store.get('a').sendError).toBeNull()
  })

  it('T16b an add that changes nothing (cancelled picker, duplicate path) keeps the send error', async () => {
    const store = createDraftStore()
    store.addAttachments('a', [picked('/x/a.txt')])
    await submitDraft(store, 'a', () => Promise.reject(new Error('nope')))
    store.addAttachments('a', [])
    expect(store.get('a').sendError).toBe('Not sent: nope')
    store.addAttachments('a', [picked('/x/a.txt')])
    expect(store.get('a').sendError).toBe('Not sent: nope')
    expect(store.get('a').attachments).toHaveLength(1)
  })

  it('T17 a send returning undefined restores nothing', async () => {
    const store = createDraftStore()
    store.setText('a', 'x')
    await submitDraft(store, 'a', () => undefined)
    expect(store.size()).toBe(0)
  })

  it('T18 sendFailureText', () => {
    expect(sendFailureText('str')).toBe('str')
    expect(sendFailureText(new Error('plain'))).toBe('plain')
    expect(sendFailureText(wrapped('nope'))).toBe('nope')
  })
})

describe('W1: nothing is written anywhere', () => {
  it('T19 the draft sources never touch browser storage', () => {
    for (const file of ['drafts.ts', 'useDraft.ts', 'useAttachments.ts', 'Composer.tsx']) {
      const source = readFileSync(join(__dirname, '../src/renderer/src/chat', file), 'utf8')
      expect(source, file).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie/)
    }
  })
})

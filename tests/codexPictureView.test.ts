import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ChatEvent } from '../src/shared/contracts'
import { PictureCard } from '../src/renderer/src/chat/codex/CodexPicture'
import {
  CAPTION_MAX,
  PICTURE_CACHE_SIZE,
  PICTURE_GONE,
  PICTURE_MAX_WIDTH,
  PictureCache,
  type PictureDeps,
  pictureActions,
  pictureDeps,
  boxSize,
  captionOf,
  loadPicture,
  pictureItem,
  sizeLine
} from '../src/renderer/src/chat/codex/pictureView'
import { reduceEvents } from '../src/renderer/src/chat/model'
import { MessageList } from '../src/renderer/src/chat/MessageList'
import { FIXTURE_DRAFT_KEY, draftStore } from '../src/renderer/src/chat/drafts'

const T = '2026-11-16T10:00:00.000Z'
const event = (over: Partial<Extract<ChatEvent, { type: 'codex_picture' }>> = {}): Extract<ChatEvent, { type: 'codex_picture' }> => ({
  type: 'codex_picture',
  itemId: 'item-1',
  bytes: 70,
  width: 16,
  height: 16,
  prompt: 'A fox',
  at: T,
  ...over
})

describe('pictureItem and the model', () => {
  it('maps the event to a picture item', () => {
    expect(pictureItem(event())).toEqual({ kind: 'picture', itemId: 'item-1', bytes: 70, width: 16, height: 16, prompt: 'A fox', at: T })
  })
  it('reduceEvents shows a codex_picture event as a picture item, in order', () => {
    const view = reduceEvents([{ type: 'notice', level: 'info', text: 'before', at: T }, event()])
    expect(view.items.map((i) => i.kind)).toEqual(['notice', 'picture'])
    expect(view.items[1]).toEqual(pictureItem(event()))
  })
})

describe('caption, size and box', () => {
  it('cuts the caption at 300 characters and keeps the full text for the tooltip', () => {
    const long = 'x'.repeat(500)
    const caption = captionOf(long)
    expect(caption?.text).toHaveLength(CAPTION_MAX)
    expect(CAPTION_MAX).toBe(300)
    expect(caption?.title).toBe(long)
    expect(captionOf('short')).toEqual({ text: 'short', title: 'short' })
    expect(captionOf(null)).toBeNull()
    expect(captionOf('   ')).toBeNull()
  })
  it('the size line reads "16 x 16, 70 B"', () => {
    expect(sizeLine(16, 16, 70)).toBe('16 x 16, 70 B')
    expect(sizeLine(null, null, 2048)).toBe('2.0 KB')
  })
  it('the loading box has the picture size scaled to at most 512 wide, else 512 x 512', () => {
    expect(PICTURE_MAX_WIDTH).toBe(512)
    expect(boxSize(16, 16)).toEqual({ width: 16, height: 16 })
    expect(boxSize(1024, 512)).toEqual({ width: 512, height: 256 })
    expect(boxSize(null, null)).toEqual({ width: 512, height: 512 })
  })
})

describe('the cache', () => {
  it('keeps 20 and drops the oldest', () => {
    const cache = new PictureCache()
    expect(PICTURE_CACHE_SIZE).toBe(20)
    for (let i = 0; i < 21; i++) cache.set(`k${i}`, { dataUrl: `d${i}`, bytes: i, width: 1, height: 1 })
    expect(cache.size).toBe(20)
    expect(cache.get('k0')).toBeUndefined()
    expect(cache.get('k1')?.dataUrl).toBe('d1')
    expect(cache.get('k20')?.dataUrl).toBe('d20')
  })
  it('loadPicture asks once per picture, also when asked twice at the same time, and remembers the answer', async () => {
    const cache = new PictureCache()
    const fetchPicture = vi.fn(async () => ({ dataUrl: 'data:image/png;base64,AA==', bytes: 70, width: 16, height: 16 }))
    const [a, b] = await Promise.all([loadPicture(cache, 's1:item-1', fetchPicture), loadPicture(cache, 's1:item-1', fetchPicture)])
    expect(a).toEqual(b)
    await loadPicture(cache, 's1:item-1', fetchPicture)
    expect(fetchPicture).toHaveBeenCalledTimes(1)
  })
  it('a failed load is not cached and gives the gone line', async () => {
    const cache = new PictureCache()
    const fetchPicture = vi.fn(async () => {
      throw new Error('Error invoking remote method: boom')
    })
    await expect(loadPicture(cache, 'k', fetchPicture)).rejects.toThrow()
    expect(cache.get('k')).toBeUndefined()
    await expect(loadPicture(cache, 'k', fetchPicture)).rejects.toThrow()
    expect(fetchPicture).toHaveBeenCalledTimes(2)
    expect(PICTURE_GONE).toBe('This picture is no longer available.')
  })
})

describe('the card (static render)', () => {
  const item = pictureItem(event({ prompt: 'A fox' }))
  const noop = (): void => undefined
  const card = (state: Parameters<typeof PictureCard>[0]['state'], extra: { note?: string | null } = {}): string =>
    renderToStaticMarkup(createElement(PictureCard, { item, state, note: extra.note ?? null, onOpen: noop, onReveal: noop, onSave: noop, onUse: noop }))

  it('with the data URL: an img, the caption, the size line and the three buttons', () => {
    const html = card({ kind: 'ready', dataUrl: 'data:image/png;base64,AA==' })
    expect(html).toContain('<img')
    expect(html).toContain('src="data:image/png;base64,AA=="')
    expect(html).toContain('A fox')
    expect(html).toContain('16 x 16, 70 B')
    for (const label of ['Reveal in Finder', 'Save as...', 'Use in next message']) expect(html).toContain(label)
  })
  it('while loading: a box and "Loading picture...", no img', () => {
    const html = card({ kind: 'loading' })
    expect(html).toContain('Loading picture...')
    expect(html).not.toContain('<img')
  })
  it('on error: the gone line', () => {
    expect(card({ kind: 'error' })).toContain('This picture is no longer available.')
  })
  it('shows a note under the buttons', () => {
    expect(card({ kind: 'ready', dataUrl: 'data:image/png;base64,AA==' }, { note: 'Added to the next message.' })).toContain('Added to the next message.')
  })
})

describe('the buttons call the bridge (no click on Reveal: the call is stubbed)', () => {
  const picked = { path: '/home/.codex/generated_images/t/fake-picture.png', name: 'fake-picture.png', size: 70, kind: 'image' as const }
  const deps = (over: Partial<PictureDeps> = {}): PictureDeps => ({
    revealPicture: vi.fn(async () => undefined),
    savePicture: vi.fn(async () => ({ saved: true, path: '/tmp/x.png' })),
    attachPicture: vi.fn(async () => picked),
    addAttachments: vi.fn(() => []),
    ...over
  })
  it('Reveal in Finder calls revealPicture with the session and the item, and says nothing', async () => {
    const d = deps()
    expect(await pictureActions('s1', 'item-1', d).reveal()).toBeNull()
    expect(d.revealPicture).toHaveBeenCalledWith('s1', 'item-1')
  })
  it('Save as says Saved, and nothing when the dialog was cancelled', async () => {
    expect(await pictureActions('s1', 'item-1', deps()).save()).toBe('Saved.')
    expect(await pictureActions('s1', 'item-1', deps({ savePicture: vi.fn(async () => ({ saved: false, path: null })) })).save()).toBeNull()
  })
  it('Use in next message adds the returned PickedFile to the draft of the session', async () => {
    const d = deps()
    expect(await pictureActions('s1', 'item-1', d).use()).toBe('Added to the next message.')
    expect(d.attachPicture).toHaveBeenCalledWith('s1', 'item-1')
    expect(d.addAttachments).toHaveBeenCalledWith('s1', [picked])
  })
  it('Use in next message really lands in the draft store as a path attachment', async () => {
    const key = 'draft-test-75b'
    const d = deps({ addAttachments: (k, incoming) => draftStore.addAttachments(k, incoming) })
    await pictureActions(key, 'item-1', d).use()
    expect(draftStore.get(key).attachments).toMatchObject([{ path: picked.path, name: 'fake-picture.png', kind: 'image' }])
    expect(await pictureActions(key, 'item-1', d).use()).toBe('Added to the next message.') // the same path twice is skipped quietly
    expect(draftStore.get(key).attachments).toHaveLength(1)
  })
  it('a problem from the draft or an error from main becomes the note, without the IPC wrapper', async () => {
    expect(await pictureActions('s1', 'i', deps({ addAttachments: () => ['At most 10 files per message.'] })).use()).toBe('At most 10 files per message.')
    const boom = vi.fn(async () => {
      throw new Error("Error invoking remote method 'sessions:attachPicture': Error: This picture is no longer available.")
    })
    expect(await pictureActions('s1', 'i', deps({ attachPicture: boom })).use()).toBe('This picture is no longer available.')
    expect(await pictureActions('s1', 'i', deps({ revealPicture: boom })).reveal()).toBe('This picture is no longer available.')
  })
})

describe('the bridge adapter', () => {
  it('works on a proxy whose methods are not own properties (a spread would lose them)', async () => {
    const calls: string[] = []
    const bridge = new Proxy({} as Record<string, unknown>, {
      get: (_t, name) => async (...args: unknown[]) => {
        calls.push(`${String(name)}:${args.join(',')}`)
        return name === 'savePicture' ? { saved: true, path: '/x' } : name === 'attachPicture' ? { path: '/p.png', name: 'p.png', size: 1, kind: 'image' } : undefined
      }
    })
    const deps = pictureDeps(() => bridge as never, () => [])
    expect(await pictureActions('s1', 'i1', deps).reveal()).toBeNull()
    expect(await pictureActions('s1', 'i1', deps).save()).toBe('Saved.')
    expect(await pictureActions('s1', 'i1', deps).use()).toBe('Added to the next message.')
    expect(calls).toEqual(['revealPicture:s1,i1', 'savePicture:s1,i1', 'attachPicture:s1,i1'])
  })
})

describe('MessageList', () => {
  const view = reduceEvents([event()])
  it('shows a picture card; without a live session (replay) it says the picture is gone', () => {
    const html = renderToStaticMarkup(createElement(MessageList, { view, readOnly: true, onAnswer: () => undefined }))
    expect(html).toContain('codex-picture')
    expect(html).toContain('This picture is no longer available.')
    expect(html).toContain('A fox')
  })
  it('the fixture key counts as no live session', () => {
    const html = renderToStaticMarkup(createElement(MessageList, { view, readOnly: false, sessionId: FIXTURE_DRAFT_KEY, onAnswer: () => undefined }))
    expect(html).toContain('This picture is no longer available.')
    expect(html).not.toContain('Loading picture...')
  })
  it('with a live session id it starts loading', () => {
    const html = renderToStaticMarkup(createElement(MessageList, { view, readOnly: false, sessionId: 's1', onAnswer: () => undefined }))
    expect(html).toContain('Loading picture...')
  })
})

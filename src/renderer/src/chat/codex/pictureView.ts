import type { ChatEvent, PickedFile } from '../../../../shared/contracts'
import { formatBytes } from '../format'
import type { NewDraft } from '../attachmentState'
import type { ChatItem } from '../model'
import type { RemoteStatus } from '../../../../shared/remote'
import { offTitle } from '../../remote/remoteModel'

/** Slice 75b: a picture Codex made, as data. Pure, so the texts, the cache and the loading are testable without a DOM or the bridge. */

export type PictureItem = Extract<ChatItem, { kind: 'picture' }>
export interface PictureData {
  dataUrl: string
  bytes: number
  width: number | null
  height: number | null
}

/** B4.2 (P6): the picture is shown at most 512 px wide. */
export const PICTURE_MAX_WIDTH = 512
/** B4.3: the caption is cut to 300 characters; the tooltip keeps the full text. */
export const CAPTION_MAX = 300
/** B4.2 (P5): the window keeps the last 20 data URLs. */
export const PICTURE_CACHE_SIZE = 20
/** B2.1 / B4.2: the line when the file is gone. */
export const PICTURE_GONE = 'This picture is no longer available.'

/** B4.1: the `codex_picture` event as a chat item. */
export function pictureItem(event: Extract<ChatEvent, { type: 'codex_picture' }>): PictureItem {
  return { kind: 'picture', itemId: event.itemId, bytes: event.bytes, width: event.width, height: event.height, prompt: event.prompt, at: event.at }
}

/** B4.3: the muted caption line (cut, ending in `…`) and the full text for the tooltip; null when there is no prompt. */
export function captionOf(prompt: string | null): { text: string; title: string } | null {
  if (prompt === null || prompt.trim() === '') return null
  const text = prompt.length > CAPTION_MAX ? `${prompt.slice(0, CAPTION_MAX - 1)}…` : prompt
  return { text, title: prompt }
}

/** B4.3: `<width> x <height>, <size>`; only the size when the dimensions are unknown. */
export function sizeLine(width: number | null, height: number | null, bytes: number): string {
  return width !== null && height !== null ? `${width} x ${height}, ${formatBytes(bytes)}` : formatBytes(bytes)
}

/** B4.2: the box shown while loading: the picture's size scaled to at most 512 wide, or 512 x 512 when the size is unknown. */
export function boxSize(width: number | null, height: number | null): { width: number; height: number } {
  if (width === null || height === null || width <= 0 || height <= 0) return { width: PICTURE_MAX_WIDTH, height: PICTURE_MAX_WIDTH }
  if (width <= PICTURE_MAX_WIDTH) return { width, height }
  return { width: PICTURE_MAX_WIDTH, height: Math.max(1, Math.round((height * PICTURE_MAX_WIDTH) / width)) }
}

/** A small first-in-first-out cache: the oldest entry goes when the 21st arrives. */
export class PictureCache {
  private readonly entries = new Map<string, PictureData>()
  private readonly pending = new Map<string, Promise<PictureData>>()

  constructor(private readonly max: number = PICTURE_CACHE_SIZE) {}

  get size(): number {
    return this.entries.size
  }

  get(key: string): PictureData | undefined {
    return this.entries.get(key)
  }

  set(key: string, value: PictureData): void {
    this.entries.delete(key)
    this.entries.set(key, value)
    while (this.entries.size > this.max) {
      const oldest = this.entries.keys().next()
      if (oldest.done) break
      this.entries.delete(oldest.value)
    }
  }

  /** @internal used by `loadPicture` */
  inFlight(key: string, start: () => Promise<PictureData>): Promise<PictureData> {
    const running = this.pending.get(key)
    if (running) return running
    const promise = start().finally(() => this.pending.delete(key))
    this.pending.set(key, promise)
    return promise
  }
}

/** The one cache of the window. */
export const pictureCache = new PictureCache()

/** B4.2: asks once per picture (also when two cards ask together); a failure is not remembered, so a later view tries again. */
export function loadPicture(cache: PictureCache, key: string, fetchPicture: () => Promise<PictureData>): Promise<PictureData> {
  const hit = cache.get(key)
  if (hit) return Promise.resolve(hit)
  return cache.inFlight(key, async () => {
    const data = await fetchPicture()
    cache.set(key, data)
    return data
  })
}

/** What the three buttons need of the bridge and of the draft store (injected, so a test calls them without a window). */
export interface PictureDeps {
  revealPicture(id: string, itemId: string): Promise<void>
  savePicture(id: string, itemId: string): Promise<{ saved: boolean; path: string | null }>
  attachPicture(id: string, itemId: string): Promise<PickedFile>
  addAttachments(draftKey: string, incoming: NewDraft[]): string[]
}

/** The text of an IPC error without the `Error invoking remote method '...': Error:` wrapper. */
export function errorText(caught: unknown): string {
  const text = caught instanceof Error ? caught.message : String(caught)
  return text.replace(/^Error invoking remote method '[^']*': (Error: )?/, '')
}

/**
 * B3: each action resolves to the note shown under the buttons (null: nothing to say) and never rejects. "Use in next message" (B3.3, P4) adds the
 * returned file to the draft of the session (its key is the session id) the way the paperclip's pick does.
 */
export function pictureActions(sessionId: string, itemId: string, deps: PictureDeps): { reveal(): Promise<string | null>; save(): Promise<string | null>; use(): Promise<string | null> } {
  const guard = async (run: () => Promise<string | null>): Promise<string | null> => {
    try {
      return await run()
    } catch (caught) {
      return errorText(caught)
    }
  }
  return {
    reveal: () => guard(async () => (await deps.revealPicture(sessionId, itemId), null)),
    save: () => guard(async () => ((await deps.savePicture(sessionId, itemId)).saved ? 'Saved.' : null)),
    use: () =>
      guard(async () => {
        const picked = await deps.attachPicture(sessionId, itemId)
        const problems = deps.addAttachments(sessionId, [picked])
        return problems.length > 0 ? problems.join(' ') : 'Added to the next message.'
      })
  }
}

/**
 * The deps from the bridge's `sessions` group. Calls the methods one by one: the bridge object is a proxy whose methods are not own
 * properties, so a spread (`{ ...sessions }`) gives an empty object (found in the 75b smoke).
 */
export function pictureDeps(sessions: () => Pick<PictureDeps, 'revealPicture' | 'savePicture' | 'attachPicture'>, addAttachments: PictureDeps['addAttachments']): PictureDeps {
  return {
    revealPicture: (id, itemId) => sessions().revealPicture(id, itemId),
    savePicture: (id, itemId) => sessions().savePicture(id, itemId),
    attachPicture: (id, itemId) => sessions().attachPicture(id, itemId),
    addAttachments
  }
}

/**
 * Slice 122e (B5.4, P22): while the window shows a host, Reveal in Finder and Use in next message are disabled with this text (the file is
 * on the host's disk; `attachPicture` grants a path there). Save as... stays: it goes through the variant that fetches the bytes.
 */
export function pictureOffTitles(status: RemoteStatus | null): { reveal: string | null; use: string | null; save: null } {
  const off = offTitle(status)
  return { reveal: off, use: off, save: null }
}

import { addDrafts, removeDraft, toSendAttachments, type DraftAttachment, type NewDraft } from './attachmentState'
import type { SendAttachment } from '../../../shared/contracts'

/**
 * Slice 32 (decisions 120-132): what a chat's composer holds, kept per session id in renderer memory so it survives
 * navigating away and back. Memory only (W1): nothing here touches disk, the database, IPC or browser storage.
 * Pure: no `react`, no `api`, so the rules are testable without a DOM.
 */

export interface Draft {
  text: string
  attachments: DraftAttachment[]
  selection: { start: number; end: number } | null
  sendError: string | null
}

export const EMPTY_DRAFT: Draft = Object.freeze({ text: '', attachments: Object.freeze([]) as unknown as DraftAttachment[], selection: null, sendError: null })
/** The fixture route has no session; session ids are UUIDs, so this cannot collide. */
export const FIXTURE_DRAFT_KEY = 'fixture'

export interface DraftStore {
  /** Referentially stable until that key changes (required by useSyncExternalStore). */
  get(key: string): Draft
  subscribe(key: string, listener: () => void): () => void
  /** Clears sendError. */
  setText(key: string, text: string): void
  /** No notification; ignored when the key has no entry. */
  setSelection(key: string, start: number, end: number): void
  /** Through addDrafts; clears sendError; returns its problems. */
  addAttachments(key: string, incoming: NewDraft[]): string[]
  /** Clears sendError. */
  removeAttachment(key: string, id: number): void
  /** Empties the attachments only, keeping the text. */
  clearAttachments(key: string): void
  /** Returns the draft and removes the entry (B4). */
  take(key: string): Draft
  /** B5. */
  restoreFailed(key: string, sent: Draft, reason: string): void
  /** Entries in the map (tests). */
  size(): number
  /** Slice 122d (P17): any entry whose text, trimmed, is not empty. The host switch asks before it reloads the window. */
  hasText(): boolean
}

function isEmpty(draft: Draft): boolean {
  return draft.text === '' && draft.attachments.length === 0 && draft.sendError === null
}

export function createDraftStore(): DraftStore {
  const entries = new Map<string, Draft>()
  const listeners = new Map<string, Set<() => void>>()

  const notify = (key: string): void => {
    for (const listener of [...(listeners.get(key) ?? [])]) listener()
  }
  const current = (key: string): Draft => entries.get(key) ?? EMPTY_DRAFT
  /** Stores `next` (or removes the entry when it holds nothing) and notifies. */
  const write = (key: string, next: Draft): void => {
    if (isEmpty(next)) entries.delete(key)
    else entries.set(key, next)
    notify(key)
  }

  return {
    get: (key) => current(key),
    subscribe(key, listener) {
      let set = listeners.get(key)
      if (!set) {
        set = new Set()
        listeners.set(key, set)
      }
      set.add(listener)
      return () => {
        set.delete(listener)
        if (set.size === 0 && listeners.get(key) === set) listeners.delete(key)
      }
    },
    setText(key, text) {
      write(key, { ...current(key), text, sendError: null })
    },
    setSelection(key, start, end) {
      const existing = entries.get(key)
      if (!existing) return
      entries.set(key, { ...existing, selection: { start, end } })
    },
    addAttachments(key, incoming) {
      const existing = current(key)
      const result = addDrafts(existing.attachments, incoming)
      // Decision 132: only an edit clears the send error; a cancelled picker or a duplicate path changes nothing.
      if (result.items.length !== existing.attachments.length) write(key, { ...existing, attachments: result.items, sendError: null })
      return result.problems
    },
    removeAttachment(key, id) {
      const existing = current(key)
      write(key, { ...existing, attachments: removeDraft(existing.attachments, id), sendError: null })
    },
    clearAttachments(key) {
      const existing = entries.get(key)
      if (!existing || existing.attachments.length === 0) return
      write(key, { ...existing, attachments: [] })
    },
    take(key) {
      const existing = current(key)
      if (entries.delete(key)) notify(key)
      return existing
    },
    restoreFailed(key, sent, reason) {
      const now = current(key)
      const problems: string[] = []
      let text = sent.text
      let attachments = sent.attachments
      let selection = sent.selection
      if (!isEmpty({ ...now, sendError: null })) {
        text = now.text === '' ? sent.text : `${sent.text}\n\n${now.text}`
        const merged = addDrafts(sent.attachments, now.attachments.map(({ id: _id, ...rest }) => rest))
        attachments = merged.items
        problems.push(...merged.problems)
        selection = null
      }
      write(key, { text, attachments, selection, sendError: [`Not sent: ${reason}`, ...problems].join(' ') })
    },
    size: () => entries.size,
    hasText: () => [...entries.values()].some((draft) => draft.text.trim() !== '')
  }
}

export const draftStore: DraftStore = createDraftStore()

/** B5: the text of a failure, without Electron's IPC wrapper. */
export function sendFailureText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

export type SendFn = (text: string, attachments: SendAttachment[]) => void | Promise<void>

/**
 * B4 and B5: take, send, restore on failure. Synchronous up to and including the onSend call; the restore runs later,
 * in a promise reaction, also for a synchronous throw. The returned promise settles after that reaction and never rejects.
 */
export function submitDraft(store: DraftStore, key: string, onSend: SendFn): Promise<void> {
  const sent = store.take(key)
  return new Promise<void>((resolve) => resolve(onSend(sent.text.trim(), toSendAttachments(sent.attachments)))).catch((e: unknown) =>
    store.restoreFailed(key, sent, sendFailureText(e))
  )
}

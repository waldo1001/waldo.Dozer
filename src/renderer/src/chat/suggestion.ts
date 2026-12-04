import type { SessionStatus, WaitingKind } from '../../../shared/contracts'

/**
 * Slice 150b (decisions 1655-1667): the pure rules of the prompt suggestion in the composer. No react, no api.
 * The dropped ids live in window memory only (P11): nothing on disk, in IPC or in browser storage; a reload forgets them.
 */

/** The message field's maximum height in px; the grey suggestion may fill it. */
export const FIELD_MAX = 220

export interface Suggestion {
  id: string
  text: string
}

export interface DismissStore {
  /** The id of the suggestion dropped with Esc for this session key, or null. */
  dropped(key: string): string | null
  /** Replaces the entry of the key and notifies its listeners. */
  drop(key: string, id: string): void
  subscribe(key: string, listener: () => void): () => void
}

export function createDismissStore(): DismissStore {
  const ids = new Map<string, string>()
  const listeners = new Map<string, Set<() => void>>()
  return {
    dropped: (key) => ids.get(key) ?? null,
    drop(key, id) {
      ids.set(key, id)
      for (const listener of [...(listeners.get(key) ?? [])]) listener()
    },
    subscribe(key, listener) {
      let set = listeners.get(key)
      if (!set) {
        set = new Set()
        listeners.set(key, set)
      }
      set.add(listener)
      return () => {
        set.delete(listener)
      }
    }
  }
}

/** The window's store: one dropped suggestion id per session key. */
export const suggestionDismissals: DismissStore = createDismissStore()

/** The suggestion the empty field shows, or null (rule 16). Attached files and focus do not matter (P6). */
export function shownSuggestion(o: { suggestion: Suggestion | null; text: string; waitingKind: WaitingKind | null; status: SessionStatus; droppedId: string | null }): Suggestion | null {
  if (o.suggestion === null) return null
  if (o.text !== '') return null
  if (o.waitingKind !== null) return null
  if (o.status === 'working') return null
  if (o.droppedId === o.suggestion.id) return null
  return o.suggestion
}

/** The VoiceOver description of the field while a suggestion shows (P9). */
export function suggestionDescription(text: string): string {
  return `Suggestion: ${text}. Press Tab to use it.`
}

/** The height of the field: its own text, or the grey suggestion when that is taller, at most FIELD_MAX. */
export function fieldHeight(scroll: number, ghost: number): number {
  return Math.min(Math.max(scroll, ghost), FIELD_MAX)
}

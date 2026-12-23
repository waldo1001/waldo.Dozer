import type { InboxItem, OperatorMemory } from '../../../shared/contracts'
import { FILED_SHOWN, LOG_LOADED, LOG_SHOWN, NOTES_CAP, linksOf, loadedNotes } from '../../../shared/operatorMemory'
import { ensureDirs } from './fsutil'
import { addInboxFile, addInboxText, fileInboxItem, filedItems, inboxPath, readInbox, waiting, type InboxContent } from './inbox'
import { addLog, readLog } from './log'
import { listNotes, listRemoved, noteOfTitle, readNote, removeNote, restoreNote, saveNote, type NoteInfo, type SaveInput } from './notes'
import type { MemoryCtx, Res } from './types'

export type { NoteInfo, SaveInput } from './notes'

/** What the prompt of B3 is built from. */
export interface MemorySnapshot {
  notes: { title: string; file: string; text: string; loaded: boolean }[]
  log: string[]
  inbox: string[]
}

/** Slice 211 (B1, B2): the functions of one operator's memory folder. The user's calls (B4) and the operator's tools (B5) share them. */
export interface MemoryStore {
  readonly dir: string
  saveNote(input: SaveInput): Res<{ file: string; title: string; version: string }>
  readNote(file: string): Res<{ title: string; text: string; version: string }>
  noteOfTitle(title: string): NoteInfo | undefined
  notes(): NoteInfo[]
  removeNote(file: string): Res
  restoreNote(removedFile: string): Res<{ file: string; title: string }>
  removed(): OperatorMemory['removed']
  addLog(text: string): Res
  log(limit: number): string[]
  addInboxText(text: string): Res<{ name: string }>
  addInboxFile(name: string, bytes: Uint8Array): Res<{ name: string }>
  fileInboxItem(name: string): Res<{ name: string }>
  inbox(): InboxItem[]
  filed(limit?: number): { items: InboxItem[]; count: number }
  /** B4.4: a preview. */
  readInbox(name: string, done: boolean): Res<InboxContent>
  /** B5.2: for the operator, text up to 200,000 characters. */
  readInboxForOperator(name: string): Res<InboxContent>
  inboxPath(name: string): string
  /** `cap`: the characters of notes loaded whole; default `NOTES_CAP` (slice 214a: `NOTES_CAP_SMALL` on Codex and Copilot). */
  snapshot(cap?: number): MemorySnapshot
  memory(cap?: number): OperatorMemory
}

export const PREVIEW_MAX_BYTES = 1024 * 1024
export const OPERATOR_READ_MAX_CHARS = 200_000

export function createMemoryStore(dir: string, now: () => Date): MemoryStore {
  const ctx: MemoryCtx = { dir, now }
  return {
    dir,
    saveNote: (input) => saveNote(ctx, input),
    readNote: (file) => readNote(ctx, file),
    noteOfTitle: (title) => noteOfTitle(ctx, title),
    notes: () => listNotes(ctx),
    removeNote: (file) => removeNote(ctx, file),
    restoreNote: (file) => restoreNote(ctx, file),
    removed: () => listRemoved(ctx),
    addLog: (text) => addLog(ctx, text),
    log: (limit) => readLog(ctx, limit),
    addInboxText: (text) => addInboxText(ctx, text),
    addInboxFile: (name, bytes) => addInboxFile(ctx, name, bytes),
    fileInboxItem: (name) => fileInboxItem(ctx, name),
    inbox: () => waiting(ctx),
    filed: (limit = FILED_SHOWN) => filedItems(ctx, limit),
    readInbox: (name, done) => readInbox(ctx, name, done, PREVIEW_MAX_BYTES),
    readInboxForOperator: (name) => readInbox(ctx, name, false, Number.MAX_SAFE_INTEGER, OPERATOR_READ_MAX_CHARS),
    inboxPath: (name) => inboxPath(ctx, name, false),
    snapshot(cap = NOTES_CAP) {
      const notes = listNotes(ctx)
      const loaded = loadedNotes(notes, cap)
      return {
        notes: notes.map((n) => ({ title: n.title, file: n.file, text: n.text, loaded: loaded.has(n.file) })),
        log: readLog(ctx, LOG_LOADED),
        inbox: waiting(ctx).map((i) => i.name)
      }
    },
    memory(cap = NOTES_CAP) {
      ensureDirs(ctx)
      const notes = listNotes(ctx)
      const files = new Set(notes.map((n) => n.file))
      const loaded = loadedNotes(notes, cap)
      const filed = filedItems(ctx, FILED_SHOWN)
      return {
        notes: notes.map((n) => ({ file: n.file, title: n.title, chars: n.chars, changedAt: n.changedAt.toISOString(), loaded: loaded.has(n.file), links: linksOf(n.text, files).filter((f) => f !== n.file) })),
        removed: listRemoved(ctx),
        notesChars: notes.reduce((sum, n) => sum + n.chars, 0),
        cap,
        log: readLog(ctx, LOG_SHOWN),
        inbox: waiting(ctx),
        filed: filed.items,
        filedCount: filed.count
      }
    }
  }
}

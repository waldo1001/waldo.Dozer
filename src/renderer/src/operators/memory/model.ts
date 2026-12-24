import { INBOX_FILE_MAX, NOTE_MAX, NOTE_TITLE_MAX } from '../../../../shared/operatorMemory'
import type { InboxItem, MemoryNote, MemoryResult, Operator, OperatorMemory } from '../../../../shared/contracts'
import type { PathRef } from '../../../../shared/chatPaths'

/** Slice 211b (B7): the pure rules of the Memory tab; the components only wire them. */

export const MEMORY_PARTS = ['notes', 'log', 'inbox'] as const
export type MemoryPart = (typeof MEMORY_PARTS)[number]
export const PART_LABELS: Record<MemoryPart, string> = {
  notes: 'Notes',
  log: 'Log',
  inbox: 'Inbox'
}

/** B7.5: the folder a note's links are resolved against. It is not a real folder: `noteFileOfRef` maps a click back to a file name. */
export const NOTES_VIRTUAL_DIR = '/notes'

/** B7.2: a record without the flag keeps memory when Dozer keeps its folder. */
export function keepsMemory(operator: Pick<Operator, 'homeKind' | 'keepMemory'>): boolean {
  return operator.keepMemory ?? operator.homeKind === 'dozer'
}

/** B7.5: the line over the notes: every note counts, loaded or not (the part that does not fit shows as `not loaded`). */
export function counterText(memory: OperatorMemory): string {
  return `Notes: ${memory.notesChars.toLocaleString('en-US')} of ${memory.cap.toLocaleString('en-US')} characters in every conversation`
}

/** B7.5: newest changed first, then by file name. Main sends this order already; the view does not rely on it. */
export function notesNewestFirst(notes: readonly MemoryNote[]): MemoryNote[] {
  return [...notes].sort((a, b) => (a.changedAt === b.changedAt ? (a.file < b.file ? -1 : a.file > b.file ? 1 : 0) : a.changedAt < b.changedAt ? 1 : -1))
}

/** B7.5: the `not loaded` pill. */
export function isNotLoaded(note: Pick<MemoryNote, 'loaded'>): boolean {
  return !note.loaded
}

/** B2.1 as main counts it (code points, case-insensitive): checked before a new note or a rename is sent, so the text is the same. `exceptFile` is the note being renamed. */
export function problemWithNewTitle(title: string, notes: readonly Pick<MemoryNote, 'file' | 'title'>[], exceptFile?: string): string | null {
  const trimmed = title.trim()
  if (trimmed === '') return 'Give the note a title.'
  if ([...trimmed].length > NOTE_TITLE_MAX) return `Titles can be ${NOTE_TITLE_MAX} characters at most.`
  const lower = trimmed.toLowerCase()
  if (notes.some((n) => n.file !== exceptFile && n.title.toLowerCase() === lower)) return `Another note is already called ${trimmed}.`
  return null
}

/** Slice 219b (B4.4): what Save of a `New note` sends: main refuses it when a note with this title appeared meanwhile. */
export function newNoteRequest(title: string, draft: string): { title: string; text: string; createOnly: true } {
  return { title, text: draft, createOnly: true }
}

/** Slice 219b (B5): what a Rename does with its answer: a note that changed meanwhile is read again, any other refusal only shows. */
export function afterRenameResult(result: MemoryResult<object>): 'reread' | 'error' | 'done' {
  if (result.ok) return 'done'
  return 'reason' in result ? 'reread' : 'error'
}

/** B2.2. */
export function problemWithNoteText(text: string): string | null {
  return text.length > NOTE_MAX ? 'A note can be 20,000 characters at most.' : null
}

/** B7.7: refused in the renderer before any call. */
export function problemWithInboxFile(size: number): string | null {
  return size > INBOX_FILE_MAX ? 'A file can be 5 MB at most.' : null
}

export interface DroppedFile {
  name: string
  size: number
  arrayBuffer(): Promise<ArrayBuffer>
}

/** B7.7: reads a dropped file and sends it by value. Returns the text to show, or null when it was added. A file over 5 MB is not read and not sent. */
export async function sendDroppedFile(file: DroppedFile, send: (file: { name: string; data: Uint8Array }) => Promise<MemoryResult<{ name: string }>>): Promise<string | null> {
  const tooBig = problemWithInboxFile(file.size)
  if (tooBig !== null) return tooBig
  const result = await send({
    name: file.name,
    data: new Uint8Array(await file.arrayBuffer())
  })
  return resultError(result)
}

/** The text of a refusal, `This note changed on disk.` for a conflict, null for success. */
export function resultError(result: MemoryResult<object>): string | null {
  if (result.ok) return null
  return 'error' in result ? result.error : 'This note changed on disk.'
}

/** B7.5: the note a clicked link names: only a bare file name inside `NOTES_VIRTUAL_DIR`. */
export function noteFileOfRef(ref: PathRef): string | null {
  const prefix = `${NOTES_VIRTUAL_DIR}/`
  if (!ref.path.startsWith(prefix)) return null
  const rest = ref.path.slice(prefix.length)
  return rest === '' || rest.includes('/') ? null : rest
}

/** `12 bytes`, `1.5 KB`, `3.0 MB`. */
export function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} ${bytes === 1 ? 'byte' : 'bytes'}`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

const two = (n: number): string => String(n).padStart(2, '0')

/** `YYYY-MM-DD HH:mm` in local time; the input as it came if it is not a date. */
export function whenText(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`
}

/** The inbox rows as the view lists them: oldest first, as main sends them. */
export function inboxLabel(item: InboxItem): string {
  return `${sizeText(item.size)}, ${whenText(item.addedAt)}`
}

import { LIMITS, detectKind, planDelivery } from '../../../shared/attachmentKinds'
import type { AttachmentKind, FileAttachment } from '../../../shared/contracts'

/**
 * Decision 79: the draft attachments of the composer. A picked file carries its `path` (main reads it); a dropped file
 * carries a `dataUrl` (the sandboxed renderer has no path), 5 MB at most. Pure helpers, the hook only holds the state.
 */

export const MAX_ATTACHMENTS = 10
/** A dropped file travels as a data URL over IPC (decision 47's route, kept for drops). */
export const MAX_DROP_BYTES = 5 * 1024 * 1024

export interface DraftAttachment {
  id: number
  name: string
  size: number
  kind: AttachmentKind
  path?: string
  dataUrl?: string
}

export type NewDraft = Omit<DraftAttachment, 'id'>

/** Adds files to the draft list: a path already attached is skipped quietly, the maximum is reported once. */
export function addDrafts(current: DraftAttachment[], incoming: NewDraft[]): { items: DraftAttachment[]; problems: string[] } {
  const items = [...current]
  const problems: string[] = []
  let nextId = current.reduce((max, item) => Math.max(max, item.id), 0) + 1
  for (const draft of incoming) {
    if (draft.path !== undefined && items.some((item) => item.path === draft.path)) continue
    if (items.length >= MAX_ATTACHMENTS) {
      problems.push(`At most ${MAX_ATTACHMENTS} files per message.`)
      break
    }
    items.push({ ...draft, id: nextId++ })
  }
  return { items, problems }
}

export function removeDraft(items: DraftAttachment[], id: number): DraftAttachment[] {
  return items.filter((item) => item.id !== id)
}

/** What `sessions.send` receives: picked files by path, dropped files as data URLs. */
export function toSendAttachments(items: DraftAttachment[]): FileAttachment[] {
  return items.map((item) => (item.path !== undefined ? { path: item.path, name: item.name, kind: item.kind } : { dataUrl: item.dataUrl ?? '', name: item.name, kind: item.kind }))
}

/** How each draft will reach Claude, as the chips and notes show it (the same plan main follows). */
export function deliveryOf(items: DraftAttachment[]): Array<'inline' | 'path'> {
  return planDelivery(items)
}

export type DropCheck = { ok: true; kind: AttachmentKind } | { ok: false; reason: string }

/** Can this dropped file be sent as a data URL? Otherwise the paperclip is the way (it gives main a path). */
export function classifyDrop(file: { name: string; size: number }, head: Uint8Array): DropCheck {
  if (file.size === 0) return { ok: false, reason: `${file.name} is empty.` }
  const kind = detectKind(file.name, head)
  if (kind === 'other') return { ok: false, reason: `${file.name} can only be attached with the paperclip, so Claude can read it from disk.` }
  const limit = kind === 'text' ? LIMITS.textBytes : MAX_DROP_BYTES
  if (file.size > limit) return { ok: false, reason: `${file.name} is larger than ${kind === 'text' ? '200 KB' : '5 MB'}. Attach it with the paperclip instead.` }
  return { ok: true, kind }
}

import { useCallback, useMemo, useState } from 'react'
import { deliveryNotes } from '../../../shared/attachmentKinds'
import { api } from '../lib/api'
import { classifyDrop, deliveryOf, type DraftAttachment, type NewDraft } from './attachmentState'
import { draftStore } from './drafts'
import { useDraft } from './useDraft'

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the file'))
    reader.readAsDataURL(file)
  })
}

/** Slice 122e (B5.2): a file the host's window picked by value, as the `File` that `addFiles` takes (the same rules as a drop). */
export function fileFromDataUrl(name: string, dataUrl: string): File {
  const binary = atob(dataUrl.slice(dataUrl.indexOf(',') + 1))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return new File([bytes], name)
}

export interface AttachmentsApi {
  items: DraftAttachment[]
  /** How each item will reach Claude, same order as `items`. */
  delivery: Array<'inline' | 'path'>
  /** Calm notes about files that go as a path, and about files that could not be added. */
  notes: string[]
  error: string | null
  /** Files dropped on the pane or pasted (data URLs). */
  addFiles: (files: FileList | File[]) => Promise<void>
  /** The native picker (decision 79): several files, sent by path. */
  pick: () => Promise<void>
  remove: (id: number) => void
  clear: () => void
}

/**
 * Decision 79 (supersedes 47): files come from the paperclip (native picker, by path) or from drag-and-drop and paste
 * (data URL, 5 MB). The list lives in the draft store (slice 32), the notes and error here; the rules are in `attachmentState`.
 */
export function useAttachments(draftKey: string): AttachmentsApi {
  // Slice 32: the list lives in the draft store under the chat's key, so it survives navigation; the callbacks close
  // over `draftKey` and never read "the current session", so a pick in flight lands on the chat it started from.
  const items = useDraft(draftKey).attachments
  const [problems, setProblems] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)

  const commit = useCallback(
    (incoming: NewDraft[], extraProblems: string[]) => {
      setProblems([...extraProblems, ...draftStore.addAttachments(draftKey, incoming)])
    },
    [draftKey]
  )

  const addFiles = useCallback(
    async (files: FileList | File[]) => {
      const incoming: NewDraft[] = []
      const rejected: string[] = []
      let failed: string | null = null
      for (const file of Array.from(files)) {
        try {
          const head = new Uint8Array(await file.slice(0, 4096).arrayBuffer())
          const check = classifyDrop(file, head)
          if (!check.ok) {
            rejected.push(check.reason)
            continue
          }
          incoming.push({ name: file.name, size: file.size, kind: check.kind, dataUrl: await readAsDataUrl(file) })
        } catch {
          failed = `${file.name} could not be read.`
        }
      }
      setError(failed)
      commit(incoming, rejected)
    },
    [commit]
  )

  const pick = useCallback(async () => {
    try {
      // Slice 122e (B5.2): while the window shows a host a picked path means nothing there, so the files travel as bytes through the drop route.
      if ((await api.remote.status()).showsHost) {
        const picked = await api.sessions.pickFilesByValue()
        setError(null)
        await addFiles(picked.files.map((file) => fileFromDataUrl(file.name, file.dataUrl)))
        if (picked.tooLarge.length > 0) setProblems((now) => [...now, ...picked.tooLarge.map((name) => `${name} is larger than 5 MB.`)])
        return
      }
      const picked = await api.sessions.pickFiles()
      setError(null)
      commit(picked, [])
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    }
  }, [commit, addFiles])

  const remove = useCallback(
    (id: number) => {
      draftStore.removeAttachment(draftKey, id)
      setProblems([])
      setError(null)
    },
    [draftKey]
  )

  const clear = useCallback(() => {
    draftStore.clearAttachments(draftKey)
    setProblems([])
    setError(null)
  }, [draftKey])

  const delivery = useMemo(() => deliveryOf(items), [items])
  const notes = useMemo(() => [...problems, ...deliveryNotes(items, delivery)], [problems, items, delivery])
  return { items, delivery, notes, error, addFiles, pick, remove, clear }
}

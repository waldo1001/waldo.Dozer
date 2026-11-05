import { useCallback, useRef, useState } from 'react'
import { validateAttachment } from './attachments'

export interface DraftAttachment {
  id: number
  name: string
  size: number
  dataUrl: string
}

export const MAX_ATTACHMENTS = 10

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the file'))
    reader.readAsDataURL(file)
  })
}

/**
 * Decision 47: attachments come from drag-and-drop (or paste) only, are read as data URLs and stay under 5 MB each.
 * The session manager receives them as `attachments: string[]` of data URLs.
 */
export function useAttachments(): {
  items: DraftAttachment[]
  error: string | null
  addFiles: (files: FileList | File[]) => Promise<void>
  remove: (id: number) => void
  clear: () => void
} {
  const [items, setItems] = useState<DraftAttachment[]>([])
  const [error, setError] = useState<string | null>(null)
  const nextId = useRef(1)
  const count = useRef(0)

  const addFiles = useCallback(async (files: FileList | File[]) => {
    const problems: string[] = []
    const added: DraftAttachment[] = []
    for (const file of Array.from(files)) {
      const check = validateAttachment(file)
      if (!check.ok) {
        problems.push(check.reason)
        continue
      }
      if (count.current + added.length >= MAX_ATTACHMENTS) {
        problems.push(`At most ${MAX_ATTACHMENTS} attachments per message.`)
        break
      }
      try {
        added.push({ id: nextId.current++, name: file.name, size: file.size, dataUrl: await readAsDataUrl(file) })
      } catch {
        problems.push(`${file.name} could not be read.`)
      }
    }
    count.current += added.length
    setItems((current) => [...current, ...added])
    setError(problems.length > 0 ? problems.join(' ') : null)
  }, [])

  const remove = useCallback((id: number) => {
    count.current = Math.max(0, count.current - 1)
    setItems((current) => current.filter((item) => item.id !== id))
    setError(null)
  }, [])

  const clear = useCallback(() => {
    count.current = 0
    setItems([])
    setError(null)
  }, [])

  return { items, error, addFiles, remove, clear }
}

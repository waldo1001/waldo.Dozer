/** Decision 47 (superseded by 79, kept for old data-URL attachments and the legacy validator): 5 MB each. */
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024

export type AttachmentCheck = { ok: true } | { ok: false; reason: string }

export function validateAttachment(file: { name: string; size: number }): AttachmentCheck {
  if (file.size === 0) return { ok: false, reason: `${file.name} is empty.` }
  if (file.size > MAX_ATTACHMENT_BYTES) return { ok: false, reason: `${file.name} is larger than 5 MB.` }
  return { ok: true }
}

export interface AttachmentInfo {
  mediaType: string
  label: string
  bytes: number
}

const LABELS: Record<string, string> = {
  'image/png': 'PNG image',
  'image/jpeg': 'JPEG image',
  'image/gif': 'GIF image',
  'image/webp': 'WebP image',
  'application/pdf': 'PDF document',
  'text/plain': 'Text file',
  'text/markdown': 'Markdown file',
  'application/json': 'JSON file'
}

/** Describes a data URL for the chip shown in a message. Never decodes the payload. */
export function describeAttachment(dataUrl: string): AttachmentInfo {
  const match = /^data:([^;,]*)((?:;[^;,]*)*),(.*)$/s.exec(dataUrl)
  if (!match) return { mediaType: '', label: 'File', bytes: 0 }
  const mediaType = (match[1] ?? '').toLowerCase()
  const base64 = (match[2] ?? '').includes(';base64')
  const payload = match[3] ?? ''
  const padding = payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0
  const bytes = base64 ? Math.floor((payload.length * 3) / 4) - padding : payload.length
  const label = LABELS[mediaType] ?? (mediaType.startsWith('image/') ? 'Image' : mediaType.startsWith('text/') ? 'Text file' : 'File')
  return { mediaType, label, bytes }
}

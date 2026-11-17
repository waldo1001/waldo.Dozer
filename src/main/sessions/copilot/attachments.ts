import { open, readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { LIMITS, detectKind, imageMediaType } from '../../../shared/attachmentKinds'
import type { AttachmentKind, AttachmentNote, FileAttachment, SendAttachment } from '../../../shared/contracts'
import { checkPath } from '../attachments'

/**
 * Slice 74b, B11.2 (P6): what a Copilot turn sends. In a session a file with a path goes as a native file attachment (Copilot reads it itself); a
 * dropped file without a path goes as data when it is a picture or a text within the inline limit, else it is refused. In a chat (decision 941,
 * the Codex chat rule) a text file within the inline limit is inlined into the prompt and a picture goes as data, with or without a path; any other
 * file refuses the send. A picture for a model that does not read pictures refuses the whole send. Everything is checked here, before anything is
 * sent or changed.
 */
export const NO_PICTURES = 'This model does not read pictures.'
export const COPILOT_CHAT_FILES_ONLY = 'A Copilot chat takes images and text files only.'
const HEAD_BYTES = 4096

async function readHead(path: string): Promise<Buffer> {
  const handle = await open(path, 'r')
  try {
    const buffer = Buffer.alloc(HEAD_BYTES)
    const { bytesRead } = await handle.read(buffer, 0, HEAD_BYTES, 0)
    return buffer.subarray(0, bytesRead)
  } finally {
    await handle.close()
  }
}

function decodeDataUrl(url: string): { bytes: Buffer; mime: string } | null {
  const match = /^data:([^,;]*)((?:;[^,;]*)*),(.*)$/s.exec(url)
  if (!match) return null
  const base64 = /;base64$/i.test(match[2]!)
  return { bytes: base64 ? Buffer.from(match[3]!, 'base64') : Buffer.from(decodeURIComponent(match[3]!), 'utf8'), mime: match[1]! }
}

/** The text of a file inlined into a chat prompt, the way `buildUserMessage` and the Codex chat inline it. */
const inlined = (name: string, bytes: Buffer): string => `\n\n--- ${name} ---\n${bytes.toString('utf8').replace(/^\uFEFF/, '')}`

const cleanName = (name: string): string => (basename(name).replace(/[\r\n]+/g, ' ').trim() || 'file').slice(0, 200)

export interface CopilotSend {
  prompt: string
  /** The `attachments` of `session.send`: `{ type: 'file', path }` and `{ type: 'blob', data, mimeType }`. */
  attachments: unknown[]
  /** For the chips on the message: what each file became. */
  files: AttachmentNote[]
}

/**
 * The prompt, the attachments and the notes of one message. Throws, before anything is sent, for a file that cannot be read, for a dropped file
 * without a path that is neither a picture nor a small text (in a chat: for every file that is neither), and for a picture when the model does
 * not read pictures.
 */
export async function buildCopilotSendWithNotes(text: string, attachments: SendAttachment[], options: { chat: boolean; vision: boolean }): Promise<CopilotSend> {
  let body = text
  const sent: unknown[] = []
  const files: AttachmentNote[] = []
  for (const attachment of attachments) {
    if (typeof attachment === 'string') continue // the old data-URL form is not a file Copilot can read
    const file: FileAttachment = attachment
    let name: string
    let kind: AttachmentKind
    let size: number
    if (file.path !== undefined) {
      const check = await checkPath(file.path)
      if (!check.ok) throw new Error(check.reason)
      name = basename(file.path)
      size = check.size
      try {
        kind = detectKind(name, await readHead(file.path))
      } catch {
        throw new Error(`${name} could not be read.`)
      }
      if (kind === 'image' && !options.vision) throw new Error(NO_PICTURES)
      if (!options.chat) {
        sent.push({ type: 'file', path: file.path })
        files.push({ name, kind, size, delivery: 'path' })
        continue
      }
      // A chat (decision 941): a picture goes as data, a text file is inlined, anything else is refused.
      let bytes: Buffer
      if (kind === 'image' && size <= LIMITS.imageBytes) {
        try {
          bytes = await readFile(file.path)
        } catch {
          throw new Error(`${name} could not be read.`)
        }
        sent.push({ type: 'blob', data: bytes.toString('base64'), mimeType: imageMediaType(bytes.subarray(0, HEAD_BYTES)) ?? 'image/png' })
      } else if (kind === 'text' && size <= LIMITS.textBytes) {
        try {
          bytes = await readFile(file.path)
        } catch {
          throw new Error(`${name} could not be read.`)
        }
        body += inlined(name, bytes)
      } else {
        throw new Error(COPILOT_CHAT_FILES_ONLY)
      }
      files.push({ name, kind, size, delivery: 'inline' })
      continue
    }
    name = cleanName(file.name)
    const decoded = file.dataUrl === undefined ? null : decodeDataUrl(file.dataUrl)
    if (!decoded) throw new Error(`${name} could not be read.`)
    size = decoded.bytes.length
    kind = detectKind(name, decoded.bytes.subarray(0, HEAD_BYTES))
    if (kind === 'image' && !options.vision) throw new Error(NO_PICTURES)
    const fits = kind === 'image' ? size <= LIMITS.imageBytes : kind === 'text' && size <= LIMITS.textBytes
    if (!fits) throw new Error(options.chat ? COPILOT_CHAT_FILES_ONLY : `${name} has no path on disk; save it first and attach the file.`)
    if (kind === 'text' && options.chat) {
      body += inlined(name, decoded.bytes)
    } else {
      const mimeType = kind === 'image' ? (imageMediaType(decoded.bytes.subarray(0, HEAD_BYTES)) ?? decoded.mime) : 'text/plain'
      sent.push({ type: 'blob', data: decoded.bytes.toString('base64'), mimeType })
    }
    files.push({ name, kind, size, delivery: 'inline' })
  }
  return { prompt: body, attachments: sent, files }
}

export async function buildCopilotSend(text: string, attachments: SendAttachment[], options: { chat: boolean; vision: boolean }): Promise<{ prompt: string; attachments: unknown[] }> {
  const { prompt, attachments: sent } = await buildCopilotSendWithNotes(text, attachments, options)
  return { prompt, attachments: sent }
}

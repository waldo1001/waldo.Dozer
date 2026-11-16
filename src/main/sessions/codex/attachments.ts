import { open, readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { LIMITS, detectKind } from '../../../shared/attachmentKinds'
import type { AttachmentKind, AttachmentNote, FileAttachment, SendAttachment } from '../../../shared/contracts'
import { checkPath } from '../attachments'
import type { UserInput } from './translate'

/**
 * Slice 68b, B7.3 (P11): the input of a Codex turn. A picture goes in as `localImage` (Codex reads the file), a text file is inlined into
 * the text the way `buildUserMessage` inlines it, any other file is named by its path (a session) or refused (a chat has no file tools).
 * Codex has no document input (probe S-14).
 */
export const CODEX_CHAT_FILES_ONLY = 'A Codex chat takes images and text files only.'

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

function decodeDataUrl(url: string): Buffer | null {
  const match = /^data:[^,]*?(;base64)?,(.*)$/s.exec(url)
  if (!match) return null
  return match[1] ? Buffer.from(match[2]!, 'base64') : Buffer.from(decodeURIComponent(match[2]!), 'utf8')
}

const cleanName = (name: string): string => (basename(name).replace(/[\r\n]+/g, ' ').trim() || 'file').slice(0, 200)

export interface CodexInput {
  input: UserInput[]
  /** For the chips on the message: what each file became. */
  files: AttachmentNote[]
}

/**
 * The input and the notes of one message. Throws, before anything is sent, for a file that cannot be read, for a picture or file without a
 * path on disk (a dropped one: Codex reads files by path), and in a chat for every file that is not a picture or an inlined text file.
 */
export async function buildCodexInputWithNotes(text: string, attachments: SendAttachment[], options: { chat: boolean }): Promise<CodexInput> {
  let body = text
  const images: string[] = []
  const files: AttachmentNote[] = []
  for (const attachment of attachments) {
    if (typeof attachment === 'string') continue // the old data-URL form is not a file Codex can read
    const file: FileAttachment = attachment
    let name: string
    let kind: AttachmentKind
    let size: number
    let bytes: Buffer | null = null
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
    } else {
      name = cleanName(file.name)
      bytes = file.dataUrl === undefined ? null : decodeDataUrl(file.dataUrl)
      if (!bytes) throw new Error(`${name} could not be read.`)
      size = bytes.length
      kind = detectKind(name, bytes.subarray(0, HEAD_BYTES))
      if (kind !== 'text' || size > LIMITS.textBytes) {
        if (options.chat && kind !== 'image') throw new Error(CODEX_CHAT_FILES_ONLY)
        throw new Error(`${name} has no path on disk; add it with the file picker.`)
      }
    }
    if (kind === 'image' && file.path !== undefined) {
      images.push(file.path)
      files.push({ name, kind, size, delivery: 'inline' })
      continue
    }
    if (kind === 'text' && size <= LIMITS.textBytes) {
      let content: Buffer
      try {
        content = bytes ?? (await readFile(file.path!))
      } catch {
        throw new Error(`${name} could not be read.`)
      }
      body += `\n\n--- ${name} ---\n${content.toString('utf8').replace(/^﻿/, '')}`
      files.push({ name, kind, size, delivery: 'inline' })
      continue
    }
    if (options.chat) throw new Error(CODEX_CHAT_FILES_ONLY)
    body += `\n\nAttached file: ${file.path}`
    files.push({ name, kind, size, delivery: 'path' })
  }
  return { input: [{ type: 'text', text: body, text_elements: [] }, ...images.map((path): UserInput => ({ type: 'localImage', path }))], files }
}

export async function buildCodexInput(text: string, attachments: SendAttachment[], options: { chat: boolean }): Promise<UserInput[]> {
  return (await buildCodexInputWithNotes(text, attachments, options)).input
}

import { open, readFile, stat } from 'node:fs/promises'
import { basename, isAbsolute } from 'node:path'
import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { LIMITS, detectKind, imageMediaType, isPdfBytes, planDelivery } from '../../shared/attachmentKinds'
import type { AttachmentKind, AttachmentNote, FileAttachment, PickedFile, SendAttachment } from '../../shared/contracts'
import { attachmentBlocks, makeUserMessage } from './input'

/**
 * Decision 79: turns the attachments of one message into SDK content. Main decides everything itself: a picked file is
 * read here by its path (the renderer's `kind` and `size` are hints and are ignored), a dropped file arrives as a
 * data URL. Only paths granted by the picker reach this module (validate.ts), and every path is checked again here.
 */

type Content = SDKUserMessage['message']['content']
type Block = Exclude<Content, string>[number]

const HEAD_BYTES = 4096

export type PathCheck = { ok: true; size: number } | { ok: false; reason: string }

/** The path must be absolute, exist, and be a regular file (a symlink to a regular file is fine, one to a folder is not). */
export async function checkPath(path: string): Promise<PathCheck> {
  const name = isAbsolute(path) ? basename(path) : path
  if (!isAbsolute(path)) return { ok: false, reason: `${name} must be an absolute path.` }
  if (/[\r\n]/.test(path)) return { ok: false, reason: `${name.replace(/[\r\n]+/g, ' ')} has a line break in its path.` }
  try {
    const info = await stat(path) // follows symlinks
    if (info.isDirectory()) return { ok: false, reason: `${name} is a folder, not a file.` }
    if (!info.isFile()) return { ok: false, reason: `${name} is not a regular file.` }
    return { ok: true, size: info.size }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    return { ok: false, reason: code === 'ENOENT' || code === 'ENOTDIR' ? `${name} was not found.` : `${name} could not be read.` }
  }
}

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

/** What the picker returns for a path: name, size and the kind by extension and a sniff of the first bytes. */
export async function inspectPath(path: string): Promise<{ ok: true; file: PickedFile } | { ok: false; reason: string }> {
  const check = await checkPath(path)
  if (!check.ok) return check
  try {
    return { ok: true, file: { path, name: basename(path), size: check.size, kind: detectKind(basename(path), await readHead(path)) } }
  } catch {
    return { ok: false, reason: `${basename(path)} could not be read.` }
  }
}

/** The text of the message with one `Attached file: <path>` line per file that goes in as a path. */
export function pathFallbackText(text: string, paths: string[]): string {
  if (paths.length === 0) return text
  const lines = paths.map((path) => `Attached file: ${path}`).join('\n')
  return text === '' ? lines : `${text}\n\n${lines}`
}

const cleanName = (name: string): string => (basename(name).replace(/[\r\n]+/g, ' ').trim() || 'file').slice(0, 200)

function decodeDataUrl(url: string): Buffer | null {
  const match = /^data:[^,]*?(;base64)?,(.*)$/s.exec(url)
  if (!match) return null
  return match[1] ? Buffer.from(match[2]!, 'base64') : Buffer.from(decodeURIComponent(match[2]!), 'utf8')
}

interface Entry {
  name: string
  kind: AttachmentKind
  size: number
  /** Set for a picked file. A dropped file has `bytes` instead and no path. */
  path?: string
  bytes?: Buffer
}

type Item = { legacy: string } | { entry: Entry }

export interface BuiltMessage {
  message: SDKUserMessage
  /** Names and delivery of the picked and dropped files, for the chat. Empty for old data-URL strings. */
  files: AttachmentNote[]
  /** The old data-URL strings, kept in the chat log as before. */
  legacy: string[]
  /** One calm sentence per file that could not be attached; the message goes without it. */
  skipped: string[]
}

async function entryOf(attachment: FileAttachment, skipped: string[]): Promise<Entry | null> {
  if (attachment.path !== undefined) {
    const check = await checkPath(attachment.path)
    if (!check.ok) {
      skipped.push(check.reason)
      return null
    }
    const name = basename(attachment.path)
    try {
      return { path: attachment.path, name, size: check.size, kind: detectKind(name, await readHead(attachment.path)) }
    } catch {
      skipped.push(`${name} could not be read.`)
      return null
    }
  }
  const name = cleanName(attachment.name)
  const bytes = attachment.dataUrl === undefined ? null : decodeDataUrl(attachment.dataUrl)
  if (!bytes) {
    skipped.push(`${name} could not be read.`)
    return null
  }
  return { name, size: bytes.length, bytes, kind: detectKind(name, bytes.subarray(0, HEAD_BYTES)) }
}

/**
 * Builds the user message: the text (with path lines for what goes by path) first, then one block per inline file.
 * Without attachments the content stays a plain string. A file that cannot be attached is skipped and reported.
 */
export interface BuildOptions {
  /**
   * Slice 45, B7 (P8): a chat has no file tools, so a file that would go by path is left out with a notice instead of an `Attached file:`
   * line. When nothing is left of the message the call throws, and the renderer restores the draft (decision 124).
   */
  inlineOnly?: boolean
}

/** B7: the reason shown (as `Not attached: <name> <this>`) for a file a chat cannot take. */
export const NOT_IN_CHAT = "can't go into a chat: too large or not a supported type."

export async function buildUserMessage(sessionId: string, text: string, attachments: SendAttachment[] = [], options: BuildOptions = {}): Promise<BuiltMessage> {
  const skipped: string[] = []
  const items: Item[] = []
  for (const attachment of attachments) {
    if (typeof attachment === 'string') {
      items.push({ legacy: attachment })
      continue
    }
    const entry = await entryOf(attachment, skipped)
    if (entry) items.push({ entry })
  }

  const entries = items.flatMap((item) => ('entry' in item ? [item.entry] : []))
  const plan = planDelivery(entries)
  const blocks: Block[] = []
  const paths: string[] = []
  const files: AttachmentNote[] = []
  let index = 0
  for (const item of items) {
    if ('legacy' in item) {
      blocks.push(...(attachmentBlocks([item.legacy]) as unknown as Block[]))
      continue
    }
    const entry = item.entry
    let delivery = plan[index++]!
    let block: Block | null = null
    if (delivery === 'inline') {
      block = await inlineBlock(entry)
      if (block === null) delivery = 'path' // unreadable now, or the bytes are not what the name said
    }
    if (block) blocks.push(block)
    else if (options.inlineOnly) {
      skipped.push(`${entry.name} ${NOT_IN_CHAT}`)
      continue
    } else if (entry.path !== undefined) paths.push(entry.path)
    else {
      skipped.push(`${entry.name} has no path on disk and cannot be sent inline.`)
      continue
    }
    files.push({ name: entry.name, kind: entry.kind, size: entry.size, delivery })
  }

  const legacy = items.flatMap((item) => ('legacy' in item ? [item.legacy] : []))
  if (options.inlineOnly && attachments.length > 0 && text.trim() === '' && blocks.length === 0) throw new Error('None of these files can go into a chat: too large or not a supported type.')
  const fullText = pathFallbackText(text, paths)
  const content: Content = blocks.length === 0 && paths.length === 0 ? fullText : [...(fullText === '' ? [] : [{ type: 'text' as const, text: fullText }]), ...blocks]
  return { message: makeUserMessage(sessionId, content), files, legacy, skipped }
}

async function inlineBlock(entry: Entry): Promise<Block | null> {
  let bytes: Buffer
  try {
    bytes = entry.bytes ?? (await readFile(entry.path!))
  } catch {
    return null
  }
  if (entry.kind === 'image') {
    const mediaType = imageMediaType(bytes)
    if (!mediaType || bytes.length > LIMITS.imageBytes) return null
    return { type: 'image', source: { type: 'base64', media_type: mediaType, data: bytes.toString('base64') } }
  }
  if (entry.kind === 'pdf') {
    if (!isPdfBytes(bytes) || bytes.length > LIMITS.pdfBytes) return null
    return { type: 'document', title: entry.name, source: { type: 'base64', media_type: 'application/pdf', data: bytes.toString('base64') } }
  }
  if (entry.kind === 'text') {
    if (bytes.length > LIMITS.textBytes) return null
    return { type: 'text', text: `File: ${entry.name}\n\n${bytes.toString('utf8').replace(/^﻿/, '')}` }
  }
  return null
}

import { existsSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { InboxItem } from '../../../shared/contracts'
import { INBOX_FILE_MAX, INBOX_MAX, NOTE_MAX, stampOf } from '../../../shared/operatorMemory'
import { ensureDirs, freeName, isPlainFile, isSafeName } from './fsutil'
import { SUB, fail, type MemoryCtx, type Res } from './types'

/** Slice 211 (B1.5, B2.7, B2.8): the inbox. `inbox/<name>` waits, `inbox/done/<name>` is filed. */
const NAME_MAX = 200
const FULL = 'The inbox is full. Let the operator file what is waiting first.'
const noSuch = fail('No such inbox item.')

function itemsIn(dir: string): InboxItem[] {
  if (!existsSync(dir)) return []
  const out: InboxItem[] = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (name.startsWith('.') && name.endsWith('.tmp')) continue
    if (!isPlainFile(path)) continue
    const st = statSync(path)
    out.push({ name, size: st.size, addedAt: st.mtime.toISOString() })
  }
  return out
}

const byAge = (a: InboxItem, b: InboxItem): number => (a.addedAt < b.addedAt ? -1 : a.addedAt > b.addedAt ? 1 : a.name < b.name ? -1 : a.name > b.name ? 1 : 0)

/** The waiting items, oldest first. */
export function waiting(ctx: MemoryCtx): InboxItem[] {
  ensureDirs(ctx)
  return itemsIn(join(ctx.dir, SUB.inbox)).sort(byAge)
}

/** The newest `limit` filed items, newest first, and how many are filed in all. */
export function filedItems(ctx: MemoryCtx, limit: number): { items: InboxItem[]; count: number } {
  ensureDirs(ctx)
  const all = itemsIn(join(ctx.dir, SUB.done)).sort(byAge).reverse()
  return { items: all.slice(0, limit), count: all.length }
}

function store(ctx: MemoryCtx, name: string, data: string | Uint8Array): Res<{ name: string }> {
  const dir = join(ctx.dir, SUB.inbox)
  if (waiting(ctx).length >= INBOX_MAX) return fail(FULL)
  const free = freeName(name, (candidate) => existsSync(join(dir, candidate)))
  writeFileSync(join(dir, free), data, { mode: 0o600, flag: 'wx' })
  return { ok: true, name: free }
}

/** B2.7: a text item `note-<YYYYMMDD-HHmmss>.md`. */
export function addInboxText(ctx: MemoryCtx, text: unknown): Res<{ name: string }> {
  ensureDirs(ctx)
  if (typeof text !== 'string' || text.trim() === '') return fail('Type something first.')
  if (text.length > NOTE_MAX) return fail('Text can be 20,000 characters at most.')
  return store(ctx, `note-${stampOf(ctx.now())}.md`, text)
}

/** B1.5: every character outside `A-Za-z0-9._ -` becomes `_`; a name of dots only, or an empty one, becomes `file`; cut to 200 keeping the extension. */
export function inboxNameOf(raw: string): string {
  let name = raw.replace(/[^A-Za-z0-9._ -]/g, '_')
  if (/^\.*$/.test(name)) name = 'file'
  if (name.length > NAME_MAX) {
    const dot = name.lastIndexOf('.')
    const ext = dot > 0 && name.length - dot <= 20 ? name.slice(dot) : ''
    name = `${name.slice(0, NAME_MAX - ext.length)}${ext}`
  }
  return name
}

/** B2.7: a dropped file, copied by value. */
export function addInboxFile(ctx: MemoryCtx, name: unknown, bytes: unknown): Res<{ name: string }> {
  ensureDirs(ctx)
  if (typeof name !== 'string' || !ArrayBuffer.isView(bytes)) return fail('Give a file with a name.')
  if (bytes.byteLength > INBOX_FILE_MAX) return fail('A file can be 5 MB at most.')
  return store(ctx, inboxNameOf(name), new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength))
}

/** B2.8: moves `inbox/<name>` to `inbox/done/<name>`, with a suffix on a clash. */
export function fileInboxItem(ctx: MemoryCtx, name: unknown): Res<{ name: string }> {
  ensureDirs(ctx)
  if (!isSafeName(name) || !isPlainFile(join(ctx.dir, SUB.inbox, name))) return noSuch
  const doneDir = join(ctx.dir, SUB.done)
  const target = freeName(name, (candidate) => existsSync(join(doneDir, candidate)))
  renameSync(join(ctx.dir, SUB.inbox, name), join(doneDir, target))
  return { ok: true, name }
}

export function inboxPath(ctx: MemoryCtx, name: string, done: boolean): string {
  return join(ctx.dir, done ? SUB.done : SUB.inbox, name)
}

export type InboxContent = { kind: 'text'; text: string } | { kind: 'other'; size: number }

/** UTF-8 text of at most `maxBytes` bytes and `maxChars` characters, without a NUL byte: `text`; anything else `other` with its size. */
export function readInbox(ctx: MemoryCtx, name: unknown, done: boolean, maxBytes: number, maxChars: number = maxBytes): Res<InboxContent> {
  ensureDirs(ctx)
  if (!isSafeName(name)) return noSuch
  const path = inboxPath(ctx, name, done)
  if (!isPlainFile(path)) return noSuch
  const size = statSync(path).size
  if (size > maxBytes) return { ok: true, kind: 'other', size }
  const bytes = readFileSync(path)
  if (bytes.includes(0)) return { ok: true, kind: 'other', size }
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return text.length > maxChars ? { ok: true, kind: 'other', size } : { ok: true, kind: 'text', text }
  } catch {
    return { ok: true, kind: 'other', size }
  }
}

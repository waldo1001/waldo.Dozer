import { existsSync, readdirSync, readFileSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { RemovedNote } from '../../../shared/contracts'
import { NOTE_MAX, NOTE_TITLE_MAX, fileOfTitle, linkTarget, stampOf, titleOfNote } from '../../../shared/operatorMemory'
import { ensureDirs, freeName, isPlainFile, isSafeName, versionOf, writeAtomic } from './fsutil'
import { SUB, fail, type MemoryCtx, type Res } from './types'

/** Slice 211 (B1.3, B2.1 to B2.5): notes. `text` is what follows the `# <title>` line and the blank line after it. */
export interface NoteInfo {
  file: string
  title: string
  text: string
  chars: number
  changedAt: Date
  version: string
}

const HEADING = /^# (.*)$/

/** Splits a note file into its title and text. A file without a `# <title>` first line has its file name as title and all of it as text. */
export function parseNote(file: string, raw: string): { title: string; text: string } {
  const nl = raw.indexOf('\n')
  const first = (nl < 0 ? raw : raw.slice(0, nl)).replace(/\r$/, '')
  const heading = HEADING.exec(first)?.[1]?.trim()
  if (!heading) return { title: titleOfNote(file, raw), text: raw }
  let rest = nl < 0 ? '' : raw.slice(nl + 1)
  if (rest.startsWith('\r\n')) rest = rest.slice(2)
  else if (rest.startsWith('\n')) rest = rest.slice(1)
  return { title: heading, text: rest }
}

const renderNote = (title: string, text: string): string => `# ${title}\n\n${text}`

function readInfo(dir: string, file: string): NoteInfo | undefined {
  const path = join(dir, file)
  if (!isPlainFile(path)) return undefined
  const { title, text } = parseNote(file, readFileSync(path, 'utf8'))
  return { file, title, text, chars: text.length, changedAt: statSync(path).mtime, version: versionOf(path) }
}

/** Every name in a folder, whatever it is: a link or a folder called `<x>.md` is as taken as a note (a rename never replaces it). */
function namesIn(dir: string): Set<string> {
  return new Set(existsSync(dir) ? readdirSync(dir) : [])
}

function infosIn(dir: string): NoteInfo[] {
  if (!existsSync(dir)) return []
  const out: NoteInfo[] = []
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.md') || file.startsWith('.')) continue
    const info = readInfo(dir, file)
    if (info) out.push(info)
  }
  return out
}

/** B3.2: every note, most recently changed first (mtime, then file name). */
export function listNotes(ctx: MemoryCtx): NoteInfo[] {
  ensureDirs(ctx)
  return infosIn(join(ctx.dir, SUB.notes)).sort((a, b) => b.changedAt.getTime() - a.changedAt.getTime() || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0))
}

export function noteOfTitle(ctx: MemoryCtx, title: string): NoteInfo | undefined {
  const wanted = title.trim()
  const notes = listNotes(ctx)
  return notes.find((n) => n.title === wanted) ?? notes.find((n) => n.title.toLowerCase() === wanted.toLowerCase())
}

const noSuch = fail('No such note.')

export function readNote(ctx: MemoryCtx, file: unknown): Res<{ title: string; text: string; version: string }> {
  ensureDirs(ctx)
  if (!isSafeName(file) || !file.endsWith('.md')) return noSuch
  const info = readInfo(join(ctx.dir, SUB.notes), file)
  return info ? { ok: true, title: info.title, text: info.text, version: info.version } : noSuch
}

/** B2.1 and B2.2. */
function checkTitleAndText(titleRaw: unknown, text: unknown): { ok: true; title: string; text: string } | { ok: false; error: string } {
  const title = typeof titleRaw === 'string' ? titleRaw.trim() : ''
  if (title === '') return fail('Give the note a title.')
  if ([...title].length > NOTE_TITLE_MAX) return fail(`Titles can be ${NOTE_TITLE_MAX} characters at most.`)
  if (typeof text !== 'string') return fail('A note needs text.')
  if (text.length > NOTE_MAX) return fail('A note can be 20,000 characters at most.')
  return { ok: true, title, text }
}

/** `[text](target "title")` in three groups, so a replacement touches the target only: (`[text](`)(target)(rest up to `)`). */
const LINK = /(\[[^\]]*\]\(\s*)([^)\s]+)((?:\s+"[^"]*")?\s*\))/g

/** B2.4: in every other note, a link target equal to `oldFile` becomes `newFile` (a leading `./` and a `#fragment` stay). */
function repointLinks(dir: string, skip: string, oldFile: string, newFile: string): void {
  for (const note of infosIn(dir)) {
    if (note.file === skip) continue
    const raw = readFileSync(join(dir, note.file), 'utf8')
    const next = raw.replace(LINK, (whole, open: string, target: string, close: string) => {
      if (linkTarget(target) !== oldFile) return whole
      const fragment = target.includes('#') ? target.slice(target.indexOf('#')) : ''
      return `${open}${target.startsWith('./') ? './' : ''}${newFile}${fragment}${close}`
    })
    if (next !== raw) writeAtomic(join(dir, note.file), next)
  }
}

export interface SaveInput {
  title: string
  text: string
  file?: string
  base?: { version: string; overwrite?: boolean }
  /** Slice 219b (B4): without `file`, a title that exists (in any case) is refused instead of replaced. */
  createOnly?: boolean
}

/** B2.3: creates the note, or replaces the text of the note with this title; with `file` replaces that note's text and renames it when the title differs. */
export function saveNote(ctx: MemoryCtx, input: SaveInput): Res<{ file: string; title: string; version: string }> {
  ensureDirs(ctx)
  const checked = checkTitleAndText(input.title, input.text)
  if (!checked.ok) return checked
  const { title, text } = checked
  const dir = join(ctx.dir, SUB.notes)
  const notes = infosIn(dir)
  if (input.createOnly === true && input.file === undefined && notes.some((n) => n.title.toLowerCase() === title.toLowerCase())) return fail(`Another note is already called ${title}.`)
  let target: NoteInfo | undefined
  if (input.file !== undefined) {
    if (!isSafeName(input.file)) return noSuch
    target = notes.find((n) => n.file === input.file)
    if (!target) return noSuch
  } else {
    target = notes.find((n) => n.title === title)
  }
  const other = notes.find((n) => n.file !== target?.file && n.title.toLowerCase() === title.toLowerCase())
  if (other) return fail(`Another note is already called ${title}.`)
  if (target && input.base && input.base.overwrite !== true && input.base.version !== target.version) return { ok: false, reason: 'changed' }
  if (!target) {
    const file = fileOfTitle(title, namesIn(dir))
    writeAtomic(join(dir, file), renderNote(title, text))
    return { ok: true, file, title, version: versionOf(join(dir, file)) }
  }
  let file = target.file
  if (title !== target.title) {
    const taken = namesIn(dir)
    taken.delete(target.file)
    file = fileOfTitle(title, taken)
    if (file !== target.file) renameSync(join(dir, target.file), join(dir, file))
  }
  writeAtomic(join(dir, file), renderNote(title, text))
  if (file !== target.file) repointLinks(dir, file, target.file, file)
  return { ok: true, file, title, version: versionOf(join(dir, file)) }
}

const STAMP_SUFFIX = /-(\d{8})-(\d{6})(?:-\d+)?\.md$/

/** B1.6, B2.5: moves the note into `removed/`. */
export function removeNote(ctx: MemoryCtx, file: unknown): Res {
  ensureDirs(ctx)
  if (!isSafeName(file) || !file.endsWith('.md') || !isPlainFile(join(ctx.dir, SUB.notes, file))) return noSuch
  const removedDir = join(ctx.dir, SUB.removed)
  const stem = file.slice(0, -'.md'.length)
  const name = freeName(`${stem}-${stampOf(ctx.now())}.md`, (candidate) => existsSync(join(removedDir, candidate)))
  renameSync(join(ctx.dir, SUB.notes, file), join(removedDir, name))
  return { ok: true }
}

function removedAtOf(file: string, fallback: Date): Date {
  const m = STAMP_SUFFIX.exec(file)
  if (!m) return fallback
  const d = m[1] as string
  const t = m[2] as string
  const date = new Date(Number(d.slice(0, 4)), Number(d.slice(4, 6)) - 1, Number(d.slice(6, 8)), Number(t.slice(0, 2)), Number(t.slice(2, 4)), Number(t.slice(4, 6)))
  return Number.isNaN(date.getTime()) ? fallback : date
}

/** B1.6: removed notes, newest first. */
export function listRemoved(ctx: MemoryCtx): RemovedNote[] {
  ensureDirs(ctx)
  return infosIn(join(ctx.dir, SUB.removed))
    .map((n) => ({ file: n.file, title: n.title, at: removedAtOf(n.file, n.changedAt) }))
    .sort((a, b) => b.at.getTime() - a.at.getTime() || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0))
    .map((n) => ({ file: n.file, title: n.title, removedAt: n.at.toISOString() }))
}

/** B2.5: moves a removed note back; a title taken meanwhile gets ` (restored)` appended (the whole title stays within 60). */
export function restoreNote(ctx: MemoryCtx, removedFile: unknown): Res<{ file: string; title: string }> {
  ensureDirs(ctx)
  if (!isSafeName(removedFile) || !removedFile.endsWith('.md')) return noSuch
  const from = join(ctx.dir, SUB.removed, removedFile)
  if (!isPlainFile(from)) return noSuch
  const dir = join(ctx.dir, SUB.notes)
  const notes = infosIn(dir)
  const original = removedFile.replace(STAMP_SUFFIX, '.md')
  const { title, text } = parseNote(original, readFileSync(from, 'utf8'))
  const taken = (candidate: string): boolean => notes.some((n) => n.title.toLowerCase() === candidate.toLowerCase())
  let restoredTitle = title
  for (let n = 1; taken(restoredTitle); n++) {
    const suffix = n === 1 ? ' (restored)' : ` (restored ${n})`
    restoredTitle = `${[...title].slice(0, NOTE_TITLE_MAX - suffix.length).join('')}${suffix}`
  }
  const files = namesIn(dir)
  const file = original !== removedFile && !files.has(original) && original !== '.md' ? original : fileOfTitle(restoredTitle, files)
  renameSync(from, join(dir, file))
  if (restoredTitle !== title) writeAtomic(join(dir, file), renderNote(restoredTitle, text))
  return { ok: true, file, title: restoredTitle }
}

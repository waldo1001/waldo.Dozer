import type { AttachmentKind } from './contracts'

/**
 * Decision 79: which kind a file is and how it reaches Claude. Pure, used by main (to build the message) and by the
 * renderer (chips and notes), so what the chip promises is what main does.
 */

const KB = 1024
const MB = 1024 * KB

export const LIMITS = {
  /** Inline image block. */
  imageBytes: 5 * MB,
  /** Inline document block. */
  pdfBytes: 30 * MB,
  /** Inline text block. */
  textBytes: 200 * KB,
  /**
   * Everything inline in one message, as file bytes. The API refuses a request over 32 MB and base64 adds a third, so
   * a 30 MB PDF alone could never be sent; what does not fit goes in as a path. Decided by Claude (decision 79).
   */
  inlineTotalBytes: 20 * MB
} as const

export type Delivery = 'inline' | 'path'
export type ImageMediaType = 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp'])
const TEXT_EXTENSIONS = new Set(
  (
    'txt text md markdown mdx rst adoc org tex log csv tsv json jsonc json5 ndjson jsonl yaml yml toml ini cfg conf env properties ' +
    'xml html htm xhtml css scss sass less svg js mjs cjs jsx ts tsx mts cts vue svelte astro py pyi rb go rs java kt kts scala swift ' +
    'm mm c h cc cpp cxx hpp hh cs fs fsx vb php pl pm lua r jl dart ex exs erl hs clj sql sh zsh bash fish ps1 bat cmd al dal ' +
    'graphql gql proto gradle cmake make mk dockerfile gitignore gitattributes editorconfig diff patch lock plist entitlements strings'
  ).split(' ')
)
const TEXT_NAMES = new Set(['makefile', 'dockerfile', 'readme', 'license', 'changelog', 'procfile', 'gemfile', 'rakefile', 'podfile'])
const BINARY_EXTENSIONS = new Set(
  (
    'zip gz tgz bz2 xz zst tar 7z rar dmg pkg iso exe dll so dylib a o bin class jar wasm pyc ' +
    'doc docx xls xlsx ppt pptx pages numbers key odt ods odp epub ' +
    'heic heif bmp tif tiff ico icns avif psd ai sketch fig raw cr2 nef ' +
    'mp3 m4a wav flac aac ogg aiff mp4 m4v mov avi mkv webm ' +
    'ttf otf woff woff2 sqlite sqlite3 db'
  ).split(' ')
)

function extensionOf(name: string): { base: string; ext: string } {
  const base = (name.split(/[\\/]/).pop() ?? name).toLowerCase()
  const dot = base.lastIndexOf('.')
  return { base, ext: dot >= 0 ? base.slice(dot + 1) : '' }
}

/** The kind the file name says, or null when the name does not decide (then the first bytes do). */
export function kindFromName(name: string): AttachmentKind | null {
  const { base, ext } = extensionOf(name)
  if (IMAGE_EXTENSIONS.has(ext)) return 'image'
  if (ext === 'pdf') return 'pdf'
  if (BINARY_EXTENSIONS.has(ext)) return 'other'
  if (TEXT_EXTENSIONS.has(ext) || TEXT_NAMES.has(base)) return 'text'
  return null
}

/** True when the sample (first bytes of a file) reads as text: no NUL, valid UTF-8, few control characters. */
export function looksLikeText(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return true
  const sample = bytes.subarray(0, 4096)
  let control = 0
  for (const b of sample) {
    if (b === 0) return false
    if (b < 9 || (b > 13 && b < 32 && b !== 27)) control++
  }
  if (control / sample.length > 0.1) return false
  try {
    // stream: a character cut in half at the end of the sample is not an error
    new TextDecoder('utf-8', { fatal: true }).decode(sample, { stream: true })
    return true
  } catch {
    return false
  }
}

const startsWith = (bytes: Uint8Array, signature: readonly number[], offset = 0): boolean => signature.every((value, index) => bytes[offset + index] === value)
const ascii = (text: string): number[] => Array.from(text, (c) => c.charCodeAt(0))

/** The media type the bytes say (the API rejects a block whose type does not match its data), or null. */
export function imageMediaType(head: Uint8Array): ImageMediaType | null {
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (startsWith(head, [0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (startsWith(head, ascii('GIF87a')) || startsWith(head, ascii('GIF89a'))) return 'image/gif'
  if (startsWith(head, ascii('RIFF')) && startsWith(head, ascii('WEBP'), 8)) return 'image/webp'
  return null
}

export function isPdfBytes(head: Uint8Array): boolean {
  return startsWith(head, ascii('%PDF-'))
}

/**
 * The kind of a file by its name and, when known, its first bytes. The bytes win over a lying extension (a `.png` that
 * is not a PNG would be a broken image block); an unknown name is sniffed; without bytes only the name counts.
 */
export function detectKind(name: string, head: Uint8Array | null): AttachmentKind {
  const byName = kindFromName(name)
  if (head === null) return byName ?? 'other'
  if (byName === 'image') return imageMediaType(head) ? 'image' : 'other'
  if (byName === 'pdf') return isPdfBytes(head) ? 'pdf' : 'other'
  if (byName === 'text') return looksLikeText(head) ? 'text' : 'other'
  if (byName === 'other') return 'other'
  return looksLikeText(head) ? 'text' : 'other'
}

function limitOf(kind: AttachmentKind): number {
  return kind === 'image' ? LIMITS.imageBytes : kind === 'pdf' ? LIMITS.pdfBytes : kind === 'text' ? LIMITS.textBytes : 0
}

/** Which files go inline and which as a path: by kind and size, in order, within the total inline budget. */
export function planDelivery(files: ReadonlyArray<{ kind: AttachmentKind; size: number }>): Delivery[] {
  let total = 0
  return files.map(({ kind, size }) => {
    if (kind === 'other' || size <= 0 || size > limitOf(kind) || total + size > LIMITS.inlineTotalBytes) return 'path'
    total += size
    return 'inline'
  })
}

/** Calm notes for the files that will go as a path. Nothing for files that go inline. */
export function deliveryNotes(files: ReadonlyArray<{ name: string; kind: AttachmentKind; size: number }>, plan: Delivery[] = planDelivery(files)): string[] {
  const large = files.filter((file, i) => plan[i] === 'path' && file.kind !== 'other' && file.size > 0)
  const rest = files.filter((file, i) => plan[i] === 'path' && !(file.kind !== 'other' && file.size > 0))
  const notes: string[] = []
  if (large.length === 1) notes.push(`Large file: ${large[0]!.name} is sent as a path Claude can read.`)
  else if (large.length > 1) notes.push(`${large.length} large files are sent as paths Claude can read.`)
  if (rest.length === 1) notes.push(`${rest[0]!.name} is sent as a path Claude can read.`)
  else if (rest.length > 1) notes.push(`${rest.length} files are sent as paths Claude can read.`)
  return notes
}

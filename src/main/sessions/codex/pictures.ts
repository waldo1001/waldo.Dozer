import * as fs from 'node:fs'
import { join, sep } from 'node:path'
import { imageMediaType } from '../../../shared/attachmentKinds'
import { openRegular, type OpenedFile } from '../../files/regular'
import { log } from '../../platform/log'

/**
 * Slice 75a (decisions 790-798): the pictures Codex makes. They stay where Codex saved them (`<Codex home>/generated_images/<thread id>/`);
 * Claunes writes nothing there and keeps only the path of each item id, for the life of the session. Nothing else of a Codex home is read, listed
 * or opened here (decision 136: the Files panel stays locked; this is a separate, narrow route by item id).
 */

/** B2.2: a picture bigger than this is not read. */
export const MAX_PICTURE_BYTES = 20_971_520
/** What every refusal says (B2.1): a picture that is gone, outside its folder, too big or not a picture all read the same. */
export const NO_PICTURE = 'This picture is no longer available.'
/** The head read to tell the type and the size: a JPEG keeps its frame header behind the EXIF block, which is rarely more than a few KB. */
const HEAD_BYTES = 262_144

export interface PictureIndex {
  add(itemId: string, path: string): void
  get(itemId: string): string | undefined
}

/** itemId -> savedPath of one session. Bounded: the oldest ids go first. */
export function createPictureIndex(max = 1000): PictureIndex {
  const paths = new Map<string, string>()
  return {
    add(itemId, path) {
      paths.delete(itemId)
      paths.set(itemId, path)
      if (paths.size > max) paths.delete(paths.keys().next().value as string)
    },
    get: (itemId) => paths.get(itemId)
  }
}

export interface PictureDeps {
  /** One `open` with `O_NOFOLLOW`, as the Files panel does it (`openRegular`). */
  open?: (path: string) => OpenedFile | null
  realpath?: (path: string) => string
  /** `dev:ino` of the file a path names now, or null when there is none (default: `statSync` with bigint). Tests swap files between the checks with it. */
  idOf?: (path: string) => string | null
  /** Slice 85: the folder the picture must lie in; default `<codexHome>/generated_images`. */
  root?: string
}

function defaultIdOf(path: string): string | null {
  try {
    const st = fs.statSync(path, { bigint: true })
    return `${st.dev}:${st.ino}`
  } catch {
    return null
  }
}

export interface PictureInfo {
  /** The real path of the file that was checked: what to reveal, save and grant, so a later swap of the given path changes nothing. */
  real: string
  bytes: number
  width: number | null
  height: number | null
  /** The extension of the type the bytes say: `png`, `jpg` or `webp`. */
  ext: 'png' | 'jpg' | 'webp'
}

const EXTENSIONS: Record<string, PictureInfo['ext']> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }
const MIME: Record<PictureInfo['ext'], string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }

const u32be = (b: Uint8Array, at: number): number => ((b[at]! * 0x1000000) + (b[at + 1]! << 16) + (b[at + 2]! << 8) + b[at + 3]!) >>> 0
const u16be = (b: Uint8Array, at: number): number => (b[at]! << 8) | b[at + 1]!
const u16le = (b: Uint8Array, at: number): number => b[at]! | (b[at + 1]! << 8)
const u24le = (b: Uint8Array, at: number): number => b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16)
const ascii = (b: Uint8Array, at: number, text: string): boolean => [...text].every((c, i) => b[at + i] === c.charCodeAt(0))
const sized = (width: number, height: number): { width: number; height: number } | null => (width > 0 && height > 0 ? { width, height } : null)

/** B2.2: width and height from the header of a PNG (IHDR), a JPEG (the first SOF segment) or a WebP (VP8X, VP8 or VP8L). Null for anything else or a cut header. */
export function pictureSize(head: Uint8Array): { width: number; height: number } | null {
  if (head.length >= 24 && head[0] === 0x89 && ascii(head, 1, 'PNG') && ascii(head, 12, 'IHDR')) return sized(u32be(head, 16), u32be(head, 20))
  if (head.length >= 4 && head[0] === 0xff && head[1] === 0xd8) {
    let at = 2
    while (at + 4 <= head.length) {
      if (head[at] !== 0xff) return null
      const marker = head[at + 1]!
      if (marker === 0xff) {
        at += 1 // fill byte
        continue
      }
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
        at += 2 // a marker without a length
        continue
      }
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return at + 9 <= head.length ? sized(u16be(head, at + 7), u16be(head, at + 5)) : null
      }
      if (marker === 0xd9 || marker === 0xda) return null // end of image or start of scan: no frame header came first
      at += 2 + u16be(head, at + 2)
    }
    return null
  }
  if (head.length >= 21 && ascii(head, 0, 'RIFF') && ascii(head, 8, 'WEBP')) {
    if (ascii(head, 12, 'VP8X') && head.length >= 30) return sized(1 + u24le(head, 24), 1 + u24le(head, 27))
    if (ascii(head, 12, 'VP8 ') && head.length >= 30 && head[23] === 0x9d && head[24] === 0x01 && head[25] === 0x2a) return sized(u16le(head, 26) & 0x3fff, u16le(head, 28) & 0x3fff)
    if (ascii(head, 12, 'VP8L') && head.length >= 25 && head[20] === 0x2f) {
      const bits = (head[21]! | (head[22]! << 8) | (head[23]! << 16) | (head[24]! << 24)) >>> 0
      return sized(1 + (bits & 0x3fff), 1 + ((bits >>> 14) & 0x3fff))
    }
  }
  return null
}

interface Checked {
  file: OpenedFile
  /** The real path the checks ran on. */
  real: string
  size: number
  head: Buffer
  ext: PictureInfo['ext']
  /** Throws `NO_PICTURE` unless the path still is its own real path and names the very file that is open (a folder on the way swapped for a link). */
  verify(): void
}

/**
 * B2.2, in order: the real path is inside `realpath(<home>/generated_images)`; a regular file opened with `O_NOFOLLOW` (a link is refused, also one
 * that points inside); at most 20 MB; the bytes say PNG, JPEG or WebP. Any failure closes what was opened and throws `NO_PICTURE`. The caller closes `file`.
 *
 * `O_NOFOLLOW` covers only the last component, so a folder on the way can be swapped for a link between the check and the open. After the open
 * (and, for a caller that reads the whole file, again after the read: `verify`) the path must still be its own real path and name the very file that
 * is open (as `files/service.ts` `assertSameFile`). Residual, plainly: Node has no `openat`, so a swap out and back inside that window stays possible.
 */
function openChecked(path: string, codexHome: string, deps: PictureDeps): Checked {
  const realpath = deps.realpath ?? fs.realpathSync
  const open = deps.open ?? ((target: string) => openRegular(fs, target))
  let file: OpenedFile | null = null
  try {
    const root = realpath(deps.root ?? join(codexHome, 'generated_images'))
    const real = realpath(path)
    if (!real.startsWith(root + sep)) throw new Error('outside')
    file = open(path)
    if (!file) throw new Error('not a regular file')
    const opened = file
    const idOf = deps.idOf ?? defaultIdOf
    const verify = (): void => {
      let now: string
      try {
        now = realpath(path)
      } catch {
        throw new Error('the path changed')
      }
      if (now !== real || idOf(real) !== opened.id) throw new Error('not the checked file')
    }
    verify()
    const size = file.stat.size
    if (size === 0 || size > MAX_PICTURE_BYTES) throw new Error('size')
    const head = file.read(Math.min(size, HEAD_BYTES), 0)
    const mime = imageMediaType(head)
    const ext = mime ? EXTENSIONS[mime] : undefined
    if (!ext) throw new Error('not a PNG, JPEG or WebP')
    return { file, real, size, head, ext, verify }
  } catch (error) {
    file?.close()
    log('info', 'codex', 'picture refused', { reason: error instanceof Error ? error.message : String(error) }) // never the path or the content
    throw new Error(NO_PICTURE)
  }
}

/** The size of the file and of the picture, from the header only (B1.2). Same checks as `readPicture`; throws `NO_PICTURE`. */
export function inspectPicture(path: string, codexHome: string, deps: PictureDeps = {}): PictureInfo {
  const checked = openChecked(path, codexHome, deps)
  try {
    const size = pictureSize(checked.head)
    return { real: checked.real, bytes: checked.size, width: size?.width ?? null, height: size?.height ?? null, ext: checked.ext }
  } finally {
    checked.file.close()
  }
}

/** B2.1, B2.2: the picture as a data URL. Throws `This picture is no longer available.` for every refusal. */
export function readPicture(path: string, codexHome: string, deps: PictureDeps = {}): { dataUrl: string; bytes: number; width: number | null; height: number | null } {
  const checked = openChecked(path, codexHome, deps)
  try {
    const bytes = checked.file.read(checked.size, 0)
    if (bytes.length !== checked.size) throw new Error(NO_PICTURE)
    checked.verify() // again after the read: what was read is that file
    const size = pictureSize(checked.head)
    return { dataUrl: `data:${MIME[checked.ext]};base64,${bytes.toString('base64')}`, bytes: checked.size, width: size?.width ?? null, height: size?.height ?? null }
  } catch {
    throw new Error(NO_PICTURE)
  } finally {
    checked.file.close()
  }
}

/** All the bytes of a checked picture, read from the open handle and verified after the read. Throws `NO_PICTURE`. */
function readChecked(path: string, codexHome: string, deps: PictureDeps): Buffer {
  const checked = openChecked(path, codexHome, deps)
  try {
    const bytes = checked.file.read(checked.size, 0)
    if (bytes.length !== checked.size) throw new Error('short read')
    checked.verify()
    return bytes
  } catch {
    throw new Error(NO_PICTURE)
  } finally {
    checked.file.close()
  }
}

/** What the translation of an `imageGeneration` item gets: it remembers the path of the id and says what the file looks like (B1.2, B1.3). */
export interface PictureRecorder {
  record(itemId: string, path: string): { bytes: number; width: number | null; height: number | null }
}

/** `bytes: 0, width: null, height: null` when the file cannot be read: the event still comes (B1.2). */
export function pictureRecorder(index: PictureIndex, codexHome: string, deps: PictureDeps = {}): PictureRecorder {
  return {
    record(itemId, path) {
      index.add(itemId, path)
      try {
        const { bytes, width, height } = inspectPicture(path, codexHome, deps)
        return { bytes, width, height }
      } catch {
        return { bytes: 0, width: null, height: null }
      }
    }
  }
}

export type SaveDialogRequest = {
  title: string
  defaultPath: string
  filters: Array<{ name: string; extensions: string[] }>
  properties: Array<'createDirectory' | 'showOverwriteConfirmation'>
}

const FILTER_NAMES: Record<PictureInfo['ext'], string> = { png: 'PNG', jpg: 'JPEG', webp: 'WebP' }
const two = (n: number): string => String(n).padStart(2, '0')

/** `<prefix>-picture-<YYYY-MM-DD-HHmmss>.<ext>`, in local time; the prefix is `codex` (slice 75) or `copilot` (slice 85, P12). */
export function defaultPictureName(now: Date, ext: string, prefix: 'codex' | 'copilot' = 'codex'): string {
  return `${prefix}-picture-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}.${ext}`
}

/**
 * B3.2: asks where to put a copy (the dialog asks before it replaces a file) and writes the picture there. Cancel saves nothing. Smoke tests only: with
 * CLAUNES_FAKE_SDK=1, CLAUNES_FAKE_PICTURE_SAVE=<absolute path> stands in for the dialog, which cannot be driven from a script.
 */
export async function savePictureCopy(
  source: string,
  ext: PictureInfo['ext'] | string,
  deps: {
    env: NodeJS.ProcessEnv
    showSaveDialog: (options: SaveDialogRequest) => Promise<{ canceled: boolean; filePath?: string }>
    /** The account's Codex home: after the dialog the picture is checked and opened again (all of B2.2), and what is written is read from that handle. */
    codexHome: string
    now?: () => Date
    picture?: PictureDeps
    /** Slice 85 (P12): the name the dialog proposes starts with this; default `codex`. */
    prefix?: 'codex' | 'copilot'
  }
): Promise<{ saved: boolean; path: string | null }> {
  let target: string | undefined
  if (deps.env['CLAUNES_FAKE_SDK'] === '1' && deps.env['CLAUNES_FAKE_PICTURE_SAVE']) {
    target = deps.env['CLAUNES_FAKE_PICTURE_SAVE']
    log('warn', 'codex', 'CLAUNES_FAKE_PICTURE_SAVE: the save dialog is replaced by a fixed path')
  } else {
    const result = await deps.showSaveDialog({
      title: 'Save picture',
      defaultPath: defaultPictureName((deps.now ?? ((): Date => new Date()))(), ext, deps.prefix),
      filters: [{ name: FILTER_NAMES[ext as PictureInfo['ext']] ?? ext.toUpperCase(), extensions: [ext] }],
      properties: ['createDirectory', 'showOverwriteConfirmation']
    })
    target = result.canceled ? undefined : result.filePath
  }
  if (!target) return { saved: false, path: null }
  // Never `copyFile(path)`: the dialog took time, and a copy by path follows a link put in the last component meanwhile.
  const bytes = readChecked(source, deps.codexHome, deps.picture ?? {})
  await fs.promises.writeFile(target, bytes)
  return { saved: true, path: target }
}

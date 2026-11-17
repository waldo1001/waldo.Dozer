import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs'
import * as nodeFs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openRegular } from '../src/main/files/regular'
import { MAX_PICTURE_BYTES, NO_PICTURE, createPictureIndex, inspectPicture, pictureSize, readPicture, savePictureCopy } from '../src/main/sessions/codex/pictures'

// Slice 75a, B2 (P3, decisions 791, 792): what may be read of a Codex picture, and how big it is.
const u32 = (n: number): Buffer => Buffer.from([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255])
/** A PNG of `w` x `h`: signature, an IHDR chunk, and some padding. Only the header is meaningful (nothing here decodes it). */
function pngOf(w: number, h: number, pad = 40): Buffer {
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), u32(13), Buffer.from('IHDR'), u32(w), u32(h), Buffer.from([8, 6, 0, 0, 0]), u32(0), Buffer.alloc(pad, 7)])
}
const jpegOf = (w: number, h: number): Buffer =>
  Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), Buffer.from('JFIF\0'), Buffer.alloc(9, 1), Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 3]), Buffer.alloc(20, 2)])
const le24 = (n: number): Buffer => Buffer.from([n & 255, (n >> 8) & 255, (n >> 16) & 255])
const webpVp8x = (w: number, h: number): Buffer => Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8X'), Buffer.from([10, 0, 0, 0, 0, 0, 0, 0]), le24(w - 1), le24(h - 1), Buffer.alloc(8)])
const webpLossy = (w: number, h: number): Buffer =>
  Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 '), Buffer.alloc(4), Buffer.from([0, 0, 0, 0x9d, 0x01, 0x2a, w & 255, w >> 8, h & 255, h >> 8]), Buffer.alloc(8)])
const webpLossless = (w: number, h: number): Buffer => {
  const bits = ((w - 1) & 0x3fff) | (((h - 1) & 0x3fff) << 14)
  return Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8L'), Buffer.alloc(4), Buffer.from([0x2f]), Buffer.from([bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, (bits >>> 24) & 255]), Buffer.alloc(8)])
}

let home: string
let outside: string
beforeEach(() => {
  const root = mkdtempSync(join(tmpdir(), 'claunes-picture-'))
  home = join(root, 'codex-home')
  outside = join(root, 'elsewhere')
  mkdirSync(join(home, 'generated_images', 't'), { recursive: true })
  mkdirSync(outside, { recursive: true })
})
afterEach(() => rmSync(join(home, '..'), { recursive: true, force: true }))

const inside = (name = 'a.png'): string => join(home, 'generated_images', 't', name)

describe('the default folder of a Codex check (slice 85a, B3.2)', () => {
  it('without a root only <home>/generated_images counts, a given root replaces it', () => {
    const file = join(outside, 'a.png')
    writeFileSync(file, pngOf(16, 16))
    expect(() => inspectPicture(file, home)).toThrow(NO_PICTURE)
    expect(inspectPicture(file, home, { root: outside })).toMatchObject({ width: 16, height: 16 })
    writeFileSync(inside(), pngOf(16, 16))
    expect(() => inspectPicture(inside(), home, { root: outside })).toThrow(NO_PICTURE)
    expect(inspectPicture(inside(), home)).toMatchObject({ width: 16 })
  })
})

describe('readPicture', () => {
  it('a 16x16 PNG inside generated_images gives a data URL with its size', () => {
    const bytes = pngOf(16, 16)
    writeFileSync(inside(), bytes)
    const picture = readPicture(inside(), home)
    expect(picture.dataUrl).toBe(`data:image/png;base64,${bytes.toString('base64')}`)
    expect(picture).toMatchObject({ bytes: bytes.length, width: 16, height: 16 })
  })

  it('a JPEG and a WebP are served with their own type', () => {
    writeFileSync(inside('b.jpg'), jpegOf(30, 20))
    writeFileSync(inside('c.webp'), webpVp8x(64, 48))
    expect(readPicture(inside('b.jpg'), home)).toMatchObject({ dataUrl: expect.stringMatching(/^data:image\/jpeg;base64,/), width: 30, height: 20 })
    expect(readPicture(inside('c.webp'), home)).toMatchObject({ dataUrl: expect.stringMatching(/^data:image\/webp;base64,/), width: 64, height: 48 })
  })

  it('a path outside generated_images throws', () => {
    const file = join(outside, 'secret.png')
    writeFileSync(file, pngOf(16, 16))
    expect(() => readPicture(file, home)).toThrow(NO_PICTURE)
  })

  it('the Codex home itself (outside generated_images) throws', () => {
    writeFileSync(join(home, 'auth.png'), pngOf(16, 16))
    expect(() => readPicture(join(home, 'auth.png'), home)).toThrow(NO_PICTURE)
  })

  it('a symlink inside generated_images pointing outside throws', () => {
    const target = join(outside, 'secret.png')
    writeFileSync(target, pngOf(16, 16))
    symlinkSync(target, inside('link.png'))
    expect(() => readPicture(inside('link.png'), home)).toThrow(NO_PICTURE)
  })

  it('a symlink inside generated_images pointing to another file inside throws as well (no symlink)', () => {
    writeFileSync(inside('real.png'), pngOf(16, 16))
    symlinkSync(inside('real.png'), inside('alias.png'))
    expect(() => readPicture(inside('alias.png'), home)).toThrow(NO_PICTURE)
  })

  it('a folder in generated_images that is a link to the outside throws', () => {
    writeFileSync(join(outside, 'x.png'), pngOf(16, 16))
    symlinkSync(outside, join(home, 'generated_images', 'out'))
    expect(() => readPicture(join(home, 'generated_images', 'out', 'x.png'), home)).toThrow(NO_PICTURE)
  })

  it('a file over 20 MB throws', () => {
    writeFileSync(inside('big.png'), pngOf(16, 16))
    truncateSync(inside('big.png'), MAX_PICTURE_BYTES + 1)
    expect(MAX_PICTURE_BYTES).toBe(20_971_520)
    expect(() => readPicture(inside('big.png'), home)).toThrow(NO_PICTURE)
  })

  it('a .png with text content throws, and so does a GIF and a folder and a missing file', () => {
    writeFileSync(inside('text.png'), 'this is not a picture at all')
    writeFileSync(inside('g.png'), Buffer.from('GIF89a0000000000000000'))
    expect(() => readPicture(inside('text.png'), home)).toThrow(NO_PICTURE)
    expect(() => readPicture(inside('g.png'), home)).toThrow(NO_PICTURE)
    expect(() => readPicture(join(home, 'generated_images', 't'), home)).toThrow(NO_PICTURE)
    expect(() => readPicture(inside('missing.png'), home)).toThrow(NO_PICTURE)
  })

  it('a Codex home without generated_images throws', () => {
    expect(() => readPicture(inside(), join(outside, 'nohome'))).toThrow(NO_PICTURE)
  })
})

describe('inspectPicture', () => {
  it('gives the size of the file and the size of the picture, from the header only', () => {
    const png = pngOf(16, 8, 4000)
    writeFileSync(inside(), png)
    expect(inspectPicture(inside(), home)).toMatchObject({ bytes: png.length, width: 16, height: 8, ext: 'png' })
  })

  it('applies the same checks', () => {
    writeFileSync(join(outside, 'o.png'), pngOf(16, 16))
    expect(() => inspectPicture(join(outside, 'o.png'), home)).toThrow(NO_PICTURE)
  })
})

describe('pictureSize', () => {
  it('reads PNG, JPEG and WebP headers', () => {
    expect(pictureSize(pngOf(640, 480))).toEqual({ width: 640, height: 480 })
    expect(pictureSize(jpegOf(300, 200))).toEqual({ width: 300, height: 200 })
    expect(pictureSize(webpVp8x(1024, 768))).toEqual({ width: 1024, height: 768 })
    expect(pictureSize(webpLossy(321, 123))).toEqual({ width: 321, height: 123 })
    expect(pictureSize(webpLossless(500, 250))).toEqual({ width: 500, height: 250 })
  })

  it('garbage and a cut header give null', () => {
    expect(pictureSize(Buffer.from('garbage garbage garbage garbage'))).toBeNull()
    expect(pictureSize(Buffer.alloc(0))).toBeNull()
    expect(pictureSize(pngOf(16, 16).subarray(0, 20))).toBeNull()
    expect(pictureSize(jpegOf(10, 10).subarray(0, 12))).toBeNull()
  })
})

describe('PictureIndex', () => {
  it('remembers the path of an item id', () => {
    const index = createPictureIndex()
    expect(index.get('i1')).toBeUndefined()
    index.add('i1', '/x/y.png')
    expect(index.get('i1')).toBe('/x/y.png')
  })
})

describe('savePictureCopy', () => {
  const dialog = (result: string | undefined) => {
    const seen: Array<Record<string, unknown>> = []
    return { seen, showSaveDialog: async (options: Record<string, unknown>) => (seen.push(options), result === undefined ? { canceled: true as const } : { canceled: false as const, filePath: result }) }
  }

  it('asks for a path (title Save picture, a default name with the extension) and copies the picture there', async () => {
    writeFileSync(inside(), pngOf(16, 16))
    const target = join(outside, 'mine.png')
    const d = dialog(target)
    const result = await savePictureCopy(inside(), 'png', { env: {}, codexHome: home, showSaveDialog: d.showSaveDialog, now: () => new Date(2026, 10, 16, 9, 5, 7) })
    expect(result).toEqual({ saved: true, path: target })
    expect(readFileSync(target)).toEqual(readFileSync(inside()))
    expect(d.seen[0]).toMatchObject({ title: 'Save picture', defaultPath: 'codex-picture-2026-11-16-090507.png', filters: [{ name: 'PNG', extensions: ['png'] }] })
  })

  it('cancel saves nothing', async () => {
    writeFileSync(inside(), pngOf(16, 16))
    const d = dialog(undefined)
    expect(await savePictureCopy(inside(), 'png', { env: {}, codexHome: home, showSaveDialog: d.showSaveDialog })).toEqual({ saved: false, path: null })
  })

  it('CLAUNES_FAKE_SDK=1 with CLAUNES_FAKE_PICTURE_SAVE stands in for the dialog (smoke only)', async () => {
    writeFileSync(inside(), pngOf(16, 16))
    const target = join(outside, 'smoke.png')
    const d = dialog('/nowhere')
    const result = await savePictureCopy(inside(), 'png', { env: { CLAUNES_FAKE_SDK: '1', CLAUNES_FAKE_PICTURE_SAVE: target }, codexHome: home, showSaveDialog: d.showSaveDialog })
    expect(result).toEqual({ saved: true, path: target })
    expect(existsSync(target)).toBe(true)
    expect(d.seen).toHaveLength(0)
    const without = await savePictureCopy(inside(), 'png', { env: { CLAUNES_FAKE_PICTURE_SAVE: join(outside, 'no.png') }, codexHome: home, showSaveDialog: dialog(undefined).showSaveDialog })
    expect(without.saved).toBe(false)
  })
})

// FIX round 1 of 75a: what is checked is what is read, and what is saved is what was read from the open file.
describe('swaps between the check and the use', () => {
  const OUTSIDE = 'OUTSIDE-SECRET-TEXT'

  it('Save as: a picture swapped for a link to a file outside generated_images during the dialog is refused and nothing of the outside file is written', async () => {
    writeFileSync(inside(), pngOf(16, 16))
    const secret = join(outside, 'auth.json')
    writeFileSync(secret, OUTSIDE)
    const target = join(outside, 'saved.png')
    const showSaveDialog = async () => {
      rmSync(inside()) // after the check, before the save: the picture becomes a link
      symlinkSync(secret, inside())
      return { canceled: false, filePath: target }
    }
    await expect(savePictureCopy(inside(), 'png', { env: {}, codexHome: home, showSaveDialog })).rejects.toThrow(NO_PICTURE)
    expect(existsSync(target)).toBe(false)
    expect(readFileSync(secret, 'utf8')).toBe(OUTSIDE)
  })

  it('Save as: a picture replaced by another picture (a new file) during the dialog still saves only what is inside, read from the open file', async () => {
    writeFileSync(inside(), pngOf(16, 16))
    const target = join(outside, 'saved.png')
    const swapped = pngOf(32, 32)
    const showSaveDialog = async () => {
      writeFileSync(inside(), swapped) // still a picture inside generated_images: allowed, and what is written is exactly that file
      return { canceled: false, filePath: target }
    }
    expect(await savePictureCopy(inside(), 'png', { env: {}, codexHome: home, showSaveDialog })).toEqual({ saved: true, path: target })
    expect(readFileSync(target)).toEqual(swapped)
  })

  it('a folder on the way swapped for a link between the check and the open is refused (the file that opens is not the file that was checked)', () => {
    writeFileSync(inside(), pngOf(16, 16))
    const elsewhere = join(outside, 'dir')
    mkdirSync(elsewhere)
    writeFileSync(join(elsewhere, 'a.png'), pngOf(99, 99))
    const open = (path: string) => {
      renameSync(join(home, 'generated_images', 't'), join(home, 'generated_images', 't-moved'))
      symlinkSync(elsewhere, join(home, 'generated_images', 't'))
      return openRegular(nodeFs, path)
    }
    expect(() => readPicture(inside(), home, { open })).toThrow(NO_PICTURE)
    expect(() => inspectPicture(inside(), home, { open })).toThrow(NO_PICTURE)
  })

  it('the same file name but another file after the read (device and inode differ) is refused', () => {
    writeFileSync(inside(), pngOf(16, 16))
    let calls = 0
    const idOf = (path: string): string | null => {
      calls += 1
      const st = nodeFs.statSync(path, { bigint: true })
      return calls === 1 ? `${st.dev}:${st.ino}` : `${st.dev}:${st.ino + 1n}` // the second look (after the read) sees another file
    }
    expect(() => readPicture(inside(), home, { idOf })).toThrow(NO_PICTURE)
  })

  it('without a swap the checks agree (the real path is what inspectPicture reports)', () => {
    writeFileSync(inside(), pngOf(16, 16))
    expect(inspectPicture(inside(), home).real).toBe(realpathSync(inside()))
  })
})

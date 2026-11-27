import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { copilotPictureDir, storeCopilotPicture } from '../src/main/sessions/copilot/pictures'
import { defaultPictureName, inspectPicture, NO_PICTURE, readPicture } from '../src/main/sessions/codex/pictures'
import { FAKE_PICTURE_PNG_BASE64 } from '../src/main/copilot/devFakeCopilot'

// Slice 85a, B2.4 and B3.2 (P4): where Claunes keeps a Copilot picture, and the one read check that takes another folder. Temp folders only.
const PNG = Buffer.from(FAKE_PICTURE_PNG_BASE64, 'base64')
const ID = 'a'.repeat(64)

let base: string
let root: string
let outside: string
beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-copilot-store-')))
  root = join(base, 'pictures', 'acct')
  outside = join(base, 'elsewhere')
  mkdirSync(root, { recursive: true })
  mkdirSync(outside, { recursive: true })
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

describe('storeCopilotPicture', () => {
  it('writes <dir>/<id>.png with mode 0600 in a 0700 folder, through a temp file that does not stay', () => {
    const dir = join(root, 'sess-1')
    const path = storeCopilotPicture(root, dir, ID, 'png', PNG)
    expect(path).toBe(join(dir, `${ID}.png`))
    expect(readFileSync(path).equals(PNG)).toBe(true)
    if (process.platform !== 'win32') {
      // Node reports 0o666 / 0o777 on Windows; the private home is slice 114
      expect(statSync(path).mode & 0o777).toBe(0o600)
      expect(statSync(dir).mode & 0o777).toBe(0o700)
    }
    expect(readdirSync(dir)).toEqual([`${ID}.png`])
  })

  it('a second call with the same id keeps the file as it is (same inode)', () => {
    const dir = join(root, 'sess-1')
    const first = storeCopilotPicture(root, dir, ID, 'png', PNG)
    const inode = statSync(first).ino
    const second = storeCopilotPicture(root, dir, ID, 'png', Buffer.from('other bytes'))
    expect(second).toBe(first)
    expect(statSync(second).ino).toBe(inode)
    expect(readFileSync(second).equals(PNG)).toBe(true)
  })

  it('a dir that is a symlink to a folder outside the root throws and writes nothing there', () => {
    symlinkSync(outside, join(root, 'sess-2'))
    expect(() => storeCopilotPicture(root, join(root, 'sess-2'), ID, 'png', PNG)).toThrow()
    expect(readdirSync(outside)).toEqual([])
  })

  it('a dir outside the root throws', () => {
    expect(() => storeCopilotPicture(root, join(outside, 'sess-3'), ID, 'png', PNG)).toThrow()
    expect(existsSync(join(outside, 'sess-3'))).toBe(false)
  })

  it('a final name that is a symlink is not kept: it throws', () => {
    const dir = join(root, 'sess-4')
    mkdirSync(dir, { mode: 0o700 })
    writeFileSync(join(outside, 'x.png'), PNG)
    symlinkSync(join(outside, 'x.png'), join(dir, `${ID}.png`))
    expect(() => storeCopilotPicture(root, dir, ID, 'png', PNG)).toThrow()
  })

  // chmod 0500 makes no folder read-only for writes on Windows
  it.skipIf(process.platform === 'win32')('a write error throws and leaves no final file', () => {
    const dir = join(root, 'sess-5')
    mkdirSync(dir, { mode: 0o700 })
    chmodSync(dir, 0o500)
    try {
      expect(() => storeCopilotPicture(root, dir, ID, 'png', PNG)).toThrow()
    } finally {
      chmodSync(dir, 0o700)
    }
    expect(readdirSync(dir).filter((n) => !n.endsWith('.tmp'))).toEqual([])
  })
})

describe('copilotPictureDir', () => {
  it('joins the root and a plain session id', () => {
    expect(copilotPictureDir(root, 'sess-1')).toBe(join(root, 'sess-1'))
    expect(copilotPictureDir(root, '11111111-2222-4333-8444-555555555555')).toBe(join(root, '11111111-2222-4333-8444-555555555555'))
  })

  it('a session id that could leave the folder, or none, gives null', () => {
    for (const id of ['../x', 'a/b', '..', '.hidden', '', null, undefined, 'x'.repeat(129)]) expect(copilotPictureDir(root, id)).toBeNull()
  })
})

describe('inspectPicture and readPicture with a root (B3.2)', () => {
  it('accept a PNG inside the root and throw for one outside', () => {
    const dir = join(root, 'sess-1')
    const inside = storeCopilotPicture(root, dir, ID, 'png', PNG)
    expect(inspectPicture(inside, '', { root: dir })).toMatchObject({ bytes: PNG.length, width: 16, height: 16, ext: 'png' })
    expect(readPicture(inside, '', { root: dir }).dataUrl).toBe(`data:image/png;base64,${PNG.toString('base64')}`)
    const stray = join(outside, 'stray.png')
    writeFileSync(stray, PNG)
    expect(() => inspectPicture(stray, '', { root: dir })).toThrow(NO_PICTURE)
    expect(() => readPicture(stray, '', { root: dir })).toThrow(NO_PICTURE)
  })

  it('a Codex check without a root still refuses a file outside generated_images', () => {
    const home = join(base, 'codex-home')
    mkdirSync(join(home, 'generated_images'), { recursive: true })
    const stray = join(root, 'stray.png')
    writeFileSync(stray, PNG)
    expect(() => inspectPicture(stray, home)).toThrow(NO_PICTURE)
    writeFileSync(join(home, 'generated_images', 'ok.png'), PNG)
    expect(inspectPicture(join(home, 'generated_images', 'ok.png'), home)).toMatchObject({ width: 16 })
  })
})

describe('defaultPictureName with a prefix (B3.3, P12)', () => {
  const at = new Date(2026, 10, 17, 9, 5, 7)
  it('is codex by default and copilot when asked', () => {
    expect(defaultPictureName(at, 'png')).toBe('codex-picture-2026-11-17-090507.png')
    expect(defaultPictureName(at, 'png', 'codex')).toBe('codex-picture-2026-11-17-090507.png')
    expect(defaultPictureName(at, 'jpg', 'copilot')).toBe('copilot-picture-2026-11-17-090507.jpg')
  })
})

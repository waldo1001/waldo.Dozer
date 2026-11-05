import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildUserMessage, checkPath, inspectPath, pathFallbackText } from '../src/main/sessions/attachments'
import { LIMITS } from '../src/shared/attachmentKinds'

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)])
const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(100, 0x20)])
const ZIP = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(60, 0)])

let dir = ''
const at = (name: string): string => join(dir, name)

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'claunes-attach-'))
  writeFileSync(at('pic.png'), PNG)
  writeFileSync(at('doc.pdf'), PDF)
  writeFileSync(at('notes.md'), '# Notes\nhello\n')
  writeFileSync(at('archive.zip'), ZIP)
  writeFileSync(at('empty.txt'), '')
  writeFileSync(at('fake.png'), 'this is not a png')
  writeFileSync(at('huge.txt'), 'x'.repeat(LIMITS.textBytes + 1))
  writeFileSync(at('big.png'), Buffer.concat([PNG, Buffer.alloc(LIMITS.imageBytes, 2)]))
  mkdirSync(at('folder'))
  symlinkSync(at('folder'), at('link-to-folder'))
  symlinkSync(at('notes.md'), at('link-to-notes.md'))
  symlinkSync(at('does-not-exist'), at('dangling'))
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('checkPath (every path is validated before it is read)', () => {
  it('accepts a regular file and reports its size', async () => {
    expect(await checkPath(at('notes.md'))).toEqual({ ok: true, size: 14 })
  })
  it('accepts a symlink to a regular file', async () => {
    expect(await checkPath(at('link-to-notes.md'))).toEqual({ ok: true, size: 14 })
  })
  it('rejects a missing file and a dangling symlink', async () => {
    const missing = await checkPath(at('nope.txt'))
    expect(missing).toEqual({ ok: false, reason: 'nope.txt was not found.' })
    expect((await checkPath(at('dangling'))).ok).toBe(false)
  })
  it('rejects a directory and a symlink to a directory', async () => {
    expect(await checkPath(at('folder'))).toEqual({ ok: false, reason: 'folder is a folder, not a file.' })
    expect(await checkPath(at('link-to-folder'))).toEqual({ ok: false, reason: 'link-to-folder is a folder, not a file.' })
  })
  it('rejects a relative path and a path with a line break', async () => {
    expect((await checkPath('relative/file.txt')).ok).toBe(false)
    expect((await checkPath(at('a\nb.txt'))).ok).toBe(false)
  })
})

describe('inspectPath (what the picker returns)', () => {
  it('returns path, name, size and kind', async () => {
    expect(await inspectPath(at('pic.png'))).toEqual({ ok: true, file: { path: at('pic.png'), name: 'pic.png', size: PNG.length, kind: 'image' } })
    expect(await inspectPath(at('doc.pdf'))).toMatchObject({ ok: true, file: { kind: 'pdf' } })
    expect(await inspectPath(at('notes.md'))).toMatchObject({ ok: true, file: { kind: 'text' } })
    expect(await inspectPath(at('archive.zip'))).toMatchObject({ ok: true, file: { kind: 'other' } })
  })
  it('decides by the bytes when the extension lies', async () => {
    expect(await inspectPath(at('fake.png'))).toMatchObject({ ok: true, file: { kind: 'other' } })
  })
  it('refuses what checkPath refuses', async () => {
    expect((await inspectPath(at('folder'))).ok).toBe(false)
  })
})

describe('buildUserMessage', () => {
  const content = async (text: string, attachments: Parameters<typeof buildUserMessage>[2]) => {
    const built = await buildUserMessage('s1', text, attachments)
    return { built, content: built.message.message.content }
  }

  it('without attachments the content stays a plain string', async () => {
    const { content: c } = await content('hello', [])
    expect(c).toBe('hello')
  })

  it('an image path becomes an image block with the real media type', async () => {
    const { content: c, built } = await content('look', [{ path: at('pic.png'), name: 'pic.png', kind: 'image' }])
    expect(c).toEqual([
      { type: 'text', text: 'look' },
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: PNG.toString('base64') } }
    ])
    expect(built.files).toEqual([{ name: 'pic.png', kind: 'image', size: PNG.length, delivery: 'inline' }])
  })

  it('a pdf path becomes a document block titled with the name', async () => {
    const { content: c } = await content('read', [{ path: at('doc.pdf'), name: 'doc.pdf', kind: 'pdf' }])
    expect(c).toEqual([
      { type: 'text', text: 'read' },
      { type: 'document', title: 'doc.pdf', source: { type: 'base64', media_type: 'application/pdf', data: PDF.toString('base64') } }
    ])
  })

  it('a text file becomes a text block prefixed with its name', async () => {
    const { content: c } = await content('see', [{ path: at('notes.md'), name: 'notes.md', kind: 'text' }])
    expect(c).toEqual([
      { type: 'text', text: 'see' },
      { type: 'text', text: 'File: notes.md\n\n# Notes\nhello\n' }
    ])
  })

  it('trusts the bytes and the stat of main, not the kind the renderer claims', async () => {
    const { content: c, built } = await content('x', [{ path: at('archive.zip'), name: 'whatever.txt', kind: 'text' }])
    expect(c).toEqual([{ type: 'text', text: `x\n\nAttached file: ${at('archive.zip')}` }])
    expect(built.files).toEqual([{ name: 'archive.zip', kind: 'other', size: ZIP.length, delivery: 'path' }])
  })

  it('anything else, an empty file, or a file over its limit goes in as a path line', async () => {
    const { content: c, built } = await content('here', [
      { path: at('archive.zip'), name: 'archive.zip', kind: 'other' },
      { path: at('huge.txt'), name: 'huge.txt', kind: 'text' },
      { path: at('big.png'), name: 'big.png', kind: 'image' },
      { path: at('empty.txt'), name: 'empty.txt', kind: 'text' }
    ])
    expect(c).toEqual([
      {
        type: 'text',
        text: `here\n\nAttached file: ${at('archive.zip')}\nAttached file: ${at('huge.txt')}\nAttached file: ${at('big.png')}\nAttached file: ${at('empty.txt')}`
      }
    ])
    expect(built.files.map((f) => f.delivery)).toEqual(['path', 'path', 'path', 'path'])
    expect(built.skipped).toEqual([])
  })

  it('a file at exactly its limit still goes inline', async () => {
    const exact = at('exact.txt')
    writeFileSync(exact, 'y'.repeat(LIMITS.textBytes))
    const { built } = await content('x', [{ path: exact, name: 'exact.txt', kind: 'text' }])
    expect(built.files[0]!.delivery).toBe('inline')
  })

  it('a png-named file that is not a png goes in as a path, not as a broken image block', async () => {
    const { content: c } = await content('x', [{ path: at('fake.png'), name: 'fake.png', kind: 'image' }])
    expect(c).toEqual([{ type: 'text', text: `x\n\nAttached file: ${at('fake.png')}` }])
  })

  it('mixes blocks and path lines in the order given, path lines in the text block', async () => {
    const { content: c } = await content('mix', [
      { path: at('pic.png'), name: 'pic.png', kind: 'image' },
      { path: at('archive.zip'), name: 'archive.zip', kind: 'other' },
      { path: at('notes.md'), name: 'notes.md', kind: 'text' }
    ])
    expect(Array.isArray(c) && c.map((b) => b.type)).toEqual(['text', 'image', 'text'])
    expect((c as Array<{ text?: string }>)[0]!.text).toBe(`mix\n\nAttached file: ${at('archive.zip')}`)
  })

  it('without text the path lines stand alone and no empty text block is sent', async () => {
    const { content: c } = await content('', [
      { path: at('archive.zip'), name: 'archive.zip', kind: 'other' },
      { path: at('pic.png'), name: 'pic.png', kind: 'image' }
    ])
    expect(Array.isArray(c) && c[0]).toEqual({ type: 'text', text: `Attached file: ${at('archive.zip')}` })
    const only = await content('', [{ path: at('pic.png'), name: 'pic.png', kind: 'image' }])
    expect(Array.isArray(only.content) && only.content.map((b) => b.type)).toEqual(['image'])
  })

  it('skips a missing file, a folder and a symlink to a folder, and says why', async () => {
    const { content: c, built } = await content('go', [
      { path: at('gone.txt'), name: 'gone.txt', kind: 'text' },
      { path: at('folder'), name: 'folder', kind: 'other' },
      { path: at('link-to-folder'), name: 'link-to-folder', kind: 'other' },
      { path: at('notes.md'), name: 'notes.md', kind: 'text' }
    ])
    expect(built.skipped).toEqual(['gone.txt was not found.', 'folder is a folder, not a file.', 'link-to-folder is a folder, not a file.'])
    expect(built.files.map((f) => f.name)).toEqual(['notes.md'])
    expect(Array.isArray(c) && c).toHaveLength(2)
  })

  it('keeps the total inline size under the request budget by sending the rest as paths', async () => {
    const mb = 1024 * 1024
    const first = at('p1.pdf')
    const second = at('p2.pdf')
    writeFileSync(first, Buffer.concat([PDF, Buffer.alloc(12 * mb)]))
    writeFileSync(second, Buffer.concat([PDF, Buffer.alloc(12 * mb)]))
    const { built } = await content('x', [
      { path: first, name: 'p1.pdf', kind: 'pdf' },
      { path: second, name: 'p2.pdf', kind: 'pdf' }
    ])
    expect(built.files.map((f) => f.delivery)).toEqual(['inline', 'path'])
  })

  describe('the old string[] of data URLs keeps working', () => {
    it('an image data URL becomes an image block exactly as before', async () => {
      const { content: c, built } = await content('look', ['data:image/png;base64,AAAA'])
      expect(c).toEqual([
        { type: 'text', text: 'look' },
        { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }
      ])
      expect(built.legacy).toEqual(['data:image/png;base64,AAAA'])
      expect(built.files).toEqual([])
    })
    it('a pdf and a text data URL keep their blocks', async () => {
      const { content: c } = await content('x', ['data:application/pdf;base64,AAAA', 'data:text/plain;base64,aGk='])
      expect(c).toEqual([
        { type: 'text', text: 'x' },
        { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'AAAA' } },
        { type: 'text', text: 'hi' }
      ])
    })
    it('an unsupported data URL still throws', async () => {
      await expect(content('x', ['data:application/zip;base64,AAAA'])).rejects.toThrow(/Unsupported attachment type/)
    })
  })

  describe('a dropped file (data URL with a name)', () => {
    const png = `data:image/png;base64,${PNG.toString('base64')}`
    it('becomes an image block, not stored as a data URL in the chat log', async () => {
      const { content: c, built } = await content('x', [{ dataUrl: png, name: 'drop.png', kind: 'image' }])
      expect(Array.isArray(c) && c[1]).toMatchObject({ type: 'image', source: { media_type: 'image/png' } })
      expect(built.files).toEqual([{ name: 'drop.png', kind: 'image', size: PNG.length, delivery: 'inline' }])
      expect(built.legacy).toEqual([])
    })
    it('a text drop gets the file name prefix', async () => {
      const url = `data:text/plain;base64,${Buffer.from('hello').toString('base64')}`
      const { content: c } = await content('x', [{ dataUrl: url, name: 'a.txt', kind: 'text' }])
      expect(c).toEqual([
        { type: 'text', text: 'x' },
        { type: 'text', text: 'File: a.txt\n\nhello' }
      ])
    })
    it('a drop that cannot go inline is skipped with a reason (it has no path)', async () => {
      const zip = `data:application/zip;base64,${ZIP.toString('base64')}`
      const { built } = await content('x', [{ dataUrl: zip, name: 'a.zip', kind: 'other' }])
      expect(built.skipped).toEqual(['a.zip has no path on disk and cannot be sent inline.'])
    })
  })
})

describe('pathFallbackText', () => {
  it('appends one line per path after a blank line', () => {
    expect(pathFallbackText('hi', ['/a/b.zip', '/c/d.bin'])).toBe('hi\n\nAttached file: /a/b.zip\nAttached file: /c/d.bin')
  })
  it('is the text itself without paths, and the lines alone without text', () => {
    expect(pathFallbackText('hi', [])).toBe('hi')
    expect(pathFallbackText('', ['/a/b.zip'])).toBe('Attached file: /a/b.zip')
  })
})

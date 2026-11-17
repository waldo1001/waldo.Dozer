import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildCopilotSend, buildCopilotSendWithNotes } from '../src/main/sessions/copilot/attachments'
import type { FileAttachment } from '../src/shared/contracts'

// Slice 74b, B11.2 (P6): the send of a Copilot turn. Native file attachments by path; a dropped file without a path as data when it is a
// picture or a small text, else refused; a picture to a model that does not read pictures refuses the send. Temp files only.
let dir: string
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'claunes-copilot-attach-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const onDisk = (name: string, content: Buffer | string): FileAttachment => {
  const path = join(dir, name)
  writeFileSync(path, content)
  return { name, kind: 'other', path }
}
const dropped = (name: string, mime: string, bytes: Buffer | string): FileAttachment => ({ name, kind: 'other', dataUrl: `data:${mime};base64,${Buffer.from(bytes).toString('base64')}` })
const session = { chat: false, vision: true }

const chat = { chat: true, vision: true }

describe('a chat follows the Codex chat rule (decision 941)', () => {
  it('a text file, with or without a path, is inlined into the prompt and nothing is attached', async () => {
    const note = onDisk('note.txt', 'line one\nline two')
    const drop = dropped('drop.txt', 'text/plain', 'dropped text')
    expect(await buildCopilotSend('read', [note, drop], chat)).toEqual({ prompt: 'read\n\n--- note.txt ---\nline one\nline two\n\n--- drop.txt ---\ndropped text', attachments: [] })
  })

  it('a picture, with or without a path, goes as a blob', async () => {
    const shot = onDisk('shot.png', PNG)
    const drop = dropped('drop.png', 'image/png', PNG)
    expect((await buildCopilotSend('look', [shot, drop], chat)).attachments).toEqual([
      { type: 'blob', data: PNG.toString('base64'), mimeType: 'image/png' },
      { type: 'blob', data: PNG.toString('base64'), mimeType: 'image/png' }
    ])
  })

  it('any other file, or a text over the inline limit, refuses the send', async () => {
    const pdf = onDisk('paper.pdf', '%PDF-1.4 fake')
    const big = onDisk('big.txt', 'x'.repeat(200 * 1024 + 1))
    const zip = dropped('big.zip', 'application/zip', Buffer.from([0x50, 0x4b, 3, 4, 0, 0, 0, 0]))
    for (const file of [pdf, big, zip]) await expect(buildCopilotSend('x', [file], chat)).rejects.toThrow('A Copilot chat takes images and text files only.')
  })

  it('a session still sends the same files by path', async () => {
    const note = onDisk('note.txt', 'plain')
    expect((await buildCopilotSend('x', [note], session)).attachments).toEqual([{ type: 'file', path: note.path }])
  })

  it('the chips say inline for both', async () => {
    const note = onDisk('note.txt', 'plain')
    const built = await buildCopilotSendWithNotes('x', [note, dropped('d.png', 'image/png', PNG)], chat)
    expect(built.files.map((f) => f.delivery)).toEqual(['inline', 'inline'])
  })
})

describe('buildCopilotSend', () => {
  it('a message without files is its text and no attachments', async () => {
    expect(await buildCopilotSend('hello', [], session)).toEqual({ prompt: 'hello', attachments: [] })
  })

  it('a path attachment becomes a native file attachment; the renderer kind is a hint and ignored', async () => {
    const note = onDisk('notes.txt', 'plain')
    const big = onDisk('paper.pdf', '%PDF-1.4 fake')
    expect(await buildCopilotSend('read', [note, big], session)).toEqual({
      prompt: 'read',
      attachments: [
        { type: 'file', path: note.path },
        { type: 'file', path: big.path }
      ]
    })
  })

  it('a path to a picture is a file attachment too, and is checked against the model', async () => {
    const shot = onDisk('shot.png', PNG)
    expect((await buildCopilotSend('look', [shot], session)).attachments).toEqual([{ type: 'file', path: shot.path }])
    await expect(buildCopilotSend('look', [shot], { chat: false, vision: false })).rejects.toThrow('This model does not read pictures.')
  })

  it('a pathless picture becomes a blob with its type; a pathless small text becomes a text blob', async () => {
    const shot = dropped('drop.png', 'image/png', PNG)
    const text = dropped('drop.txt', 'text/plain', 'hello there')
    expect((await buildCopilotSend('x', [shot, text], session)).attachments).toEqual([
      { type: 'blob', data: PNG.toString('base64'), mimeType: 'image/png' },
      { type: 'blob', data: Buffer.from('hello there').toString('base64'), mimeType: 'text/plain' }
    ])
  })

  it('a pathless image without vision is refused, with the picture text and not the path text', async () => {
    await expect(buildCopilotSend('x', [dropped('drop.png', 'image/png', PNG)], { chat: true, vision: false })).rejects.toThrow('This model does not read pictures.')
  })

  it('a pathless large binary is refused with the save-it-first text', async () => {
    const zip = dropped('big.zip', 'application/zip', Buffer.from([0x50, 0x4b, 3, 4, 0, 0, 0, 0]))
    await expect(buildCopilotSend('x', [zip], session)).rejects.toThrow('big.zip has no path on disk; save it first and attach the file.')
    const bigText = dropped('huge.txt', 'text/plain', 'x'.repeat(200 * 1024 + 1))
    await expect(buildCopilotSend('x', [bigText], session)).rejects.toThrow('huge.txt has no path on disk; save it first and attach the file.')
  })

  it('a path that is missing, relative or a folder fails before anything is sent', async () => {
    await expect(buildCopilotSend('x', [{ name: 'gone.txt', kind: 'text', path: join(dir, 'gone.txt') }], session)).rejects.toThrow('gone.txt was not found.')
    await expect(buildCopilotSend('x', [{ name: 'rel.txt', kind: 'text', path: 'rel.txt' }], session)).rejects.toThrow('rel.txt must be an absolute path.')
    await expect(buildCopilotSend('x', [{ name: 'd', kind: 'other', path: dir }], session)).rejects.toThrow('is a folder, not a file.')
  })

  it('a dropped file with a broken data URL is unreadable', async () => {
    await expect(buildCopilotSend('x', [{ name: 'a.txt', kind: 'text', dataUrl: 'not a data url' }], session)).rejects.toThrow('a.txt could not be read.')
  })

  it('the old data-URL string form is not a file Copilot can read and is skipped', async () => {
    expect(await buildCopilotSend('x', ['data:text/plain;base64,aGk='], session)).toEqual({ prompt: 'x', attachments: [] })
  })

  it('a pathless image without vision is refused in a chat too, before the files-only text', async () => {
    await expect(buildCopilotSend('x', [dropped('drop.png', 'image/png', PNG)], { chat: true, vision: false })).rejects.toThrow('This model does not read pictures.')
  })
  it('the notes for the chips say what each file became', async () => {
    const note = onDisk('notes.txt', 'plain')
    const shot = dropped('drop.png', 'image/png', PNG)
    const built = await buildCopilotSendWithNotes('x', [note, shot], session)
    expect(built.files).toEqual([
      { name: 'notes.txt', kind: 'text', size: 5, delivery: 'path' },
      { name: 'drop.png', kind: 'image', size: PNG.length, delivery: 'inline' }
    ])
  })
})

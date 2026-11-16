import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildCodexInput } from '../src/main/sessions/codex/attachments'

// Slice 68b, B7.3 (P11): the input of a Codex turn. Images by path, text files inlined, any other file as its path (refused in a chat).
let dir: string
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'claunes-codex-attach-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const file = (name: string, content: Buffer | string): { name: string; kind: 'other'; path: string } => {
  const path = join(dir, name)
  writeFileSync(path, content)
  return { name, kind: 'other', path }
}

describe('buildCodexInput', () => {
  it('a message without files is one text input', async () => {
    expect(await buildCodexInput('hello', [], { chat: false })).toEqual([{ type: 'text', text: 'hello', text_elements: [] }])
  })

  it('a .png becomes a localImage after the text', async () => {
    const png = file('shot.png', PNG)
    expect(await buildCodexInput('look', [png], { chat: false })).toEqual([
      { type: 'text', text: 'look', text_elements: [] },
      { type: 'localImage', path: png.path }
    ])
  })

  it('a .txt is inlined with its name; the renderer kind is a hint and ignored', async () => {
    const note = file('note.txt', 'line one\nline two')
    const [first, ...rest] = await buildCodexInput('read this', [note], { chat: true })
    expect(first).toEqual({ type: 'text', text: 'read this\n\n--- note.txt ---\nline one\nline two', text_elements: [] })
    expect(rest).toEqual([])
  })

  it('a .pdf becomes an "Attached file" line in a session and is refused in a chat', async () => {
    const pdf = file('paper.pdf', '%PDF-1.4 fake')
    expect(await buildCodexInput('see', [pdf], { chat: false })).toEqual([{ type: 'text', text: `see\n\nAttached file: ${pdf.path}`, text_elements: [] }])
    await expect(buildCodexInput('see', [pdf], { chat: true })).rejects.toThrow('A Codex chat takes images and text files only.')
  })

  it('a text file over the inline limit goes as a path in a session and is refused in a chat', async () => {
    const big = file('big.txt', 'x'.repeat(200 * 1024 + 1))
    expect(await buildCodexInput('', [big], { chat: false })).toEqual([{ type: 'text', text: `\n\nAttached file: ${big.path}`, text_elements: [] }])
    await expect(buildCodexInput('', [big], { chat: true })).rejects.toThrow('A Codex chat takes images and text files only.')
  })

  it('a file named .png that is not a PNG counts as another file', async () => {
    const fake = file('liar.png', 'not a picture')
    await expect(buildCodexInput('x', [fake], { chat: true })).rejects.toThrow('A Codex chat takes images and text files only.')
  })

  it('keeps the order: text files inline in the text, pictures after it, in the order given', async () => {
    const a = file('a.txt', 'A')
    const b = file('b.png', PNG)
    const c = file('c.md', 'C')
    const input = await buildCodexInput('go', [a, b, c], { chat: false })
    expect(input).toEqual([
      { type: 'text', text: 'go\n\n--- a.txt ---\nA\n\n--- c.md ---\nC', text_elements: [] },
      { type: 'localImage', path: b.path }
    ])
  })

  it('a dropped text file (bytes only) is inlined; a dropped picture has no path and is refused with a reason', async () => {
    const dropped = { name: 'drop.txt', kind: 'text' as const, dataUrl: `data:text/plain;base64,${Buffer.from('dropped').toString('base64')}` }
    expect((await buildCodexInput('hi', [dropped], { chat: true }))[0]).toEqual({ type: 'text', text: 'hi\n\n--- drop.txt ---\ndropped', text_elements: [] })
    const picture = { name: 'drop.png', kind: 'image' as const, dataUrl: `data:image/png;base64,${PNG.toString('base64')}` }
    await expect(buildCodexInput('hi', [picture], { chat: false })).rejects.toThrow('drop.png has no path on disk; add it with the file picker.')
    const droppedPdf = { name: 'drop.pdf', kind: 'pdf' as const, dataUrl: `data:application/pdf;base64,${Buffer.from('%PDF-1.4 x').toString('base64')}` }
    await expect(buildCodexInput('hi', [droppedPdf], { chat: true })).rejects.toThrow('A Codex chat takes images and text files only.')
    await expect(buildCodexInput('hi', [droppedPdf], { chat: false })).rejects.toThrow('drop.pdf has no path on disk; add it with the file picker.')
  })

  it('a missing file fails the whole send with the reason', async () => {
    await expect(buildCodexInput('x', [{ name: 'gone.txt', kind: 'text', path: join(dir, 'gone.txt') }], { chat: false })).rejects.toThrow('gone.txt was not found.')
  })
})

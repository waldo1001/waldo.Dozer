import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildUserMessage } from '../src/main/sessions/attachments'

/**
 * Slice 45a, B7 (P8, decision 332). The spec names this file `tests/chatAttachments.test.ts`, which already holds the renderer's
 * attachment checks (slice 07), so these live here.
 */

const dir = mkdtempSync(join(tmpdir(), 'claunes-chat-attach-'))
const zip = join(dir, 'archive.zip')
writeFileSync(zip, Buffer.from('PK\u0003\u0004 not really a zip'))
// 1x1 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const png = join(dir, 'dot.png')
writeFileSync(png, PNG)

const TEXT = "can't go into a chat: too large or not a supported type."

describe('buildUserMessage with inlineOnly (B7)', () => {
  it('a zip that would go by path is left out: no "Attached file:" line and one skipped reason', async () => {
    const built = await buildUserMessage('s1', 'look at this', [{ path: zip, name: 'archive.zip', kind: 'other' }], { inlineOnly: true })
    expect(JSON.stringify(built.message)).not.toContain('Attached file:')
    expect(built.message.message.content).toBe('look at this')
    expect(built.skipped).toEqual([`archive.zip ${TEXT}`])
    expect(built.files).toEqual([])
  })

  it('without the option the same zip still goes by path', async () => {
    const built = await buildUserMessage('s1', 'look at this', [{ path: zip, name: 'archive.zip', kind: 'other' }])
    expect(JSON.stringify(built.message)).toContain(`Attached file: ${JSON.stringify(zip).slice(1, -1)}`) // JSON escapes the backslashes of a Windows path
    expect(built.skipped).toEqual([])
  })

  it('empty text and only a zip: rejects, so the renderer can restore the message', async () => {
    await expect(buildUserMessage('s1', '', [{ path: zip, name: 'archive.zip', kind: 'other' }], { inlineOnly: true })).rejects.toThrow('None of these files can go into a chat: too large or not a supported type.')
  })

  it('a PNG with inlineOnly still gives an image block, next to a zip that is skipped', async () => {
    const built = await buildUserMessage(
      's1',
      '',
      [
        { path: png, name: 'dot.png', kind: 'image' },
        { path: zip, name: 'archive.zip', kind: 'other' }
      ],
      { inlineOnly: true }
    )
    const content = built.message.message.content
    expect(Array.isArray(content) && content.some((b) => b.type === 'image')).toBe(true)
    expect(built.files).toEqual([{ name: 'dot.png', kind: 'image', size: PNG.length, delivery: 'inline' }])
    expect(built.skipped).toEqual([`archive.zip ${TEXT}`])
  })

  it('a dropped file that cannot go inline is refused with the same text', async () => {
    const dataUrl = `data:application/zip;base64,${Buffer.from('PK\u0003\u0004 zip').toString('base64')}`
    const built = await buildUserMessage('s1', 'here', [{ name: 'dropped.zip', kind: 'other', dataUrl }], { inlineOnly: true })
    expect(built.skipped).toEqual([`dropped.zip ${TEXT}`])
    expect(built.message.message.content).toBe('here')
  })
})

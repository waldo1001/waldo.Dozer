import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { isGrantedPath, pickFiles } from '../src/main/sessions/pickFiles'
import { MAX_ATTACHMENT_DATA_URL_LENGTH, parseAttachments, parseNewSessionRequest } from '../src/main/sessions/validate'

let dir = ''
const at = (name: string): string => join(dir, name)
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'claunes-pick-'))
  writeFileSync(at('a.txt'), 'hello')
  writeFileSync(at('c.txt'), 'only for the grant test')
  writeFileSync(at('b.zip'), Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]))
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('pickFiles', () => {
  it('opens the native dialog with multiple selection and returns path, name, size and kind', async () => {
    const showOpenDialog = vi.fn(async () => ({ canceled: false, filePaths: [at('a.txt'), at('b.zip')] }))
    const files = await pickFiles({ env: {}, showOpenDialog })
    expect(showOpenDialog).toHaveBeenCalledWith(expect.objectContaining({ properties: expect.arrayContaining(['openFile', 'multiSelections']) }))
    expect(files).toEqual([
      { path: at('a.txt'), name: 'a.txt', size: 5, kind: 'text' },
      { path: at('b.zip'), name: 'b.zip', size: 8, kind: 'other' }
    ])
  })
  it('returns an empty list when the dialog is cancelled', async () => {
    expect(await pickFiles({ env: {}, showOpenDialog: async () => ({ canceled: true, filePaths: [] }) })).toEqual([])
  })
  it('leaves out a picked path that is not a readable file', async () => {
    const files = await pickFiles({ env: {}, showOpenDialog: async () => ({ canceled: false, filePaths: [dir, at('a.txt')] }) })
    expect(files.map((f) => f.name)).toEqual(['a.txt'])
  })
  it('CLAUNES_FAKE_PICK is used only when CLAUNES_FAKE_SDK=1 and then no dialog opens', async () => {
    const showOpenDialog = vi.fn(async () => ({ canceled: true, filePaths: [] }))
    const fake = await pickFiles({ env: { CLAUNES_FAKE_SDK: '1', CLAUNES_FAKE_PICK: `${at('a.txt')},${at('b.zip')}` }, showOpenDialog })
    expect(fake.map((f) => f.name)).toEqual(['a.txt', 'b.zip'])
    expect(showOpenDialog).not.toHaveBeenCalled()
    const real = await pickFiles({ env: { CLAUNES_FAKE_PICK: at('a.txt') }, showOpenDialog })
    expect(real).toEqual([])
    expect(showOpenDialog).toHaveBeenCalledTimes(1)
  })
  it('grants exactly the picked paths, so only those can be read later', async () => {
    expect(isGrantedPath(at('c.txt'))).toBe(false)
    await pickFiles({ env: {}, showOpenDialog: async () => ({ canceled: false, filePaths: [at('c.txt')] }) })
    expect(isGrantedPath(at('c.txt'))).toBe(true)
    expect(isGrantedPath(at('d.txt'))).toBe(false)
    expect(isGrantedPath('/etc/passwd')).toBe(false)
  })
})

describe('parseAttachments (old strings and new objects)', () => {
  const granted = (path: string): boolean => path === '/work/ok.txt'
  it('still accepts data URL strings and still refuses other strings and big ones', () => {
    expect(parseAttachments(undefined)).toEqual([])
    expect(parseAttachments(['data:image/png;base64,AAAA'])).toEqual(['data:image/png;base64,AAAA'])
    expect(() => parseAttachments(['/etc/passwd'])).toThrow(/data URLs/)
    expect(() => parseAttachments(['data:image/png;base64,' + 'A'.repeat(MAX_ATTACHMENT_DATA_URL_LENGTH)])).toThrow(/5 MB/)
  })
  it('accepts a path object that was picked', () => {
    expect(parseAttachments([{ path: '/work/ok.txt', name: 'ok.txt', kind: 'text' }], granted)).toEqual([{ path: '/work/ok.txt', name: 'ok.txt', kind: 'text' }])
  })
  it('refuses a path that was never picked, and every path without a grant check', () => {
    expect(() => parseAttachments([{ path: '/etc/passwd', name: 'passwd', kind: 'text' }], granted)).toThrow(/not picked/)
    expect(() => parseAttachments([{ path: '/work/ok.txt', name: 'ok.txt', kind: 'text' }])).toThrow(/not picked/)
  })
  it('refuses a relative path, an unknown kind and a missing name', () => {
    const all = (): boolean => true
    expect(() => parseAttachments([{ path: 'rel.txt', name: 'rel.txt', kind: 'text' }], all)).toThrow()
    expect(() => parseAttachments([{ path: '/work/ok.txt', name: 'ok.txt', kind: 'video' }], all)).toThrow()
    expect(() => parseAttachments([{ path: '/work/ok.txt', kind: 'text' }], all)).toThrow()
  })
  it('accepts a dropped file object with a data URL and refuses an object with neither path nor data URL', () => {
    const drop = { dataUrl: 'data:image/png;base64,AAAA', name: 'd.png', kind: 'image' }
    expect(parseAttachments([drop])).toEqual([drop])
    expect(() => parseAttachments([{ name: 'x', kind: 'text' }])).toThrow()
    expect(() => parseAttachments([{ dataUrl: 'data:image/png;base64,' + 'A'.repeat(MAX_ATTACHMENT_DATA_URL_LENGTH), name: 'd.png', kind: 'image' }])).toThrow(/5 MB/)
  })
  it('a session request carries the new objects too', () => {
    const drop = { dataUrl: 'data:text/plain;base64,aGk=', name: 'a.txt', kind: 'text' }
    expect(parseNewSessionRequest({ profileId: 'p', projectPath: '/tmp/x', firstMessage: 'hi', attachments: [drop] }).attachments).toEqual([drop])
  })
})

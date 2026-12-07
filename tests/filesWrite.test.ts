import * as nodeFs from 'node:fs'
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createFilesService, type FilesService } from '../src/main/files/service'
import type { ChatEvent, FileWriteBase, FilePreview, SessionSummary } from '../src/shared/contracts'

/**
 * Slice 153a: `files.write` and the `edit` member of a text preview. Everything lives in a temp dir with a fake home and a fake
 * CLAUNES_HOME; nothing here reads a real config dir.
 */

const NOT_PART = 'not part of this session'
let root: string
let home: string
let claunesHome: string
let project: string
let outside: string
let accountDir: string
let n = 0

beforeAll(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-files-write-')))
  home = join(root, 'home')
  claunesHome = join(root, 'claunes')
  project = join(root, 'proj')
  outside = join(root, 'outside')
  accountDir = join(project, 'acct', 'claude')
  for (const dir of [home, claunesHome, project, outside, accountDir]) mkdirSync(dir, { recursive: true })
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

const assistant = (...paths: string[]): ChatEvent => ({
  type: 'assistant_message',
  messageId: 'm',
  blocks: [{ type: 'text', text: paths.map((p) => `see \`${p}\``).join(' and ') }],
  model: 'm',
  at: '2026-12-07T00:00:00.000Z'
})

function svc(opts: { mentions?: string[]; chat?: boolean; fs?: typeof nodeFs; accounts?: Array<{ configDir: string }> } = {}): FilesService {
  const mentions = opts.mentions ?? []
  return createFilesService({
    manager: { list: () => [{ id: 's1', projectPath: project } as SessionSummary], loadEvents: async () => (mentions.length ? [assistant(...mentions)] : []) },
    accounts: () => opts.accounts ?? [],
    isChat: () => opts.chat === true,
    home,
    claunesHome,
    shell: { openPath: async () => '', showItemInFolder: () => undefined },
    fs: opts.fs ?? nodeFs,
    watch: () => ({ close: () => undefined }),
    emit: () => undefined
  })
}

function file(content: string | Buffer, dir = project): string {
  const path = join(dir, `f${++n}.txt`)
  writeFileSync(path, content)
  return path
}

async function edit(path: string, service = svc()): Promise<Extract<FilePreview, { kind: 'text' }>> {
  const p = await service.read('s1', path)
  if (p.kind !== 'text') throw new Error('expected text')
  return p
}

function base(p: Extract<FilePreview, { kind: 'text' }>, extra: Partial<FileWriteBase> = {}): FileWriteBase {
  if (!p.edit?.editable) throw new Error('expected an editable file')
  return { version: p.edit.version, eol: p.edit.eol, bom: p.edit.bom, overwrite: false, ...extra }
}

describe('files.read: edit', () => {
  it('a text file of the project is editable with its version', async () => {
    const path = file('one\ntwo\n')
    const st = statSync(path)
    const p = await edit(path)
    expect(p.edit).toEqual({ editable: true, eol: 'lf', bom: false, version: `${st.size}:${st.mtimeMs}` })
  })
  it('an executable file is editable (P8)', async () => {
    const path = file('#!/bin/sh\necho hi\n')
    chmodSync(path, 0o755)
    expect((await edit(path)).edit).toMatchObject({ editable: true })
  })
  it('an empty file is editable', async () => {
    const path = file('')
    expect((await edit(path)).edit).toMatchObject({ editable: true, eol: 'lf', bom: false })
  })
  it('a file of 1,048,577 bytes gets the size reason', async () => {
    const path = file('a'.repeat(1_048_577))
    expect((await edit(path)).edit).toEqual({ editable: false, reason: 'This file is larger than 1 MB, so it cannot be edited here.' })
  })
  it('invalid UTF-8 after the sniffed first 4 KB gets the UTF-8 reason', async () => {
    // looksLikeText samples the first 4096 bytes, so an invalid byte there makes the file binary (no edit, see the next test); later it reaches the text variant.
    const path = file(Buffer.concat([Buffer.from('a'.repeat(5000)), Buffer.from([0xff]), Buffer.from('b')]))
    expect((await edit(path)).edit).toEqual({ editable: false, reason: 'This file is not valid UTF-8, so editing it here could damage it.' })
  })
  it('bytes 61 ff 62 read as binary: no text result, so no edit', async () => {
    const path = file(Buffer.from([0x61, 0xff, 0x62]))
    expect(await svc().read('s1', path)).toMatchObject({ kind: 'none', reason: 'binary' })
  })
  it('a NUL after the first 8 KB gets the not-text reason', async () => {
    const path = file(Buffer.concat([Buffer.from('a'.repeat(9000)), Buffer.from([0]), Buffer.from('b')]))
    expect((await edit(path)).edit).toEqual({ editable: false, reason: 'This file is not text, so it cannot be edited here.' })
  })
  it('a lone CR gets the old-Mac reason', async () => {
    const path = file('a\rb\n')
    expect((await edit(path)).edit).toEqual({ editable: false, reason: 'This file has old Mac line endings (CR only), so it cannot be edited here.' })
  })
  it('CRLF and BOM are detected', async () => {
    const crlf = file('x\r\ny\r\n')
    expect((await edit(crlf)).edit).toMatchObject({ editable: true, eol: 'crlf', bom: false })
    const bom = file('﻿hello\n')
    expect((await edit(bom)).edit).toMatchObject({ editable: true, eol: 'lf', bom: true })
  })
  it('a file outside the project that a message mentioned is read-only with the project reason', async () => {
    const path = file('outside text\n', outside)
    const p = await edit(path, svc({ mentions: [path] }))
    expect(p.outsideProject).toBe(true)
    expect(p.edit).toEqual({ editable: false, reason: 'Only files of the project can be edited here.' })
  })
})

describe('files.write', () => {
  it('writes in place and answers the version a fresh read shows', async () => {
    const path = file('one\ntwo\n')
    const p = await edit(path)
    const result = await svc().write('s1', path, 'ONE\ntwo\n', base(p))
    expect(result).toMatchObject({ ok: true })
    expect(readFileSync(path, 'utf8')).toBe('ONE\ntwo\n')
    const fresh = await edit(path)
    if (!result.ok || !fresh.edit?.editable) throw new Error('expected ok')
    expect(result.version).toBe(fresh.edit.version)
  })
  it('keeps CRLF', async () => {
    const path = file('a\r\nb\r\n')
    const p = await edit(path)
    expect(p.edit).toMatchObject({ eol: 'crlf' })
    await svc().write('s1', path, 'x\ny\n', base(p))
    expect([...readFileSync(path)]).toEqual([...Buffer.from('x\r\ny\r\n')])
  })
  it('keeps the BOM', async () => {
    const path = file('﻿old\n')
    const p = await edit(path)
    expect(p.edit).toMatchObject({ bom: true })
    await svc().write('s1', path, 'new\n', base(p))
    const bytes = readFileSync(path)
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    expect(bytes.subarray(3).toString('utf8')).toBe('new\n')
  })
  it('a file changed after the read resolves changed and stays as it is; overwrite writes', async () => {
    const path = file('first\n')
    const p = await edit(path)
    writeFileSync(path, 'other text\n')
    const later = new Date(Date.now() + 1000)
    utimesSync(path, later, later)
    const refused = await svc().write('s1', path, 'mine\n', base(p))
    expect(refused).toEqual({ ok: false, reason: 'changed' })
    expect(readFileSync(path, 'utf8')).toBe('other text\n')
    const forced = await svc().write('s1', path, 'mine\n', base(p, { overwrite: true }))
    expect(forced).toMatchObject({ ok: true })
    expect(readFileSync(path, 'utf8')).toBe('mine\n')
  })
  it('a deleted file resolves missing and creates nothing', async () => {
    const path = file('x\n')
    const p = await edit(path)
    rmSync(path)
    expect(await svc().write('s1', path, 'y\n', base(p))).toEqual({ ok: false, reason: 'missing' })
    expect(existsSync(path)).toBe(false)
  })
  it.skipIf(process.platform === 'win32')('keeps the mode and the inode and leaves no temp file (POSIX modes)', async () => {
    const dir = join(project, `d${++n}`)
    mkdirSync(dir)
    const path = file('#!/bin/sh\n', dir)
    chmodSync(path, 0o755)
    const before = statSync(path)
    const listing = readdirSync(dir)
    const p = await edit(path)
    await svc().write('s1', path, '#!/bin/sh\necho changed\n', base(p))
    const after = statSync(path)
    expect(after.mode & 0o777).toBe(0o755)
    expect(after.ino).toBe(before.ino)
    expect(readdirSync(dir)).toEqual(listing)
  })
  it('rejects a refused location: a project .credentials.json and a file in an account config dir', async () => {
    const cred = join(project, '.credentials.json')
    writeFileSync(cred, 'TOKEN\n')
    const inAccount = join(accountDir, 'settings.json')
    writeFileSync(inAccount, 'ACCOUNT\n')
    const b: FileWriteBase = { version: '1:1', eol: 'lf', bom: false, overwrite: true }
    const service = svc({ accounts: [{ configDir: accountDir }] })
    await expect(service.write('s1', cred, 'x', b)).rejects.toThrow(NOT_PART)
    await expect(service.write('s1', inAccount, 'x', b)).rejects.toThrow(NOT_PART)
    expect(readFileSync(cred, 'utf8')).toBe('TOKEN\n')
    expect(readFileSync(inAccount, 'utf8')).toBe('ACCOUNT\n')
  })
  it('rejects a file outside the project that a message mentioned', async () => {
    const path = file('outside\n', outside)
    const b: FileWriteBase = { version: '1:1', eol: 'lf', bom: false, overwrite: true }
    await expect(svc({ mentions: [path] }).write('s1', path, 'x', b)).rejects.toThrow(NOT_PART)
    expect(readFileSync(path, 'utf8')).toBe('outside\n')
  })
  it.skipIf(process.platform === 'win32')('a link to another project file writes the target and stays a link (links need a privilege on Windows)', async () => {
    const target = file('target\n')
    const link = join(project, `l${++n}.txt`)
    symlinkSync(target, link)
    const p = await edit(link)
    expect(p.edit).toMatchObject({ editable: true })
    expect(await svc().write('s1', link, 'changed\n', base(p))).toMatchObject({ ok: true })
    expect(readFileSync(target, 'utf8')).toBe('changed\n')
    expect(lstatSync(link).isSymbolicLink()).toBe(true)
  })
  it.skipIf(process.platform === 'win32')('a link to a file outside the project is refused and the target is untouched', async () => {
    const target = file('outside target\n', outside)
    const link = join(project, `l${++n}.txt`)
    symlinkSync(target, link)
    const b: FileWriteBase = { version: '1:1', eol: 'lf', bom: false, overwrite: true }
    await expect(svc().write('s1', link, 'x', b)).rejects.toThrow(NOT_PART)
    expect(readFileSync(target, 'utf8')).toBe('outside target\n')
  })
  it('a chat has no files', async () => {
    const path = file('x\n')
    const b: FileWriteBase = { version: '1:1', eol: 'lf', bom: false, overwrite: true }
    await expect(svc({ chat: true }).write('s1', path, 'y', b)).rejects.toThrow('A chat has no files.')
  })
  it('over 1 MB is refused before the file is touched; exactly 1,048,576 bytes is written', async () => {
    const path = file('small\n')
    const p = await edit(path)
    await expect(svc().write('s1', path, 'x'.repeat(1_048_577), base(p))).rejects.toThrow('This file would be larger than 1 MB, so it cannot be saved here.')
    expect(readFileSync(path, 'utf8')).toBe('small\n')
    const result = await svc().write('s1', path, 'x'.repeat(1_048_576), base(p))
    expect(result).toMatchObject({ ok: true })
    expect(statSync(path).size).toBe(1_048_576)
  })
  it('a failed write restores the old text and says the disk is full', async () => {
    const path = file('old text\n')
    const p = await edit(path)
    let calls = 0
    const failing = {
      ...nodeFs,
      writeSync: ((...args: Parameters<typeof nodeFs.writeSync>) => {
        calls++
        if (calls === 1) throw Object.assign(new Error('no space'), { code: 'ENOSPC' })
        return (nodeFs.writeSync as (...a: unknown[]) => number)(...args)
      }) as typeof nodeFs.writeSync
    } as typeof nodeFs
    await expect(svc({ fs: failing }).write('s1', path, 'new text that is longer\n', base(p))).rejects.toThrow('The disk is full.')
    expect(readFileSync(path, 'utf8')).toBe('old text\n')
  })
  it.skipIf(process.platform === 'win32')('a file without write permission says so and stays untouched (POSIX modes)', async () => {
    if (process.getuid?.() === 0) return // root writes through 0444
    const path = file('locked\n')
    const p = await edit(path)
    chmodSync(path, 0o444)
    await expect(svc().write('s1', path, 'x\n', base(p))).rejects.toThrow('You do not have permission to write this file.')
    expect(readFileSync(path, 'utf8')).toBe('locked\n')
  })
})

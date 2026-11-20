import * as nodeFs from 'node:fs'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createFilesService } from '../src/main/files/service'
import type { SessionSummary } from '../src/shared/contracts'

let root: string
let project: string

beforeAll(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-files-preview-')))
  project = join(root, 'proj')
  mkdirSync(project, { recursive: true })
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

const svc = () =>
  createFilesService({
    manager: { list: () => [{ id: 's1', projectPath: project } as SessionSummary], loadEvents: async () => [] },
    accounts: () => [],
    home: join(root, 'home'),
    claunesHome: join(root, 'ch'),
    shell: { openPath: async () => '', showItemInFolder: () => undefined },
    fs: nodeFs,
    watch: () => ({ close: () => undefined }),
    emit: () => undefined
  })

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')

describe('files.read', () => {
  it('text', async () => {
    writeFileSync(join(project, 'a.ts'), 'const a = 1\nconst b = 2\n')
    const p = await svc().read('s1', join(project, 'a.ts'))
    expect(p).toMatchObject({ kind: 'text', text: 'const a = 1\nconst b = 2\n', truncated: false, language: 'ts', outsideProject: false, openable: true, size: 24 })
  })
  it('a 2 MB file is cut at a line end at or under 1 MB and flagged truncated', async () => {
    const line = 'x'.repeat(99) + '\n'
    writeFileSync(join(project, 'big.log'), line.repeat(20_972)) // ~2 MB
    const p = await svc().read('s1', join(project, 'big.log'))
    if (p.kind !== 'text') throw new Error('expected text')
    expect(p.truncated).toBe(true)
    expect(p.text.length).toBeLessThanOrEqual(1024 * 1024)
    expect(p.text.endsWith('\n')).toBe(true)
    expect(p.text.length % 100).toBe(0)
    expect(p.size).toBe(2_097_200)
  })
  it('a NUL file is binary', async () => {
    writeFileSync(join(project, 'nul.dat'), Buffer.from([1, 2, 0, 3, 0, 0]))
    expect(await svc().read('s1', join(project, 'nul.dat'))).toMatchObject({ kind: 'none', reason: 'binary' })
  })
  it('a PDF is binary even when its bytes are text', async () => {
    writeFileSync(join(project, 'd.pdf'), '%PDF-1.4\n1 0 obj\n<<>>\nendobj\n')
    expect(await svc().read('s1', join(project, 'd.pdf'))).toMatchObject({ kind: 'none', reason: 'binary' })
  })
  it('a png is an image with a data URL', async () => {
    writeFileSync(join(project, 'i.png'), PNG)
    const p = await svc().read('s1', join(project, 'i.png'))
    expect(p.kind).toBe('image')
    if (p.kind === 'image') expect(p.dataUrl.startsWith('data:image/png;base64,')).toBe(true)
  })
  it('a text svg is an image', async () => {
    writeFileSync(join(project, 's.svg'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>')
    const p = await svc().read('s1', join(project, 's.svg'))
    expect(p.kind).toBe('image')
    if (p.kind === 'image') expect(p.dataUrl.startsWith('data:image/svg+xml;base64,')).toBe(true)
  })
  it('PNG bytes under another extension are an image (F6: the bytes decide)', async () => {
    writeFileSync(join(project, 'foo.dat'), PNG)
    const p = await svc().read('s1', join(project, 'foo.dat'))
    expect(p.kind).toBe('image')
    if (p.kind === 'image') expect(p.dataUrl.startsWith('data:image/png;base64,')).toBe(true)
  })
  it('text under a binary extension is text (F6: a PEM .key, a .bin that holds text)', async () => {
    writeFileSync(join(project, 'cert.key'), '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n')
    writeFileSync(join(project, 'notes.bin'), 'plain words\n')
    expect(await svc().read('s1', join(project, 'cert.key'))).toMatchObject({ kind: 'text', text: expect.stringContaining('BEGIN PRIVATE KEY') })
    expect(await svc().read('s1', join(project, 'notes.bin'))).toMatchObject({ kind: 'text', text: 'plain words\n' })
  })
  it('a real binary under a text extension stays binary, and a .png that is not a PNG but text is text', async () => {
    writeFileSync(join(project, 'bin.txt'), Buffer.from([0, 1, 2, 3, 0, 0, 0, 9]))
    writeFileSync(join(project, 'fake.png'), 'not really a png\n')
    expect(await svc().read('s1', join(project, 'bin.txt'))).toMatchObject({ kind: 'none', reason: 'binary' })
    expect(await svc().read('s1', join(project, 'fake.png'))).toMatchObject({ kind: 'text' })
  })
  it('an 11 MB png is too_large', async () => {
    writeFileSync(join(project, 'huge.png'), Buffer.concat([PNG, Buffer.alloc(11 * 1024 * 1024)]))
    expect(await svc().read('s1', join(project, 'huge.png'))).toMatchObject({ kind: 'none', reason: 'too_large' })
  })
  it('missing is missing, a directory is a folder (slice 91)', async () => {
    expect(await svc().read('s1', join(project, 'nope.txt'))).toMatchObject({ kind: 'none', reason: 'missing' })
    mkdirSync(join(project, 'dir'), { recursive: true })
    expect(await svc().read('s1', join(project, 'dir'))).toMatchObject({ kind: 'none', reason: 'folder' })
  })
  it('markdown has language markdown', async () => {
    writeFileSync(join(project, 'README.md'), '# hi\n')
    expect(await svc().read('s1', join(project, 'README.md'))).toMatchObject({ kind: 'text', language: 'markdown' })
  })
  it('an empty file is empty text', async () => {
    writeFileSync(join(project, 'empty.txt'), '')
    expect(await svc().read('s1', join(project, 'empty.txt'))).toMatchObject({ kind: 'text', text: '', truncated: false })
  })
  it('a relative ref resolves against the project and the preview path is absolute', async () => {
    const p = await svc().read('s1', 'a.ts')
    expect(p.path).toBe(join(project, 'a.ts'))
  })
  it('a path with a NUL is refused', async () => {
    await expect(svc().read('s1', join(project, 'a\0b'))).rejects.toThrow()
  })
})

describe('files.list', () => {
  it('folders first, then by name case-insensitively; .git omitted; dotfiles shown', async () => {
    const dir = join(project, 'tree')
    mkdirSync(join(dir, 'zdir'), { recursive: true })
    mkdirSync(join(dir, 'Adir'), { recursive: true })
    mkdirSync(join(dir, '.git'), { recursive: true })
    for (const f of ['b.txt', 'A.txt', '.env']) writeFileSync(join(dir, f), 'x')
    const listing = await svc().list('s1', dir)
    expect(listing.entries.map((e) => `${e.kind}:${e.name}`)).toEqual(['dir:Adir', 'dir:zdir', 'file:.env', 'file:A.txt', 'file:b.txt'])
    expect(listing.truncated).toBe(false)
    expect(listing.entries.find((e) => e.name === 'A.txt')).toMatchObject({ path: join(dir, 'A.txt'), size: 1, locked: false })
  })
  it('more than 5,000 entries: the first 5,000, truncated, with the total', async () => {
    const dir = join(project, 'many')
    mkdirSync(dir, { recursive: true })
    for (let i = 0; i < 5003; i++) writeFileSync(join(dir, `f${String(i).padStart(5, '0')}`), '')
    const listing = await svc().list('s1', dir)
    expect(listing.entries).toHaveLength(5000)
    expect(listing.truncated).toBe(true)
    expect(listing.total).toBe(5003)
  }, 60_000)
  it('listing a file, or a path outside the project, throws', async () => {
    await expect(svc().list('s1', join(project, 'a.ts'))).rejects.toThrow(/not a directory/i)
    await expect(svc().list('s1', root)).rejects.toThrow(/not part of this session/i)
  })
})

describe('files.environment', () => {
  it('reads the branch from .git/HEAD without running git', async () => {
    mkdirSync(join(project, '.git'), { recursive: true })
    writeFileSync(join(project, '.git', 'HEAD'), 'ref: refs/heads/main\n')
    expect(await svc().environment('s1')).toMatchObject({ projectPath: project, branch: 'main' })
  })
})

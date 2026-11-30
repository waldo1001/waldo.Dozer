import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { listFolders } from '../src/main/remote/listFolders'
import { classOf } from '../src/shared/remoteClasses'

// Remote access is Mac-only (slice 122 P23): '/' paths. Skipped on Windows only; the Mac runs it (slice 124).
const macOnly = process.platform === 'win32'

let tmp: string
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'claunes-listfolders-'))
})
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true })
})

const deps = (refused: string[] = []): { home: string; refusedRoots(): string[] } => ({ home: tmp, refusedRoots: () => refused })

describe('listFolders (122e, B5.1)', () => {
  it.skipIf(macOnly)('lists the sub-folders sorted without case, hides dot folders and files, marks repos', async () => {
    for (const name of ['b', 'A', '.hidden', 'c']) mkdirSync(join(tmp, name))
    mkdirSync(join(tmp, 'c', '.git'))
    writeFileSync(join(tmp, 'f'), 'x')
    const out = await listFolders(tmp, deps())
    expect(out.folders.map((f) => f.name)).toEqual(['A', 'b', 'c'])
    expect(out.folders.map((f) => f.isRepo)).toEqual([false, false, true])
    expect(out.folders[0]?.path.endsWith('/A')).toBe(true)
    expect(out.path).toBe(realpathSync(tmp))
    expect(out.parent).toBe(dirname(realpathSync(tmp)))
    expect(out.more).toBe(false)
  })

  it('a refused folder, a missing path and a file are not available; null lists the home', async () => {
    mkdirSync(join(tmp, 'A'))
    mkdirSync(join(tmp, 'B'))
    writeFileSync(join(tmp, 'f'), 'x')
    const refused = deps([join(tmp, 'A')])
    await expect(listFolders(join(tmp, 'A'), refused)).rejects.toThrow('That folder is not available.')
    await expect(listFolders(join(tmp, 'nope'), refused)).rejects.toThrow('That folder is not available.')
    await expect(listFolders(join(tmp, 'f'), refused)).rejects.toThrow('That folder is not available.')
    const home = await listFolders(null, refused)
    expect(home.folders.map((f) => f.name)).toEqual(['A', 'B'])
  })

  it('a path inside a refused folder is refused too, and the parent of / is null', async () => {
    mkdirSync(join(tmp, 'A', 'inner'), { recursive: true })
    await expect(listFolders(join(tmp, 'A', 'inner'), deps([join(tmp, 'A')]))).rejects.toThrow('That folder is not available.')
    expect((await listFolders('/', deps())).parent).toBeNull()
  })

  it.skipIf(macOnly)('a folder whose device and inode match a refused root is refused whatever its name (item 6)', async () => {
    mkdirSync(join(tmp, 'A'))
    mkdirSync(join(tmp, 'alias'))
    mkdirSync(join(tmp, 'other'))
    // A fake identity: `alias` is the same directory as `A` (a hard-to-guess spelling the name check misses).
    const idOf = (path: string): string | null => (path.endsWith('/A') || path.endsWith('/alias') ? 'dev:1' : path.endsWith('/other') ? 'dev:2' : null)
    const withIds = { ...deps([join(tmp, 'A')]), idOf }
    await expect(listFolders(join(tmp, 'alias'), withIds)).rejects.toThrow('That folder is not available.')
    await expect(listFolders(join(tmp, 'other'), withIds)).resolves.toMatchObject({ folders: [] })
    // a path whose identity cannot be told fails closed
    const broken = {
      ...deps([join(tmp, 'A')]),
      idOf: (path: string): string | null => {
        if (path.endsWith('/other')) throw new Error('EIO')
        return path.endsWith('/A') ? 'dev:1' : null
      }
    }
    await expect(listFolders(join(tmp, 'other'), broken)).rejects.toThrow('That folder is not available.')
  })

  it('501 folders give 500 entries and more', async () => {
    for (let i = 0; i < 501; i++) mkdirSync(join(tmp, `d${String(i).padStart(3, '0')}`))
    const out = await listFolders(tmp, deps())
    expect(out.folders).toHaveLength(500)
    expect(out.more).toBe(true)
  })
})

describe('classes of the 122e calls (B4)', () => {
  it('listFolders goes to the host, pickFilesByValue stays on this Mac', () => {
    expect(classOf('sessions:listFolders')).toBe('forwarded')
    expect(classOf('sessions:pickFilesByValue')).toBe('local')
    expect(classOf('sessions:pickFiles')).toBe('off')
  })
})

describe('contracts layout (item 3)', () => {
  it('the 122e types do not sit between the Decision 79 comment and AttachmentKind', () => {
    const text = readFileSync(join(__dirname, '..', 'src', 'shared', 'contracts.ts'), 'utf8')
    const at = text.indexOf('Decision 79 (add-only): what a chat attachment is')
    const rest = text.slice(text.indexOf('*/', at) + 2).trimStart()
    expect(rest.startsWith('export type AttachmentKind')).toBe(true)
  })
})

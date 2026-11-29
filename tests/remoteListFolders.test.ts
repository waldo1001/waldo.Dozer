import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { listFolders } from '../src/main/remote/listFolders'
import { classOf } from '../src/shared/remoteClasses'

let tmp: string
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'claunes-listfolders-'))
})
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true })
})

const deps = (refused: string[] = []): { home: string; refusedRoots(): string[] } => ({ home: tmp, refusedRoots: () => refused })

describe('listFolders (122e, B5.1)', () => {
  it('lists the sub-folders sorted without case, hides dot folders and files, marks repos', async () => {
    for (const name of ['b', 'A', '.hidden', 'c']) mkdirSync(join(tmp, name))
    mkdirSync(join(tmp, 'c', '.git'))
    writeFileSync(join(tmp, 'f'), 'x')
    const out = await listFolders(tmp, deps())
    expect(out.folders.map((f) => f.name)).toEqual(['A', 'b', 'c'])
    expect(out.folders.map((f) => f.isRepo)).toEqual([false, false, true])
    expect(out.folders[0]?.path.endsWith('/A')).toBe(true)
    expect(out.parent).toBe(dirname(out.path))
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

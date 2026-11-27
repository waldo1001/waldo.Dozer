import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { archiveDirFor, copyOne } from '../src/main/archive/copy/copier'
import { Manifest } from '../src/main/archive/copy/manifest'
import { append, line, setMtime, useScratch, write } from './archiveCopy.helpers'

const s = useScratch()
let n = 0
async function setup() {
  const base = join(s.dir(), `c${++n}`)
  const src = join(base, 'cfg', 'projects', 'slug', 'a.jsonl')
  const arch = join(base, 'archive', 'p1', 'projects', 'slug')
  const manifest = await Manifest.load(join(base, 'archive', 'manifest.json'))
  return { base, src, arch, manifest }
}

describe('copyOne', () => {
  it('copies a new file, then skips it while nothing changed', async () => {
    const { src, arch, manifest } = await setup()
    write(src, line(1, 5000))
    expect((await copyOne(src, arch, manifest)).kind).toBe('first')
    expect(readFileSync(join(arch, 'a.jsonl'))).toEqual(readFileSync(src))
    expect((await copyOne(src, arch, manifest)).kind).toBe('skip')
    expect(manifest.last(src)?.version).toBe(1)
  })

  it('appends exactly the new bytes over three growth steps and ends identical', async () => {
    const { src, arch, manifest } = await setup()
    write(src, line(1, 5000))
    await copyOne(src, arch, manifest)
    for (let i = 2; i <= 4; i++) {
      append(src, line(i, 2000))
      const sizeBefore = statSync(join(arch, 'a.jsonl')).size
      const d = await copyOne(src, arch, manifest)
      expect(d.kind).toBe('append')
      expect(statSync(join(arch, 'a.jsonl')).size - sizeBefore).toBe(line(i, 2000).length)
    }
    expect(readFileSync(join(arch, 'a.jsonl'))).toEqual(readFileSync(src))
    expect(readdirSync(arch)).toEqual(['a.jsonl'])
    expect(manifest.entries(src)).toHaveLength(1)
    expect(manifest.last(src)?.bytesCopied).toBe(statSync(src).size)
  })

  it('a rewritten shorter source yields .v2 and keeps the old copy intact', async () => {
    const { src, arch, manifest } = await setup()
    write(src, line(1, 5000) + line(2, 5000))
    await copyOne(src, arch, manifest)
    const original = readFileSync(join(arch, 'a.jsonl'))
    write(src, line(9, 100))
    expect((await copyOne(src, arch, manifest)).kind).toBe('new_version')
    expect(readFileSync(join(arch, 'a.jsonl'))).toEqual(original)
    expect(readFileSync(join(arch, 'a.v2.jsonl'))).toEqual(readFileSync(src))
    expect(manifest.last(src)?.version).toBe(2)
    // And further growth now appends to v2, not v1.
    append(src, line(10, 100))
    expect((await copyOne(src, arch, manifest)).kind).toBe('append')
    expect(readFileSync(join(arch, 'a.v2.jsonl'))).toEqual(readFileSync(src))
    expect(readFileSync(join(arch, 'a.jsonl'))).toEqual(original)
  })

  it('a longer source whose leading bytes differ is a new version, not an append', async () => {
    const { src, arch, manifest } = await setup()
    write(src, line(1, 5000))
    await copyOne(src, arch, manifest)
    const original = readFileSync(join(arch, 'a.jsonl'))
    write(src, line(7, 5000) + line(8, 5000))
    expect((await copyOne(src, arch, manifest)).kind).toBe('new_version')
    expect(readFileSync(join(arch, 'a.jsonl'))).toEqual(original)
    expect(readFileSync(join(arch, 'a.v2.jsonl'))).toEqual(readFileSync(src))
  })

  it('same size but different content (mtime moved) is a new version', async () => {
    const { src, arch, manifest } = await setup()
    write(src, 'A'.repeat(20000))
    setMtime(src, new Date('2026-01-01T00:00:00Z'))
    await copyOne(src, arch, manifest)
    write(src, 'A'.repeat(10000) + 'B' + 'A'.repeat(9999))
    setMtime(src, new Date('2026-01-02T00:00:00Z'))
    expect((await copyOne(src, arch, manifest)).kind).toBe('new_version')
    expect(readFileSync(join(arch, 'a.jsonl'), 'utf8')).toBe('A'.repeat(20000))
  })

  it('same size and content with a touched mtime is a skip that refreshes the manifest mtime', async () => {
    const { src, arch, manifest } = await setup()
    write(src, line(1, 5000))
    setMtime(src, new Date('2026-01-01T00:00:00Z'))
    await copyOne(src, arch, manifest)
    setMtime(src, new Date('2026-01-03T00:00:00Z'))
    expect((await copyOne(src, arch, manifest)).kind).toBe('skip')
    expect(manifest.last(src)?.sourceMtime).toBe('2026-01-03T00:00:00.000Z')
    expect(manifest.entries(src)).toHaveLength(1)
  })

  it('continues from the real archive size after a crash lost the manifest update (no duplicated bytes)', async () => {
    const { src, arch, manifest } = await setup()
    write(src, line(1, 5000))
    await copyOne(src, arch, manifest)
    // Simulate: archive got an append, manifest never saved it.
    append(src, line(2, 5000))
    writeFileSync(join(arch, 'a.jsonl'), readFileSync(src))
    append(src, line(3, 100))
    expect((await copyOne(src, arch, manifest)).kind).toBe('append')
    expect(readFileSync(join(arch, 'a.jsonl'))).toEqual(readFileSync(src))
  })

  it('adopts an orphaned prefix copy when the manifest has no entry (first copy interrupted)', async () => {
    const { src, arch, manifest } = await setup()
    write(src, line(1, 5000) + line(2, 5000))
    write(join(arch, 'a.jsonl'), readFileSync(src).subarray(0, 6000))
    await copyOne(src, arch, manifest)
    expect(readFileSync(join(arch, 'a.jsonl'))).toEqual(readFileSync(src))
    expect(readdirSync(arch)).toEqual(['a.jsonl'])
  })

  it('never overwrites an unrelated existing archive file when the manifest has no entry', async () => {
    const { src, arch, manifest } = await setup()
    write(src, line(1, 5000))
    write(join(arch, 'a.jsonl'), 'something else entirely')
    await copyOne(src, arch, manifest)
    expect(readFileSync(join(arch, 'a.jsonl'), 'utf8')).toBe('something else entirely')
    expect(readFileSync(join(arch, 'a.v2.jsonl'))).toEqual(readFileSync(src))
  })

  it('a source that grew after its archive copy was compressed becomes a full new version', async () => {
    const { src, arch, manifest } = await setup()
    write(src, line(1, 5000))
    await copyOne(src, arch, manifest)
    const last = manifest.last(src)!
    // Pretend compress ran: plain gone, .gz present.
    writeFileSync(join(arch, 'a.jsonl.gz'), 'gz-bytes')
    last.archivePath = join(arch, 'a.jsonl.gz')
    last.compressed = true
    await import('node:fs').then((fs) => fs.rmSync(join(arch, 'a.jsonl')))
    append(src, line(2, 100))
    expect((await copyOne(src, arch, manifest)).kind).toBe('new_version')
    expect(readFileSync(join(arch, 'a.v2.jsonl'))).toEqual(readFileSync(src))
    expect(existsSync(join(arch, 'a.jsonl.gz'))).toBe(true)
  })

  it('never modifies the source', async () => {
    const { src, arch, manifest } = await setup()
    write(src, line(1, 5000))
    setMtime(src, new Date('2026-01-01T00:00:00Z'))
    const before = { bytes: readFileSync(src), mtime: statSync(src).mtimeMs }
    await copyOne(src, arch, manifest)
    expect(readFileSync(src)).toEqual(before.bytes)
    expect(statSync(src).mtimeMs).toBe(before.mtime)
  })

  it('handles an empty file', async () => {
    const { src, arch, manifest } = await setup()
    write(src, '')
    expect((await copyOne(src, arch, manifest)).kind).toBe('first')
    expect(statSync(join(arch, 'a.jsonl')).size).toBe(0)
    expect((await copyOne(src, arch, manifest)).kind).toBe('skip')
  })

  it('refuses to copy a file onto itself', async () => {
    const { src, manifest } = await setup()
    write(src, line(1))
    await expect(copyOne(src, join(src, '..'), manifest)).rejects.toThrow(/itself/)
  })
})

describe('archiveDirFor', () => {
  it('mirrors the path below <configDir>/projects', () => {
    const dir = archiveDirFor('/arch', { profileId: 'p1', configDir: '/cfg' }, '/cfg/projects/slug/sess/subagents/a.jsonl')
    expect(dir).toBe(join('/arch/p1/projects/slug/sess/subagents'))
  })
  it('throws for a file outside <configDir>/projects', () => {
    expect(() => archiveDirFor('/arch', { profileId: 'p1', configDir: '/cfg' }, '/cfg/settings.json')).toThrow()
    expect(() => archiveDirFor('/arch', { profileId: 'p1', configDir: '/cfg' }, '/cfg/projects/../x/a.jsonl')).toThrow()
  })
})

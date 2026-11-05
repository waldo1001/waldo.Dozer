import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Transform } from 'node:stream'
import { gunzipSync, gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { compressFinished } from '../src/main/archive/copy/compress'
import { copyOne } from '../src/main/archive/copy/copier'
import { Manifest } from '../src/main/archive/copy/manifest'
import { append, line, setMtime, useScratch, write } from './archiveCopy.helpers'

const s = useScratch()
let n = 0
const DAY = 24 * 3600 * 1000
const NOW = Date.parse('2026-11-10T12:00:00Z')

async function setup() {
  const base = join(s.dir(), `z${++n}`)
  const arch = join(base, 'archive', 'p1', 'projects', 'slug')
  const manifest = await Manifest.load(join(base, 'archive', 'manifest.json'))
  const make = async (name: string, mtime: string, text = line(1, 6000) + line(2, 6000)) => {
    const src = join(base, 'cfg', 'projects', 'slug', name)
    write(src, text)
    setMtime(src, new Date(mtime))
    await copyOne(src, arch, manifest)
    return src
  }
  return { base, arch, manifest, make }
}

describe('compressFinished', () => {
  it('gzips only old files, round-trips byte-exact and leaves young files alone', async () => {
    const { arch, manifest, make } = await setup()
    const old = await make('old.jsonl', '2026-11-01T00:00:00Z')
    const young = await make('young.jsonl', '2026-11-10T06:00:00Z')
    const original = readFileSync(join(arch, 'old.jsonl'))
    const result = await compressFinished(manifest, DAY, { now: NOW })
    expect(result).toMatchObject({ compressed: 1, failed: 0 })
    expect(existsSync(join(arch, 'old.jsonl'))).toBe(false)
    expect(gunzipSync(readFileSync(join(arch, 'old.jsonl.gz')))).toEqual(original)
    expect(manifest.last(old)).toMatchObject({ compressed: true, archivePath: join(arch, 'old.jsonl.gz') })
    expect(existsSync(join(arch, 'young.jsonl'))).toBe(true)
    expect(manifest.last(young)?.compressed).toBe(false)
    expect(existsSync(join(arch, 'old.jsonl.gz.tmp'))).toBe(false)
    // The manifest on disk already says compressed.
    const disk = await Manifest.load(join(arch, '..', '..', '..', 'manifest.json'))
    expect(disk.last(old)?.compressed).toBe(true)
  })

  it('never touches sources', async () => {
    const { manifest, make } = await setup()
    const old = await make('old.jsonl', '2026-11-01T00:00:00Z')
    const before = { bytes: readFileSync(old), mtime: statSync(old).mtimeMs }
    await compressFinished(manifest, DAY, { now: NOW })
    expect(readFileSync(old)).toEqual(before.bytes)
    expect(statSync(old).mtimeMs).toBe(before.mtime)
  })

  it('is idempotent', async () => {
    const { manifest, make } = await setup()
    await make('old.jsonl', '2026-11-01T00:00:00Z')
    await compressFinished(manifest, DAY, { now: NOW })
    expect(await compressFinished(manifest, DAY, { now: NOW })).toMatchObject({ compressed: 0, failed: 0 })
  })

  it('keeps the plain copy when the gzip does not verify', async () => {
    const { arch, manifest, make } = await setup()
    await make('old.jsonl', '2026-11-01T00:00:00Z')
    const result = await compressFinished(manifest, DAY, { now: NOW, gzip: () => new Transform({ transform: (chunk, _e, cb) => cb(null, chunk) }) })
    expect(result.failed).toBe(1)
    expect(existsSync(join(arch, 'old.jsonl'))).toBe(true)
    expect(existsSync(join(arch, 'old.jsonl.gz'))).toBe(false)
  })

  it('keeps the plain copy when the gzip is valid but decompresses to different bytes of the same length', async () => {
    const { arch, manifest, make } = await setup()
    await make('old.jsonl', '2026-11-01T00:00:00Z')
    const chunks: Buffer[] = []
    const flipping = () =>
      new Transform({
        transform(chunk: Buffer, _e, cb) { chunks.push(chunk); cb() },
        flush(cb) {
          const all = Buffer.concat(chunks)
          all[0] = (all[0] ?? 0) ^ 1
          cb(null, gzipSync(all))
        }
      })
    const result = await compressFinished(manifest, DAY, { now: NOW, gzip: flipping })
    expect(result.failed).toBe(1)
    expect(existsSync(join(arch, 'old.jsonl'))).toBe(true)
    expect(existsSync(join(arch, 'old.jsonl.gz'))).toBe(false)
    expect(existsSync(join(arch, 'old.jsonl.gz.tmp'))).toBe(false)
  })

  it('skips a file whose source changed since the last copy', async () => {
    const { arch, manifest, make } = await setup()
    const src = await make('old.jsonl', '2026-11-01T00:00:00Z')
    append(src, line(3))
    setMtime(src, new Date('2026-11-10T11:59:00Z'))
    expect(await compressFinished(manifest, DAY, { now: NOW })).toMatchObject({ compressed: 0 })
    expect(existsSync(join(arch, 'old.jsonl'))).toBe(true)
  })

  it('compresses superseded versions too, and later growth still archives', async () => {
    const { arch, manifest, make } = await setup()
    const src = await make('old.jsonl', '2026-11-01T00:00:00Z')
    write(src, line(5))
    setMtime(src, new Date('2026-11-02T00:00:00Z'))
    await copyOne(src, arch, manifest)
    expect(manifest.entries(src)).toHaveLength(2)
    expect(await compressFinished(manifest, DAY, { now: NOW })).toMatchObject({ compressed: 2 })
    append(src, line(6))
    setMtime(src, new Date('2026-11-10T11:00:00Z'))
    expect((await copyOne(src, arch, manifest)).kind).toBe('new_version')
    expect(readFileSync(join(arch, 'old.v3.jsonl'))).toEqual(readFileSync(src))
  })

  it('does not delete a plain file that is not a regular file', async () => {
    const { arch, manifest, make } = await setup()
    const src = await make('old.jsonl', '2026-11-01T00:00:00Z')
    const last = manifest.last(src)!
    const { rmSync, symlinkSync } = await import('node:fs')
    writeFileSync(join(arch, 'real.txt'), 'keep me')
    rmSync(last.archivePath)
    symlinkSync(join(arch, 'real.txt'), last.archivePath)
    await compressFinished(manifest, DAY, { now: NOW })
    expect(readFileSync(join(arch, 'real.txt'), 'utf8')).toBe('keep me')
  })
})

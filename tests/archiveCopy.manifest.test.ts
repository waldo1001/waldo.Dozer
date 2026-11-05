import { readFileSync, existsSync, writeFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Manifest, type ManifestEntry } from '../src/main/archive/copy/manifest'
import { useScratch } from './archiveCopy.helpers'

const s = useScratch()
const entry = (version = 1): ManifestEntry => ({
  archivePath: '/a/x.jsonl', version, bytesCopied: 5, sourceSize: 5, sourceMtime: '2026-01-01T00:00:00.000Z',
  compressed: false, copiedAt: '2026-01-02T00:00:00.000Z'
})

describe('manifest', () => {
  it('starts empty with a creation time, saves atomically and loads again', async () => {
    const file = join(s.dir(), 'm1', 'manifest.json')
    const m = await Manifest.load(file, () => new Date('2026-11-05T10:00:00.000Z'))
    expect(m.isNew).toBe(true)
    expect(m.createdAt).toBe('2026-11-05T10:00:00.000Z')
    m.add('/src/a.jsonl', entry())
    await m.save()
    expect(readdirSync(join(s.dir(), 'm1'))).toEqual(['manifest.json'])
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    expect(raw.version).toBe(1)
    const again = await Manifest.load(file)
    expect(again.isNew).toBe(false)
    expect(again.createdAt).toBe('2026-11-05T10:00:00.000Z')
    expect(again.last('/src/a.jsonl')).toEqual(entry())
    expect(again.sources()).toEqual(['/src/a.jsonl'])
  })

  it('last() is the highest version', async () => {
    const m = await Manifest.load(join(s.dir(), 'm2', 'manifest.json'))
    m.add('/s', entry(1))
    m.add('/s', entry(2))
    expect(m.last('/s')?.version).toBe(2)
    expect(m.entries('/s')).toHaveLength(2)
  })

  it('keeps a corrupt manifest aside instead of overwriting it', async () => {
    const file = join(s.dir(), 'm3', 'manifest.json')
    const dir = join(s.dir(), 'm3')
    await import('node:fs').then((fs) => fs.mkdirSync(dir, { recursive: true }))
    writeFileSync(file, '{ not json')
    const m = await Manifest.load(file)
    expect(m.isNew).toBe(true)
    const aside = readdirSync(dir).filter((f) => f.startsWith('manifest.corrupt-'))
    expect(aside).toHaveLength(1)
    expect(readFileSync(join(dir, aside[0] as string), 'utf8')).toBe('{ not json')
    expect(existsSync(file)).toBe(false)
  })
})

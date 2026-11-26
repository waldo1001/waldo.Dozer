import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { importExisting, type ImportProgress } from '../src/main/archive/copy/importer'
import { Manifest } from '../src/main/archive/copy/manifest'
import { append, line, makeConfigDir, useScratch } from './archiveCopy.helpers'

const s = useScratch()
let n = 0

function files(dir: string): string[] {
  const out: string[] = []
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) out.push(...files(p))
    else out.push(p)
  }
  return out.sort()
}

describe('importExisting', () => {
  it('copies a fixture tree of 3 sessions with subagent and tool-result folders and reports progress', async () => {
    const base = join(s.dir(), `i${++n}`)
    const cfg = makeConfigDir(base, 'cfg', 3)
    const archive = join(base, 'archive')
    const manifest = await Manifest.load(join(archive, 'manifest.json'))
    const progress: ImportProgress[] = []
    const result = await importExisting({
      roots: () => [{ profileId: 'p1', configDir: cfg }],
      manifest, archiveRoot: archive, onProgress: (p) => progress.push({ ...p })
    })
    expect(result).toMatchObject({ total: 9, copied: 9, failed: 0, stopped: false })
    const srcFiles = files(join(cfg, 'projects'))
    const arcFiles = files(join(archive, 'p1', 'projects'))
    expect(arcFiles.map((f) => f.slice((join(archive, 'p1', 'projects') + '/').length))).toEqual(
      srcFiles.map((f) => f.slice((join(cfg, 'projects') + '/').length))
    )
    for (const f of srcFiles) {
      const rel = f.slice((join(cfg, 'projects') + '/').length)
      expect(readFileSync(join(archive, 'p1', 'projects', rel))).toEqual(readFileSync(f))
    }
    expect(progress.at(-1)).toMatchObject({ done: 9, total: 9 })
    expect(progress.length).toBeGreaterThanOrEqual(9)
    // Manifest checkpoint is on disk.
    const reloaded = await Manifest.load(join(archive, 'manifest.json'))
    expect(reloaded.sources()).toHaveLength(9)
  })

  it('resumes after being stopped halfway and copies only what is left', async () => {
    const base = join(s.dir(), `i${++n}`)
    const cfg = makeConfigDir(base, 'cfg', 3)
    const archive = join(base, 'archive')
    const roots = () => [{ profileId: 'p1', configDir: cfg }]
    const ac = new AbortController()
    let manifest = await Manifest.load(join(archive, 'manifest.json'))
    const first = await importExisting({
      roots, manifest, archiveRoot: archive, signal: ac.signal,
      onProgress: (p) => { if (p.done === 4) ac.abort() }
    })
    expect(first.stopped).toBe(true)
    expect(first.copied).toBe(4)

    manifest = await Manifest.load(join(archive, 'manifest.json'))
    expect(manifest.sources()).toHaveLength(4)
    const second = await importExisting({ roots, manifest, archiveRoot: archive })
    expect(second).toMatchObject({ copied: 5, skipped: 4, stopped: false })
    expect(files(join(archive, 'p1', 'projects'))).toHaveLength(9)
  })

  it('picks up sources that changed while the app was off', async () => {
    const base = join(s.dir(), `i${++n}`)
    const cfg = makeConfigDir(base, 'cfg', 1)
    const archive = join(base, 'archive')
    const roots = () => [{ profileId: 'p1', configDir: cfg }]
    const manifest = await Manifest.load(join(archive, 'manifest.json'))
    await importExisting({ roots, manifest, archiveRoot: archive })
    const src = join(cfg, 'projects', '-Users-test-proj', 's1.jsonl')
    append(src, line(99))
    const again = await importExisting({ roots, manifest, archiveRoot: archive })
    expect(again.copied).toBe(1)
    expect(readFileSync(join(archive, 'p1', 'projects', '-Users-test-proj', 's1.jsonl'))).toEqual(readFileSync(src))
  })

  it('pauses while idle() is false and continues when it turns true', async () => {
    const base = join(s.dir(), `i${++n}`)
    const cfg = makeConfigDir(base, 'cfg', 1)
    const archive = join(base, 'archive')
    const manifest = await Manifest.load(join(archive, 'manifest.json'))
    let idle = false
    let calls = 0
    const run = importExisting({
      roots: () => [{ profileId: 'p1', configDir: cfg }], manifest, archiveRoot: archive,
      idle: () => { calls++; return idle }, idleCheckMs: 5
    })
    await new Promise((r) => setTimeout(r, 80))
    expect(calls).toBeGreaterThan(2)
    expect(existsSync(join(archive, 'p1'))).toBe(false)
    idle = true
    const result = await run
    expect(result.copied).toBe(3)
    expect(statSync(join(archive, 'p1', 'projects', '-Users-test-proj', 's1.jsonl')).size).toBeGreaterThan(0)
  })

  it('a stop while paused ends the import', async () => {
    const base = join(s.dir(), `i${++n}`)
    const cfg = makeConfigDir(base, 'cfg', 1)
    const archive = join(base, 'archive')
    const manifest = await Manifest.load(join(archive, 'manifest.json'))
    const ac = new AbortController()
    const run = importExisting({
      roots: () => [{ profileId: 'p1', configDir: cfg }], manifest, archiveRoot: archive,
      idle: () => false, idleCheckMs: 5, signal: ac.signal
    })
    setTimeout(() => ac.abort(), 30)
    expect((await run).stopped).toBe(true)
  })

  // chmod 000 does not make a file unreadable on Windows (no Unix modes)
  it.skipIf(process.platform === 'win32')('one unreadable file does not stop the import', async () => {
    const base = join(s.dir(), `i${++n}`)
    const cfg = makeConfigDir(base, 'cfg', 2)
    const archive = join(base, 'archive')
    const manifest = await Manifest.load(join(archive, 'manifest.json'))
    const bad = join(cfg, 'projects', '-Users-test-proj', 's1.jsonl')
    const { chmodSync } = await import('node:fs')
    chmodSync(bad, 0o000)
    try {
      const result = await importExisting({ roots: () => [{ profileId: 'p1', configDir: cfg }], manifest, archiveRoot: archive })
      // Running as the owner without root: the unreadable file fails, everything else is copied.
      if (process.getuid?.() === 0) expect(result.failed).toBe(0)
      else expect(result).toMatchObject({ failed: 1, copied: 5 })
    } finally {
      chmodSync(bad, 0o644)
    }
  })

  it('never writes into the config dir and refuses an archive inside it', async () => {
    const base = join(s.dir(), `i${++n}`)
    const cfg = makeConfigDir(base, 'cfg', 1)
    const before = files(cfg)
    const manifest = await Manifest.load(join(base, 'elsewhere', 'manifest.json'))
    const result = await importExisting({
      roots: () => [{ profileId: 'p1', configDir: cfg }], manifest, archiveRoot: join(cfg, 'projects', 'archive')
    })
    expect(result.copied).toBe(0)
    expect(files(cfg)).toEqual(before)
  })
})

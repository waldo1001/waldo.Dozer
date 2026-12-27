import { existsSync, readFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { Manifest } from '../src/main/archive/copy/manifest'
import { startArchiveWatcher } from '../src/main/archive/copy/watcher'
import { append, line, makeConfigDir, useScratch, write } from './archiveCopy.helpers'

const s = useScratch()
let n = 0
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
// A short rescanMs on the tests that wait for a copy: the default rescan (60 s) is longer than the ceiling below, so one file-system event lost on the Intel runner (CI x64 run 46105334427) could never be recovered in time; the rescan finds the file instead.
// The ceiling only matters for a watcher that never copies; it stays below the 60 s test timeout of this file and above a runner stall (the ~16 s I/O stall of CI run 42122730828; the Intel runner needed more than 20 s once, CI x64 run 46049122287).
async function until(cond: () => boolean, ms = 45_000): Promise<void> {
  const start = Date.now()
  while (!cond()) {
    if (Date.now() - start > ms) throw new Error('timeout')
    await sleep(20)
  }
}

describe('startArchiveWatcher', { timeout: 60_000 }, () => {
  it('copies a written file once after the debounce, and a later write appends', async () => {
    const base = join(s.dir(), `w${++n}`)
    const cfg = join(base, 'cfg')
    mkdirSync(join(cfg, 'projects', 'slug'), { recursive: true })
    const archive = join(base, 'archive')
    const manifest = await Manifest.load(join(archive, 'manifest.json'))
    const copied: string[] = []
    const w = startArchiveWatcher({
      roots: () => [{ profileId: 'p1', configDir: cfg }], manifest, archiveRoot: archive, debounceMs: 250, rescanMs: 2_000,
      onCopied: (p, d) => copied.push(`${d.kind}`)
    })
    await w.ready
    const src = join(cfg, 'projects', 'slug', 'a.jsonl')
    const dest = join(archive, 'p1', 'projects', 'slug', 'a.jsonl')
    write(src, line(1))
    append(src, line(2))
    append(src, line(3))
    expect(existsSync(dest)).toBe(false) // still inside the debounce window
    await until(() => existsSync(dest) && readFileSync(dest).equals(readFileSync(src)))
    await sleep(400)
    expect(copied[0]).toBe('first')
    const before = copied.length
    append(src, line(4))
    await until(() => copied.length > before && readFileSync(dest).equals(readFileSync(src)))
    // Late fs events under load may split a burst into more appends, but never a second first copy or a new version.
    expect(copied.filter((k) => k === 'first')).toHaveLength(1)
    expect(copied.filter((k) => k === 'new_version')).toHaveLength(0)
    await w.stop()
  })

  // Slice 248 (review round 1): the one test with no rescan in reach, so only a file event can copy here; it proves that the live copy
  // reacts to events. A line every second: one lost event then does no harm.
  it('copies a written file from the file events alone, with no rescan in reach', async () => {
    const base = join(s.dir(), `w${++n}`)
    const cfg = join(base, 'cfg')
    mkdirSync(join(cfg, 'projects', 'slug'), { recursive: true })
    const archive = join(base, 'archive')
    const manifest = await Manifest.load(join(archive, 'manifest.json'))
    const w = startArchiveWatcher({
      roots: () => [{ profileId: 'p1', configDir: cfg }], manifest, archiveRoot: archive, debounceMs: 100, rescanMs: 600_000
    })
    await w.ready
    const src = join(cfg, 'projects', 'slug', 'a.jsonl')
    const dest = join(archive, 'p1', 'projects', 'slug', 'a.jsonl')
    write(src, line(1))
    const ticker = setInterval(() => append(src, line(2)), 1_000)
    try {
      await until(() => existsSync(dest)) // before stop(), which sweeps and would copy the file without any event
    } finally {
      clearInterval(ticker)
      await w.stop()
    }
  })

  it('a steadily written file is still copied within maxWait', async () => {
    const base = join(s.dir(), `w${++n}`)
    const cfg = join(base, 'cfg')
    mkdirSync(join(cfg, 'projects', 'slug'), { recursive: true })
    const archive = join(base, 'archive')
    const manifest = await Manifest.load(join(archive, 'manifest.json'))
    const w = startArchiveWatcher({
      roots: () => [{ profileId: 'p1', configDir: cfg }], manifest, archiveRoot: archive, debounceMs: 100, maxWaitMs: 300, rescanMs: 2_000
    })
    await w.ready
    const src = join(cfg, 'projects', 'slug', 'a.jsonl')
    const dest = join(archive, 'p1', 'projects', 'slug', 'a.jsonl')
    write(src, line(1))
    const ticker = setInterval(() => append(src, line(2)), 40)
    try {
      await until(() => existsSync(dest))
    } finally {
      clearInterval(ticker)
      await w.stop()
    }
  })

  it('flush() copies pending changes immediately (session end)', async () => {
    const base = join(s.dir(), `w${++n}`)
    const cfg = join(base, 'cfg')
    mkdirSync(join(cfg, 'projects', 'slug'), { recursive: true })
    const archive = join(base, 'archive')
    const manifest = await Manifest.load(join(archive, 'manifest.json'))
    const w = startArchiveWatcher({ roots: () => [{ profileId: 'p1', configDir: cfg }], manifest, archiveRoot: archive, debounceMs: 60_000 })
    await w.ready
    const src = join(cfg, 'projects', 'slug', 'a.jsonl')
    write(src, line(1))
    await sleep(150) // let the fs event arrive
    await w.flush()
    expect(readFileSync(join(archive, 'p1', 'projects', 'slug', 'a.jsonl'))).toEqual(readFileSync(src))
    await w.stop()
  })

  it('picks up roots that appear later through the rescan, including already existing files', async () => {
    const base = join(s.dir(), `w${++n}`)
    const cfg = makeConfigDir(base, 'later', 1)
    const archive = join(base, 'archive')
    const manifest = await Manifest.load(join(archive, 'manifest.json'))
    let roots: { profileId: string; configDir: string }[] = []
    const w = startArchiveWatcher({ roots: () => roots, manifest, archiveRoot: archive, debounceMs: 50, rescanMs: 100 })
    await w.ready
    roots = [{ profileId: 'p2', configDir: cfg }]
    append(join(cfg, 'projects', '-Users-test-proj', 's1.jsonl'), line(5)) // changes after the watcher started
    await until(() => existsSync(join(archive, 'p2', 'projects', '-Users-test-proj', 's1.jsonl')))
    await w.stop()
  })

  it('a copy error for one file does not stop the watcher', async () => {
    const base = join(s.dir(), `w${++n}`)
    const cfg = join(base, 'cfg')
    mkdirSync(join(cfg, 'projects', 'slug'), { recursive: true })
    const archive = join(base, 'archive')
    const manifest = await Manifest.load(join(archive, 'manifest.json'))
    const w = startArchiveWatcher({ roots: () => [{ profileId: 'p1', configDir: cfg }], manifest, archiveRoot: archive, debounceMs: 40, rescanMs: 2_000 })
    await w.ready
    // A directory where the archive wants a file: copy fails for bad.jsonl, good.jsonl must still copy.
    mkdirSync(join(archive, 'p1', 'projects', 'slug', 'bad.jsonl'), { recursive: true })
    write(join(cfg, 'projects', 'slug', 'bad.jsonl'), line(1))
    write(join(cfg, 'projects', 'slug', 'good.jsonl'), line(2))
    await until(() => existsSync(join(archive, 'p1', 'projects', 'slug', 'good.jsonl')))
    await w.stop()
  })

  it('stop() copies what is pending and saves the manifest', async () => {
    const base = join(s.dir(), `w${++n}`)
    const cfg = join(base, 'cfg')
    mkdirSync(join(cfg, 'projects', 'slug'), { recursive: true })
    const archive = join(base, 'archive')
    const manifest = await Manifest.load(join(archive, 'manifest.json'))
    const w = startArchiveWatcher({ roots: () => [{ profileId: 'p1', configDir: cfg }], manifest, archiveRoot: archive, debounceMs: 60_000 })
    await w.ready
    write(join(cfg, 'projects', 'slug', 'a.jsonl'), line(1))
    await sleep(150)
    await w.stop()
    expect(existsSync(join(archive, 'p1', 'projects', 'slug', 'a.jsonl'))).toBe(true)
    expect((await Manifest.load(join(archive, 'manifest.json'))).sources()).toHaveLength(1)
  })

  it('a Claude config dir with no projects folder yet is not a warning, and is picked up once the folder exists', async () => {
    const base = join(s.dir(), `w${++n}`)
    const cfg = join(base, 'cfg')
    mkdirSync(cfg, { recursive: true }) // a freshly logged-in account: no session yet, so no `projects`
    const archive = join(base, 'archive')
    const manifest = await Manifest.load(join(archive, 'manifest.json'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      const w = startArchiveWatcher({ roots: () => [{ profileId: 'p1', configDir: cfg }], manifest, archiveRoot: archive, debounceMs: 40, rescanMs: 2_000 })
      await w.ready
      expect(warn).not.toHaveBeenCalled()
      mkdirSync(join(cfg, 'projects', 'slug'), { recursive: true })
      write(join(cfg, 'projects', 'slug', 'a.jsonl'), line(1))
      await w.flush() // a rescan attaches the watcher and sweeps the new file
      expect(existsSync(join(archive, 'p1', 'projects', 'slug', 'a.jsonl'))).toBe(true)
      expect(warn).not.toHaveBeenCalled()
      await w.stop()
    } finally {
      warn.mockRestore()
    }
  })
})

import { readFileSync, readdirSync, symlinkSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { compressFinished } from '../src/main/archive/copy/compress'
import { archiveDirFor, copyOne, type ArchiveRoot } from '../src/main/archive/copy/copier'
import { CODEX_ARCHIVE_DIRS, codexArchivable, codexArchiveDirFor } from '../src/main/archive/copy/codexLayout'
import { importExisting } from '../src/main/archive/copy/importer'
import { Manifest } from '../src/main/archive/copy/manifest'
import { archiveRoots } from '../src/main/archive/copy/roots'
import { startArchiveWatcher } from '../src/main/archive/copy/watcher'
import { makeAccount } from './fakes/sessionsHarness'
import { useScratch, write } from './archiveCopy.helpers'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// Slice 77a, B1: a Codex home is copied selectively (rollouts and pictures only). Temp folders only; nothing reads ~/.codex.
const s = useScratch()
let n = 0

const THREAD = '0199aaaa-bbbb-7ccc-8ddd-eeeeffff0000'
const ROLLOUT = `rollout-2026-11-16T10-00-00-${THREAD}.jsonl`
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff, 0x10, 0x80])

/** Every file of a folder, relative to it, sorted. */
function listFiles(dir: string, base = dir): string[] {
  const out: string[] = []
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const e of entries) {
    const p = join(dir, e.name)
    if (e.isDirectory()) out.push(...listFiles(p, base))
    else out.push(p.slice(base.length + 1).replaceAll('\\', '/'))
  }
  return out.sort()
}

/** A Codex home as Codex leaves it, plus decoys that must never be copied, also inside the folders that are walked. */
function makeCodexHome(base: string): string {
  const home = join(base, 'codex-home')
  write(join(home, 'sessions', '2026', '11', '16', ROLLOUT), '{"type":"session_meta","payload":{"cwd":"/work/x"}}\n')
  write(join(home, 'sessions', '2026', '11', '16', `rollout-2026-11-16T11-00-00-${THREAD}.jsonl.zst`), Buffer.from([0x28, 0xb5, 0x2f, 0xfd, 1, 2, 3]))
  write(join(home, 'archived_sessions', `rollout-2026-11-01T10-00-00-0199aaaa-bbbb-7ccc-8ddd-eeeeffff0001.jsonl`), '{"type":"session_meta","payload":{"cwd":"/work/y"}}\n')
  write(join(home, 'generated_images', THREAD, 'x.png'), PNG)
  // never copied: the login, SQLite, the prompt history, locks, anything else
  write(join(home, 'auth.json'), '{"tokens":"SECRET"}')
  write(join(home, 'state_5.sqlite'), 'SQLite format 3')
  write(join(home, 'history.jsonl'), '{"text":"prompt"}\n')
  write(join(home, 'config.toml'), 'model = "x"\n')
  write(join(home, 'sessions', 'auth.json'), '{"tokens":"SECRET2"}')
  write(join(home, 'sessions', '2026', '11', '16', 'state_5.sqlite'), 'SQLite format 3')
  write(join(home, 'sessions', '2026', '11', '16', `${ROLLOUT}.lock`), '')
  write(join(home, 'sessions', '2026', '11', '16', 'notes.jsonl'), 'not a rollout\n')
  write(join(home, 'generated_images', THREAD, 'notes.txt'), 'not a picture')
  write(join(home, 'generated_images', THREAD, 'auth.json'), 'SECRET3')
  return home
}

const WANTED = [
  `archived_sessions/rollout-2026-11-01T10-00-00-0199aaaa-bbbb-7ccc-8ddd-eeeeffff0001.jsonl`,
  `generated_images/${THREAD}/x.png`,
  `sessions/2026/11/16/${ROLLOUT}`,
  `sessions/2026/11/16/rollout-2026-11-16T11-00-00-${THREAD}.jsonl.zst`
]

describe('B1: a Codex root copies only rollouts and pictures', () => {
  it('the copy holds exactly the rollouts and the picture under <archive>/<id>/codex/, byte-identical; nothing else', async () => {
    const base = join(s.dir(), `c${++n}`)
    const home = makeCodexHome(base)
    const archive = join(base, 'archive')
    const manifest = await Manifest.load(join(archive, 'manifest.json'))
    const result = await importExisting({ roots: () => [{ profileId: 'x1', configDir: home, layout: 'codex' }], manifest, archiveRoot: archive })
    expect(result).toMatchObject({ total: 4, copied: 4, failed: 0 })
    expect(listFiles(join(archive, 'x1'))).toEqual(WANTED.map((w) => `codex/${w}`).sort())
    for (const w of WANTED) expect(readFileSync(join(archive, 'x1', 'codex', w))).toEqual(readFileSync(join(home, w)))
  })

  it('the watcher copies the same set, and a folder that appears later is picked up by the next rescan', async () => {
    const base = join(s.dir(), `c${++n}`)
    const home = makeCodexHome(base)
    const archive = join(base, 'archive')
    const manifest = await Manifest.load(join(archive, 'manifest.json'))
    const w = startArchiveWatcher({ roots: () => [{ profileId: 'x1', configDir: home, layout: 'codex' }], manifest, archiveRoot: archive, debounceMs: 20, rescanMs: 60_000 })
    await w.ready
    await w.flush()
    expect(listFiles(join(archive, 'x1'))).toEqual(WANTED.map((p) => `codex/${p}`).sort())
    // a new session later: a rollout in a new day folder
    write(join(home, 'sessions', '2026', '11', '17', 'rollout-2026-11-17T09-00-00-0199aaaa-bbbb-7ccc-8ddd-eeeeffff0002.jsonl'), '{"a":1}\n')
    write(join(home, 'sessions', '2026', '11', '17', 'auth.json'), 'SECRET4')
    await w.rescan()
    await w.flush()
    const after = listFiles(join(archive, 'x1'))
    expect(after).toContain('codex/sessions/2026/11/17/rollout-2026-11-17T09-00-00-0199aaaa-bbbb-7ccc-8ddd-eeeeffff0002.jsonl')
    expect(after.filter((f) => f.endsWith('auth.json'))).toEqual([])
    expect(after).toHaveLength(WANTED.length + 1)
    await w.stop()
  })

  it('a Codex home with none of the three folders copies nothing and does not fail', async () => {
    const base = join(s.dir(), `c${++n}`)
    const home = join(base, 'codex-home')
    write(join(home, 'auth.json'), 'SECRET')
    const archive = join(base, 'archive')
    const manifest = await Manifest.load(join(archive, 'manifest.json'))
    const result = await importExisting({ roots: () => [{ profileId: 'x1', configDir: home, layout: 'codex' }], manifest, archiveRoot: archive })
    expect(result).toMatchObject({ total: 0, copied: 0, failed: 0 })
    expect(listFiles(join(archive, 'x1'))).toEqual([])
  })

  it('a .zst rollout is copied as it is and never gzipped; a plain rollout is gzipped like any copy', async () => {
    const base = join(s.dir(), `c${++n}`)
    const home = makeCodexHome(base)
    const old = new Date('2026-01-01T00:00:00Z')
    for (const w of WANTED) utimesSync(join(home, w), old, old)
    const archive = join(base, 'archive')
    const manifest = await Manifest.load(join(archive, 'manifest.json'))
    await importExisting({ roots: () => [{ profileId: 'x1', configDir: home, layout: 'codex' }], manifest, archiveRoot: archive })
    await compressFinished(manifest, 24 * 3600 * 1000, { now: Date.parse('2026-06-01T00:00:00Z') })
    const files = listFiles(join(archive, 'x1'))
    expect(files).toContain(`codex/sessions/2026/11/16/rollout-2026-11-16T11-00-00-${THREAD}.jsonl.zst`)
    expect(files.some((f) => f.endsWith('.zst.gz'))).toBe(false)
    expect(files).toContain(`codex/sessions/2026/11/16/${ROLLOUT}.gz`)
  })
})

describe('review round 1: the archive never follows a symlink, for every root', () => {
  it('a Codex rollout name that is a symlink to auth.json is not copied (watcher event, copyNow and flush)', async () => {
    const base = join(s.dir(), `c${++n}`)
    const home = makeCodexHome(base)
    const archive = join(base, 'archive')
    const manifest = await Manifest.load(join(archive, 'manifest.json'))
    const w = startArchiveWatcher({ roots: () => [{ profileId: 'x1', configDir: home, layout: 'codex' }], manifest, archiveRoot: archive, debounceMs: 20, rescanMs: 60_000 })
    await w.ready
    await w.flush()
    const before = listFiles(join(archive, 'x1'))
    const link = join(home, 'sessions', '2026', '11', '16', 'rollout-2026-11-16T12-00-00-0199aaaa-bbbb-7ccc-8ddd-eeeeffff0009.jsonl')
    symlinkSync(join(home, 'auth.json'), link)
    const pic = join(home, 'generated_images', THREAD, 'link.png')
    symlinkSync(join(home, 'auth.json'), pic)
    await sleep(400) // the fs event and the debounce
    await w.copyNow(link)
    await w.copyNow(pic)
    await w.rescan()
    await w.flush()
    expect(listFiles(join(archive, 'x1'))).toEqual(before)
    await w.stop()
  })

  it('a symlinked .jsonl in a Claude projects folder is not copied either', async () => {
    const base = join(s.dir(), `c${++n}`)
    const cfg = join(base, 'cfg')
    write(join(cfg, 'projects', 'slug', 'real.jsonl'), '{"a":1}\n')
    write(join(base, 'outside.txt'), 'SECRET OUTSIDE\n')
    const archive = join(base, 'archive')
    const manifest = await Manifest.load(join(archive, 'manifest.json'))
    const w = startArchiveWatcher({ roots: () => [{ profileId: 'p1', configDir: cfg }], manifest, archiveRoot: archive, debounceMs: 20, rescanMs: 60_000 })
    await w.ready
    await w.flush()
    const link = join(cfg, 'projects', 'slug', 'linked.jsonl')
    symlinkSync(join(base, 'outside.txt'), link)
    await sleep(400)
    await w.copyNow(link)
    await w.flush()
    expect(listFiles(join(archive, 'p1'))).toEqual(['projects/slug/real.jsonl'])
    await w.stop()
  })

  it('copyOne on a symlink skips it and writes nothing', async () => {
    const base = join(s.dir(), `c${++n}`)
    write(join(base, 'target.txt'), 'SECRET\n')
    const link = join(base, 'src', 'a.jsonl')
    write(join(base, 'src', 'keep'), '')
    symlinkSync(join(base, 'target.txt'), link)
    const archive = join(base, 'archive')
    const manifest = await Manifest.load(join(archive, 'manifest.json'))
    await expect(copyOne(link, join(archive, 'p1'), manifest)).resolves.toEqual({ kind: 'skip' })
    expect(listFiles(join(archive))).not.toContain('p1/a.jsonl')
    expect(manifest.sources()).toEqual([])
  })
})

describe('review round 1: pictures are never gzipped', () => {
  it('a picture of the archive (also upper case or versioned) stays plain after the 24 h gzip pass, a rollout is gzipped', async () => {
    const base = join(s.dir(), `c${++n}`)
    const home = makeCodexHome(base)
    write(join(home, 'generated_images', THREAD, 'B.JPG'), Buffer.from([1, 2, 3]))
    write(join(home, 'generated_images', THREAD, 'c.webp'), Buffer.from([4, 5, 6]))
    write(join(home, 'generated_images', THREAD, 'd.jpeg'), Buffer.from([7, 8]))
    const old = new Date('2026-01-01T00:00:00Z')
    for (const f of ['x.png', 'B.JPG', 'c.webp', 'd.jpeg']) utimesSync(join(home, 'generated_images', THREAD, f), old, old)
    utimesSync(join(home, 'sessions', '2026', '11', '16', ROLLOUT), old, old)
    const archive = join(base, 'archive')
    const manifest = await Manifest.load(join(archive, 'manifest.json'))
    await importExisting({ roots: () => [{ profileId: 'x1', configDir: home, layout: 'codex' }], manifest, archiveRoot: archive })
    await compressFinished(manifest, 24 * 3600 * 1000, { now: Date.parse('2026-06-01T00:00:00Z') })
    const files = listFiles(join(archive, 'x1'))
    for (const f of ['x.png', 'B.JPG', 'c.webp', 'd.jpeg']) expect(files).toContain(`codex/generated_images/${THREAD}/${f}`)
    expect(files.some((f) => f.endsWith('.gz') && f.includes('generated_images'))).toBe(false)
    expect(files).toContain(`codex/sessions/2026/11/16/${ROLLOUT}.gz`)
  })

  it('a picture-named file outside generated_images (a Claude tool result) is still gzipped', async () => {
    const base = join(s.dir(), `c${++n}`)
    const cfg = join(base, 'cfg')
    const f = join(cfg, 'projects', 'slug', 's1', 'tool-results', 'shot.png')
    write(f, Buffer.from([1, 2, 3, 4]))
    const old = new Date('2026-01-01T00:00:00Z')
    utimesSync(f, old, old)
    const archive = join(base, 'archive')
    const manifest = await Manifest.load(join(archive, 'manifest.json'))
    await importExisting({ roots: () => [{ profileId: 'p1', configDir: cfg }], manifest, archiveRoot: archive })
    await compressFinished(manifest, 24 * 3600 * 1000, { now: Date.parse('2026-06-01T00:00:00Z') })
    expect(listFiles(join(archive, 'p1'))).toEqual(['projects/slug/s1/tool-results/shot.png.gz'])
  })
})

describe('B1: archiveRoots', () => {
  const codex = makeAccount({ id: 'x1', label: 'Test-Codex', configDir: '/tmp/claunes-test/accounts/x1/codex', provider: 'codex' })
  const claude = makeAccount({ id: 'c1', label: 'Test-Claude', configDir: '/tmp/claunes-test/accounts/c1/claude' })
  const copilot = makeAccount({ id: 'p1', label: 'Test-Copilot', configDir: '/tmp/claunes-test/accounts/p1/copilot', provider: 'copilot' })

  it('has the Codex account with layout codex, the Claude account without a layout, and the Copilot account with layout copilot (slice 80a)', () => {
    const roots = archiveRoots({ CLAUNES_HOME: '/tmp/claunes-test' }, () => [claude, codex, copilot])
    expect(roots).toEqual([
      { profileId: 'c1', configDir: claude.configDir },
      { profileId: 'x1', configDir: codex.configDir, layout: 'codex' },
      { profileId: 'p1', configDir: copilot.configDir, layout: 'copilot' }
    ])
  })
})

describe('codexLayout', () => {
  it('the three folders', () => {
    expect([...CODEX_ARCHIVE_DIRS]).toEqual(['sessions', 'archived_sessions', 'generated_images'])
  })

  it('codexArchivable accepts rollouts and pictures below their folders and nothing else', () => {
    const yes = [
      `sessions/2026/11/16/${ROLLOUT}`, `sessions/2026/11/16/${ROLLOUT}.zst`, `archived_sessions/${ROLLOUT}`,
      'generated_images/t/a.png', 'generated_images/t/a.jpg', 'generated_images/t/a.jpeg', 'generated_images/t/a.webp'
    ]
    const no = [
      'auth.json', 'sessions/auth.json', 'state_5.sqlite', 'sessions/x/state_5.sqlite', 'history.jsonl', 'config.toml', 'installation_id',
      'sessions/2026/notes.jsonl', `sessions/2026/${ROLLOUT}.lock`, 'sessions/2026/rollout-a.json', 'generated_images/t/a.txt', 'generated_images/t/auth.json',
      'generated_images/t/a.png.tmp', 'cache/rollout-a.jsonl', 'skills/a.png', `sessions/../auth.json`, `sessions/../${ROLLOUT}`, '', 'sessions', `generated_images/a.gif`
    ]
    for (const p of yes) expect(codexArchivable(p), p).toBe(true)
    for (const p of no) expect(codexArchivable(p), p).toBe(false)
  })

  it('codexArchiveDirFor maps a source to <archive>/<id>/codex/<folder below the home> and refuses anything else', () => {
    const root: ArchiveRoot = { profileId: 'x1', configDir: '/h', layout: 'codex' }
    expect(codexArchiveDirFor('/arch', root, `/h/sessions/2026/11/16/${ROLLOUT}`)).toBe(join('/arch/x1/codex/sessions/2026/11/16'))
    expect(codexArchiveDirFor('/arch', root, `/h/archived_sessions/${ROLLOUT}`)).toBe(join('/arch/x1/codex/archived_sessions'))
    expect(archiveDirFor('/arch', root, '/h/generated_images/t/a.png')).toBe(join('/arch/x1/codex/generated_images/t'))
    expect(() => codexArchiveDirFor('/arch', root, '/h/auth.json')).toThrow()
    expect(() => codexArchiveDirFor('/arch', root, '/h/sessions/auth.json')).toThrow()
    expect(() => codexArchiveDirFor('/arch', root, '/h/sessions/../auth.json')).toThrow()
    expect(() => codexArchiveDirFor('/arch', root, '/other/sessions/a.jsonl')).toThrow()
    // a Claude root is unchanged
    expect(archiveDirFor('/arch', { profileId: 'p1', configDir: '/cfg' }, '/cfg/projects/slug/a.jsonl')).toBe(join('/arch/p1/projects/slug'))
  })
})


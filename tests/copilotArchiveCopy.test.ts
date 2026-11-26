import { mkdirSync, readFileSync, readdirSync, symlinkSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { compressFinished } from '../src/main/archive/copy/compress'
import { archiveDirFor, type ArchiveRoot } from '../src/main/archive/copy/copier'
import { COPILOT_SESSION_FILES, COPILOT_SESSION_FOLDERS, SESSION_DIR, copilotArchivable, copilotArchiveDirFor } from '../src/main/archive/copy/copilotLayout'
import { importExisting } from '../src/main/archive/copy/importer'
import { Manifest } from '../src/main/archive/copy/manifest'
import { archiveRoots } from '../src/main/archive/copy/roots'
import { startArchiveWatcher } from '../src/main/archive/copy/watcher'
import { makeAccount } from './fakes/sessionsHarness'
import { useScratch, write } from './archiveCopy.helpers'

// Slice 80a, B1: a Copilot home is copied selectively (the conversation files of session-state/<id>/ only). Temp folders only; nothing reads ~/.copilot.
const s = useScratch()
let n = 0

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

const WANTED = [
  'session-state/s1/events.jsonl',
  'session-state/s1/workspace.yaml',
  'session-state/s1/plan.md',
  'session-state/s1/checkpoints/c1.md',
  'session-state/s1/files/out.txt',
  'session-state/s1/research/r.md'
]

/** A Copilot home as Copilot leaves it, plus everything that must never be copied. */
function makeCopilotHome(base: string): string {
  const home = join(base, 'copilot-home')
  write(join(home, 'config.json'), '{"loggedInUsers":"SECRET"}')
  write(join(home, 'settings.json'), '{}')
  write(join(home, 'logs', 'process-1.log'), 'log\n')
  write(join(home, 'session-store.db'), 'SQLite format 3')
  write(join(home, 'session-state', '.session-operation-locks', 'a.lock'), '')
  write(join(home, 'session-state', 's1', 'events.jsonl'), '{"type":"session.start","data":{}}\n')
  write(join(home, 'session-state', 's1', 'workspace.yaml'), 'id: s1\n')
  write(join(home, 'session-state', 's1', 'plan.md'), '# plan\n')
  write(join(home, 'session-state', 's1', 'session.db'), 'SQLite format 3')
  write(join(home, 'session-state', 's1', 'session.db-wal'), 'wal')
  write(join(home, 'session-state', 's1', 'inuse.9.lock'), '')
  write(join(home, 'session-state', 's1', 'inuse.9.hold'), '')
  write(join(home, 'session-state', 's1', '.workspace-fork.lock'), '')
  write(join(home, 'session-state', 's1', 'checkpoints', 'c1.md'), 'checkpoint\n')
  write(join(home, 'session-state', 's1', 'files', 'out.txt'), 'out\n')
  write(join(home, 'session-state', 's1', 'research', 'r.md'), 'research\n')
  write(join(home, 'session-state', 's1', 'stray.txt'), 'stray\n')
  return home
}

const root = (home: string): ArchiveRoot => ({ profileId: 'p1', configDir: home, layout: 'copilot' })

describe('copilotArchivable', () => {
  it('is true for the conversation files and false for everything else', () => {
    for (const ok of ['session-state/s1/events.jsonl', 'session-state/s1/workspace.yaml', 'session-state/s1/plan.md', 'session-state/s1/checkpoints/c1.md', 'session-state/s1/files/a/b.txt', 'session-state/s1/research/r.md']) {
      expect(copilotArchivable(ok), ok).toBe(true)
    }
    for (const bad of [
      'session-state/../config.json', 'session-state/.x/events.jsonl', 'session-state/s1/sub/events.jsonl', 'config.json', 'logs/x.log', 'session-state/s1/session.db',
      'session-state/s1/session.db-wal', 'session-state/s1/inuse.9.lock', 'session-state/s1/inuse.9.hold', 'session-state/s1/.workspace-fork.lock', 'session-state/s1/stray.txt',
      'session-state/s1/files/session.db', 'session-state/s1/files/x.lock', 'session-state/s1/files/.hidden', 'session-state/s1/.files/a.txt', 'session-state/s1', 'session-state/events.jsonl',
      'session-state/.session-operation-locks/a.lock', 'session-state/s1//events.jsonl', 'session-state/' + 'a'.repeat(129) + '/events.jsonl'
    ]) {
      expect(copilotArchivable(bad), bad).toBe(false)
    }
  })

  it('exports the allow-list and the folder name pattern', () => {
    expect([...COPILOT_SESSION_FILES]).toEqual(['events.jsonl', 'workspace.yaml', 'plan.md'])
    expect([...COPILOT_SESSION_FOLDERS]).toEqual(['checkpoints', 'files', 'research'])
    expect(SESSION_DIR.test('11111111-2222-4333-8444-555555555555')).toBe(true)
    expect(SESSION_DIR.test('.x')).toBe(false)
    expect(SESSION_DIR.test('a/b')).toBe(false)
  })
})

describe('copilotArchiveDirFor', () => {
  it('maps to <archive>/<account>/copilot/<folder below the home> and throws for anything refused', () => {
    const r = root('/h/copilot')
    expect(copilotArchiveDirFor('/arch', r, '/h/copilot/session-state/s1/events.jsonl')).toBe(join('/arch/p1/copilot/session-state/s1'))
    expect(copilotArchiveDirFor('/arch', r, '/h/copilot/session-state/s1/files/out.txt')).toBe(join('/arch/p1/copilot/session-state/s1/files'))
    expect(archiveDirFor('/arch', r, '/h/copilot/session-state/s1/events.jsonl')).toBe(join('/arch/p1/copilot/session-state/s1'))
    for (const bad of ['/h/copilot/config.json', '/h/copilot/session-state/s1/session.db', '/h/copilot/session-state/../config.json', '/elsewhere/session-state/s1/events.jsonl', '/h/copilot']) {
      expect(() => copilotArchiveDirFor('/arch', r, bad), bad).toThrow('source is not a Copilot session file below the Copilot home')
    }
  })
})

describe('importExisting of a Copilot home', () => {
  it('the archive holds exactly the six conversation files, byte-identical, and nothing else', async () => {
    const base = join(s.dir(), `c${++n}`)
    const home = makeCopilotHome(base)
    const archive = join(base, 'archive')
    const manifest = await Manifest.load(join(archive, 'manifest.json'))
    const result = await importExisting({ roots: () => [root(home)], manifest, archiveRoot: archive })
    expect(result).toMatchObject({ total: 6, copied: 6, failed: 0 })
    expect(listFiles(join(archive, 'p1'))).toEqual(WANTED.map((p) => `copilot/${p}`).sort())
    for (const w of WANTED) {
      expect(readFileSync(join(archive, 'p1', 'copilot', w)).equals(readFileSync(join(home, w)))).toBe(true)
    }
  })

  it('a symlink inside files/ pointing at config.json is not copied', async () => {
    const base = join(s.dir(), `c${++n}`)
    const home = makeCopilotHome(base)
    symlinkSync(join(home, 'config.json'), join(home, 'session-state', 's1', 'files', 'link'))
    symlinkSync(join(home, 'config.json'), join(home, 'session-state', 's1', 'research', 'link.md'))
    const archive = join(base, 'archive')
    const manifest = await Manifest.load(join(archive, 'manifest.json'))
    await importExisting({ roots: () => [root(home)], manifest, archiveRoot: archive })
    expect(listFiles(join(archive, 'p1'))).toEqual(WANTED.map((p) => `copilot/${p}`).sort())
  })

  it('a Copilot home without session-state copies nothing and does not fail', async () => {
    const base = join(s.dir(), `c${++n}`)
    const home = join(base, 'copilot-home')
    write(join(home, 'config.json'), 'SECRET')
    const archive = join(base, 'archive')
    const manifest = await Manifest.load(join(archive, 'manifest.json'))
    const result = await importExisting({ roots: () => [root(home)], manifest, archiveRoot: archive })
    expect(result).toMatchObject({ total: 0, copied: 0, failed: 0 })
    expect(listFiles(join(archive, 'p1'))).toEqual([])
  })
})

describe('archiveRoots', () => {
  const claude = makeAccount({ id: 'c1', label: 'Test-Claude', configDir: '/tmp/claunes-test/accounts/c1/claude' })
  const copilot = makeAccount({ id: 'p1', label: 'Test-Copilot', configDir: '/tmp/claunes-test/accounts/p1/copilot', provider: 'copilot' })
  const codex = makeAccount({ id: 'x1', label: 'Test-Codex', configDir: '/tmp/claunes-test/accounts/x1/codex', provider: 'codex' })

  it('holds the Copilot account with layout copilot, after the others in account order', () => {
    const roots = archiveRoots({ CLAUNES_HOME: '/tmp/claunes-test' }, () => [claude, copilot, codex])
    expect(roots).toEqual([
      { profileId: 'c1', configDir: claude.configDir },
      { profileId: 'p1', configDir: copilot.configDir, layout: 'copilot' },
      { profileId: 'x1', configDir: codex.configDir, layout: 'codex' }
    ])
  })
})

describe('compressFinished on a Copilot copy set', () => {
  it('gzips events.jsonl and leaves workspace.yaml and files/out.txt plain', async () => {
    const base = join(s.dir(), `c${++n}`)
    const home = makeCopilotHome(base)
    const old = new Date('2026-01-01T00:00:00Z')
    for (const w of WANTED) utimesSync(join(home, w), old, old)
    const archive = join(base, 'archive')
    const manifest = await Manifest.load(join(archive, 'manifest.json'))
    await importExisting({ roots: () => [root(home)], manifest, archiveRoot: archive })
    await compressFinished(manifest, 24 * 3600 * 1000, { now: Date.parse('2026-06-01T00:00:00Z') })
    const files = listFiles(join(archive, 'p1'))
    expect(files).toContain('copilot/session-state/s1/events.jsonl.gz')
    expect(files).not.toContain('copilot/session-state/s1/events.jsonl')
    for (const plain of ['workspace.yaml', 'plan.md', 'checkpoints/c1.md', 'files/out.txt', 'research/r.md']) {
      expect(files, plain).toContain(`copilot/session-state/s1/${plain}`)
      expect(files).not.toContain(`copilot/session-state/s1/${plain}.gz`)
    }
  })

  it('an events.jsonl below files/ stays plain; only the session folder\'s own events file is gzipped', async () => {
    const base = join(s.dir(), `c${++n}`)
    const home = makeCopilotHome(base)
    const nested = join(home, 'session-state', 's1', 'files', 'events.jsonl')
    write(nested, 'nested\n')
    const old = new Date('2026-01-01T00:00:00Z')
    for (const w of [...WANTED, 'session-state/s1/files/events.jsonl']) utimesSync(join(home, w), old, old)
    const archive = join(base, 'archive')
    const manifest = await Manifest.load(join(archive, 'manifest.json'))
    await importExisting({ roots: () => [root(home)], manifest, archiveRoot: archive })
    await compressFinished(manifest, 24 * 3600 * 1000, { now: Date.parse('2026-06-01T00:00:00Z') })
    const files = listFiles(join(archive, 'p1'))
    expect(files).toContain('copilot/session-state/s1/files/events.jsonl')
    expect(files).not.toContain('copilot/session-state/s1/files/events.jsonl.gz')
    expect(files).toContain('copilot/session-state/s1/events.jsonl.gz')
  })

  it('a versioned events copy (events.v2.jsonl) is gzipped too', async () => {
    const base = join(s.dir(), `c${++n}`)
    const home = join(base, 'copilot-home')
    const ev = join(home, 'session-state', 's1', 'events.jsonl')
    write(ev, 'a long first line of events\n'.repeat(5))
    const old = new Date('2026-01-01T00:00:00Z')
    utimesSync(ev, old, old)
    const archive = join(base, 'archive')
    const manifest = await Manifest.load(join(archive, 'manifest.json'))
    await importExisting({ roots: () => [root(home)], manifest, archiveRoot: archive })
    write(ev, 'short\n') // shorter than the copy: a new version
    utimesSync(ev, old, old)
    await importExisting({ roots: () => [root(home)], manifest, archiveRoot: archive })
    await compressFinished(manifest, 24 * 3600 * 1000, { now: Date.parse('2026-06-01T00:00:00Z') })
    expect(listFiles(join(archive, 'p1'))).toEqual(['copilot/session-state/s1/events.jsonl.gz', 'copilot/session-state/s1/events.v2.jsonl.gz'])
  })
})

describe('the watcher on a Copilot home', () => {
  it('a home without session-state starts without an error; once the folder and a file appear, a rescan copies it (and only conversation files)', async () => {
    const base = join(s.dir(), `c${++n}`)
    const home = join(base, 'copilot-home')
    mkdirSync(home, { recursive: true })
    write(join(home, 'config.json'), 'SECRET')
    const archive = join(base, 'archive')
    const manifest = await Manifest.load(join(archive, 'manifest.json'))
    const w = startArchiveWatcher({ roots: () => [root(home)], manifest, archiveRoot: archive, debounceMs: 20, rescanMs: 60_000 })
    await w.ready
    await w.flush()
    expect(listFiles(join(archive, 'p1'))).toEqual([])
    write(join(home, 'session-state', 's2', 'events.jsonl'), '{"type":"session.start","data":{}}\n')
    write(join(home, 'session-state', 's2', 'session.db'), 'SQLite format 3')
    write(join(home, 'session-state', 's2', 'inuse.1.lock'), '')
    await w.rescan()
    await w.flush()
    expect(listFiles(join(archive, 'p1'))).toEqual(['copilot/session-state/s2/events.jsonl'])
    await w.stop()
  })
})

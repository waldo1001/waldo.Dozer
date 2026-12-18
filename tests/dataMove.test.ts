import Database from 'better-sqlite3'
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../src/main/db/database'
import { copyLayout, moveDataFolder, type MoveDeps, type MoveInject } from '../src/main/platform/dataMove'

// Real links, a real rename and POSIX paths: Windows runs its own check (junctions, probe Q8, run by Gunter).
describe.skipIf(process.platform === 'win32')('moveDataFolder (slice 190c)', () => {
  let root: string
  let OLD: string
  let NEW: string
  let oldAppData: string
  const SESSION = '11111111-2222-4333-8444-555555555555'
  const NOW = new Date('2026-12-20T10:00:00.000Z')

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-move-')))
    OLD = join(root, '.claunes')
    NEW = join(root, '.dozer')
    oldAppData = join(root, 'appdata', 'waldo-claunes-agents')
    mkdirSync(oldAppData, { recursive: true })
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  const deps = (over: Partial<MoveDeps> = {}): MoveDeps => ({ oldHome: OLD, newHome: NEW, oldAppData, platform: 'darwin', isAlive: () => false, now: () => NOW, ...over })

  /** Builds an old data folder as the last Claunes Agents left it, inside `home` (OLD by default). */
  function makeOld(home = OLD, opts: { wal?: boolean } = {}): void {
    mkdirSync(join(home, 'accounts', 'a1', 'claude', 'projects', '-work-proj'), { recursive: true })
    writeFileSync(join(home, 'accounts', 'a1', 'claude', '.claude.json'), '{"login":"fixture"}')
    writeFileSync(join(home, 'accounts', 'a1', 'claude', 'projects', '-work-proj', `${SESSION}.jsonl`), '{"line":1}\n')
    mkdirSync(join(home, 'chat-cwd'), { recursive: true })
    mkdirSync(join(home, 'archive', 'a1'), { recursive: true })
    writeFileSync(join(home, 'archive', 'a1', `${SESSION}.jsonl`), '{"line":1}\n')
    mkdirSync(join(home, 'retros'), { recursive: true })
    writeFileSync(join(home, 'retros', 'r1.md'), '# note\n')
    const configDir = join(home, 'accounts', 'a1', 'claude')
    writeFileSync(
      join(home, 'profiles.json'),
      JSON.stringify({ version: 2, accounts: [{ id: 'a1', label: 'Test-Acc', configDir }], profiles: [] })
    )
    const manifest = {
      version: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
      files: {
        [join(configDir, 'projects', '-work-proj', `${SESSION}.jsonl`)]: [
          { archivePath: join(home, 'archive', 'a1', `${SESSION}.jsonl`), version: 1, bytesCopied: 11, sourceSize: 11, sourceMtime: '2026-01-01T00:00:00.000Z', compressed: false, copiedAt: '2026-01-01T00:00:00.000Z' }
        ]
      }
    }
    writeFileSync(join(home, 'archive', 'manifest.json'), JSON.stringify(manifest))
    const cdb = openDatabase(join(home, 'claunes.db'))
    try {
      if (opts.wal) cdb.db.pragma('wal_autocheckpoint = 0')
      const db = cdb.db
      const session = db.prepare("INSERT INTO sessions (id, profile_id, project_path, origin, status, started_at) VALUES (?, 'p1', ?, 'claunes', 'done', '2026-01-01T00:00:00.000Z')")
      session.run('chat1', join(home, 'chat-cwd'))
      session.run(SESSION, '/work/proj')
      db.prepare("INSERT INTO projects (path, last_used_at) VALUES (?, '2026-01-01T00:00:00.000Z')").run(join(home, 'chat-cwd'))
      db.prepare("INSERT INTO projects (path, last_used_at) VALUES ('/work/proj', '2026-01-01T00:00:00.000Z')").run()
      db.prepare("INSERT INTO archive_files (session_id, profile_id, source_path, archive_path, bytes_copied, source_size, source_mtime, copied_at) VALUES (?, 'p1', ?, ?, 11, 11, 'm', 'c')").run(
        SESSION,
        join(configDir, 'projects', '-work-proj', `${SESSION}.jsonl`),
        join(home, 'archive', 'a1', `${SESSION}.jsonl`)
      )
      db.prepare("INSERT INTO retros (id, profile_id, note_path, created_at) VALUES ('r1', 'p1', ?, 'c')").run(join(home, 'retros', 'r1.md'))
      const schedule = db.prepare("INSERT INTO schedules (id, name, prompt, cron, permission_mode, profile_id, project_path, created_at, updated_at) VALUES (?, 'n', 'p', '0 9 * * *', 'default', 'p1', ?, 'c', 'c')")
      schedule.run('s-chat', join(home, 'chat-cwd'))
      schedule.run('s-proj', '/work/proj')
      const remote = db.prepare("INSERT INTO space_remote_folders (space_path, host_id, remote_path, updated_at) VALUES (?, 'h1', '/srv/x', 'c')")
      remote.run(join(home, 'chat-cwd'))
      remote.run('/work/proj')
    } finally {
      cdb.close()
    }
  }

  /** A database whose rows sit only in its -wal file: the files are copied while the connection is open. */
  function makeOldWithWal(): void {
    const stage = join(root, 'stage')
    makeOld(stage)
    // Re-open, add rows with autocheckpoint off, copy db + wal away while still open, then discard the original.
    const db = new Database(join(stage, 'claunes.db'))
    db.pragma('journal_mode = WAL')
    db.pragma('wal_autocheckpoint = 0')
    db.prepare("INSERT INTO sessions (id, profile_id, project_path, origin, status, started_at) VALUES ('walrow', 'p1', '/work/wal', 'claunes', 'done', 'x')").run()
    mkdirSync(OLD, { recursive: true })
    for (const entry of readdirSync(stage)) if (!entry.startsWith('claunes.db')) renameSync(join(stage, entry), join(OLD, entry))
    copyFileSync(join(stage, 'claunes.db'), join(OLD, 'claunes.db'))
    copyFileSync(join(stage, 'claunes.db-wal'), join(OLD, 'claunes.db-wal'))
    db.close()
    rmSync(stage, { recursive: true, force: true })
    expect(readFileSync(join(OLD, 'claunes.db-wal')).length).toBeGreaterThan(0)
  }

  /** The profiles.json an old install keeps: an account whose configDir names the OLD folder, as written before the move. */
  const writeOldProfiles = (home: string): void =>
    writeFileSync(join(home, 'profiles.json'), JSON.stringify({ version: 2, accounts: [{ id: 'a1', label: 'Test-Acc', configDir: join(OLD, 'accounts', 'a1', 'claude') }], profiles: [] }))

  const rows = (file: string, sql: string): Record<string, unknown>[] => {
    const db = new Database(file, { readonly: true })
    try {
      return db.prepare(sql).all() as Record<string, unknown>[]
    } finally {
      db.close()
    }
  }
  const listing = (dir: string): string[] => {
    const out: string[] = []
    const walk = (d: string): void => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = join(d, e.name)
        if (e.isDirectory()) walk(p)
        else out.push(p.slice(dir.length + 1))
      }
    }
    walk(dir)
    return out.sort()
  }
  const isLink = (p: string): boolean => {
    try {
      return lstatSync(p).isSymbolicLink()
    } catch {
      return false
    }
  }

  describe('the table', () => {
    it('missing, missing: fresh, nothing created', () => {
      expect(moveDataFolder(deps())).toEqual({ kind: 'fresh' })
      expect(existsSync(OLD)).toBe(false)
      expect(existsSync(NEW)).toBe(false)
    })

    it('real folder, missing: moved. NEW is the real folder, OLD links to it, the db is dozer.db, the marker is there', () => {
      makeOld()
      expect(moveDataFolder(deps())).toEqual({ kind: 'moved' })
      expect(isLink(OLD)).toBe(true)
      expect(realpathSync(OLD)).toBe(NEW)
      expect(readlinkSync(OLD)).toBe(NEW)
      expect(lstatSync(NEW).isDirectory()).toBe(true)
      expect(existsSync(join(NEW, 'dozer.db'))).toBe(true)
      expect(existsSync(join(NEW, 'claunes.db'))).toBe(false)
      expect(JSON.parse(readFileSync(join(NEW, 'moved.json'), 'utf8'))).toEqual({ from: OLD, at: NOW.toISOString(), noticeDismissed: false })
      // the account folder came along, untouched
      expect(readFileSync(join(NEW, 'accounts', 'a1', 'claude', '.claude.json'), 'utf8')).toBe('{"login":"fixture"}')
      expect(readFileSync(join(OLD, 'accounts', 'a1', 'claude', '.claude.json'), 'utf8')).toBe('{"login":"fixture"}')
    })

    it('link to NEW, real folder, marker present: done, nothing changes', () => {
      makeOld()
      moveDataFolder(deps())
      const before = listing(NEW)
      const marker = readFileSync(join(NEW, 'moved.json'), 'utf8')
      expect(moveDataFolder(deps({ now: () => new Date('2027-01-01T00:00:00.000Z') }))).toEqual({ kind: 'done' })
      expect(listing(NEW)).toEqual(before)
      expect(readFileSync(join(NEW, 'moved.json'), 'utf8')).toBe(marker)
    })

    it('link to NEW, real folder, marker missing: steps 5-8 again, moved', () => {
      makeOld()
      moveDataFolder(deps())
      rmSync(join(NEW, 'moved.json'))
      expect(moveDataFolder(deps())).toEqual({ kind: 'moved' })
      expect(existsSync(join(NEW, 'moved.json'))).toBe(true)
    })

    it('missing, real folder whose profiles.json names a path below OLD: the link is made, then steps 5-8', () => {
      makeOld(NEW)
      writeOldProfiles(NEW)
      expect(moveDataFolder(deps())).toEqual({ kind: 'moved' })
      expect(isLink(OLD)).toBe(true)
      expect(readlinkSync(OLD)).toBe(NEW)
      expect(existsSync(join(NEW, 'moved.json'))).toBe(true)
      expect(existsSync(join(NEW, 'dozer.db'))).toBe(true)
    })

    it('missing, real folder whose profiles.json names a path below OLD, marker present: the link is made, done', () => {
      makeOld(NEW)
      writeOldProfiles(NEW)
      renameSync(join(NEW, 'claunes.db'), join(NEW, 'dozer.db'))
      writeFileSync(join(NEW, 'moved.json'), JSON.stringify({ from: OLD, at: 'x', noticeDismissed: true }))
      expect(moveDataFolder(deps())).toEqual({ kind: 'done' })
      expect(isLink(OLD)).toBe(true)
      expect(JSON.parse(readFileSync(join(NEW, 'moved.json'), 'utf8')).noticeDismissed).toBe(true)
    })

    it('missing, real folder that names nothing below OLD (a fresh Dozer): done, no link, no marker', () => {
      mkdirSync(NEW)
      writeFileSync(join(NEW, 'profiles.json'), JSON.stringify({ version: 2, accounts: [{ id: 'a', configDir: join(NEW, 'accounts', 'a', 'claude') }], profiles: [] }))
      expect(moveDataFolder(deps())).toEqual({ kind: 'done' })
      expect(existsSync(OLD)).toBe(false)
      expect(existsSync(join(NEW, 'moved.json'))).toBe(false)
    })

    it('missing, real folder without profiles.json: done', () => {
      mkdirSync(NEW)
      expect(moveDataFolder(deps())).toEqual({ kind: 'done' })
      expect(existsSync(OLD)).toBe(false)
    })

    it('real folder, anything that exists: refused, both folders unchanged', () => {
      makeOld()
      mkdirSync(NEW)
      writeFileSync(join(NEW, 'keep.txt'), 'x')
      const beforeOld = listing(OLD)
      expect(moveDataFolder(deps())).toEqual({
        kind: 'refused',
        text: 'Both ~/.claunes and ~/.dozer exist. Nothing was changed. Move one of them away, then open Dozer again.'
      })
      expect(listing(OLD)).toEqual(beforeOld)
      expect(listing(NEW)).toEqual(['keep.txt'])
      expect(isLink(OLD)).toBe(false)
    })

    it('real folder, a file at NEW: also refused', () => {
      makeOld()
      writeFileSync(NEW, 'x')
      expect(moveDataFolder(deps()).kind).toBe('refused')
      expect(lstatSync(OLD).isDirectory()).toBe(true)
    })

    it('link to another place: refused, whatever NEW is', () => {
      const other = join(root, 'elsewhere')
      mkdirSync(other)
      symlinkSync(other, OLD, 'dir')
      const text = '~/.claunes is a link to another folder. Nothing was changed.'
      expect(moveDataFolder(deps())).toEqual({ kind: 'refused', text })
      mkdirSync(NEW)
      expect(moveDataFolder(deps())).toEqual({ kind: 'refused', text })
      expect(readlinkSync(OLD)).toBe(other)
    })
  })

  describe('the rows of the second review (P18, P19)', () => {
    const MAC = 'The data folder could not be moved: ~/.claunes links to ~/.dozer, which is missing. Put ~/.dozer back from the Trash, then open Dozer again.'
    const WIN =
      'The data folder could not be moved: %USERPROFILE%\\.claunes links to %USERPROFILE%\\.dozer, which is missing. Put %USERPROFILE%\\.dozer back from the Recycle Bin, then open Dozer again.'

    it('P18: a link to NEW where NEW is missing refuses with its own text, and changes nothing', () => {
      symlinkSync(NEW, OLD, 'dir')
      expect(moveDataFolder(deps())).toEqual({ kind: 'refused', text: MAC })
      expect(readlinkSync(OLD)).toBe(NEW)
      expect(existsSync(NEW)).toBe(false)
    })

    it('P18: the same where NEW is a plain file', () => {
      writeFileSync(NEW, 'x')
      symlinkSync(NEW, OLD)
      expect(moveDataFolder(deps())).toEqual({ kind: 'refused', text: MAC })
      expect(readFileSync(NEW, 'utf8')).toBe('x')
    })

    it('P18: on Windows the text names %USERPROFILE% and the Recycle Bin', () => {
      symlinkSync(NEW, OLD, 'dir')
      expect(moveDataFolder(deps({ platform: 'win32' }))).toEqual({ kind: 'refused', text: WIN })
    })

    it('P19: OLD missing and NEW a plain file refuses, not done', () => {
      writeFileSync(NEW, 'x')
      expect(moveDataFolder(deps())).toEqual({ kind: 'refused', text: 'The data folder could not be moved: ~/.dozer is not a folder. Nothing was changed.' })
      expect(readFileSync(NEW, 'utf8')).toBe('x')
      expect(existsSync(OLD)).toBe(false)
    })

    // Review of 190c (decision 2194): a link at NEW is followed; `done` only when it leads to a folder.
    it('P19: OLD missing and NEW a link to a folder: done, nothing changes', () => {
      const elsewhere = join(root, 'elsewhere')
      mkdirSync(elsewhere)
      symlinkSync(elsewhere, NEW, 'dir')
      expect(moveDataFolder(deps())).toEqual({ kind: 'done' })
      expect(existsSync(OLD)).toBe(false)
    })

    it('P19: OLD missing and NEW a link to a plain file: the same refusal as a plain file', () => {
      writeFileSync(join(root, 'afile'), 'x')
      symlinkSync(join(root, 'afile'), NEW)
      expect(moveDataFolder(deps())).toEqual({ kind: 'refused', text: 'The data folder could not be moved: ~/.dozer is not a folder. Nothing was changed.' })
      expect(existsSync(OLD)).toBe(false)
    })

    it('P19: OLD missing and NEW a link to nothing: the same refusal', () => {
      symlinkSync(join(root, 'gone'), NEW)
      expect(moveDataFolder(deps())).toEqual({ kind: 'refused', text: 'The data folder could not be moved: ~/.dozer is not a folder. Nothing was changed.' })
      expect(lstatSync(NEW).isSymbolicLink()).toBe(true)
      expect(existsSync(OLD)).toBe(false)
    })
  })

  describe('step 2: the checkpoint', () => {
    it('rows that sit only in the -wal file are in dozer.db after the move', () => {
      makeOldWithWal()
      expect(moveDataFolder(deps())).toEqual({ kind: 'moved' })
      const ids = rows(join(NEW, 'dozer.db'), 'SELECT id FROM sessions ORDER BY id').map((r) => r['id'])
      expect(ids).toEqual(['chat1', SESSION, 'walrow'].sort())
    })

    it('a folder without a database moves too', () => {
      mkdirSync(join(OLD, 'accounts'), { recursive: true })
      expect(moveDataFolder(deps())).toEqual({ kind: 'moved' })
      expect(existsSync(join(NEW, 'moved.json'))).toBe(true)
      expect(existsSync(join(NEW, 'dozer.db'))).toBe(false)
    })
  })

  describe('step 6 and 7: what is rewritten', () => {
    it('archive_path, note_path, chat project_path, projects.path and the manifest follow; source_path, profiles.json and ordinary paths do not', () => {
      makeOld()
      const profilesBefore = readFileSync(join(OLD, 'profiles.json'), 'utf8')
      const source = join(OLD, 'accounts', 'a1', 'claude', 'projects', '-work-proj', `${SESSION}.jsonl`)
      moveDataFolder(deps())
      const db = join(NEW, 'dozer.db')
      expect(rows(db, 'SELECT archive_path, source_path FROM archive_files')).toEqual([{ archive_path: join(NEW, 'archive', 'a1', `${SESSION}.jsonl`), source_path: source }])
      expect(rows(db, 'SELECT note_path FROM retros')).toEqual([{ note_path: join(NEW, 'retros', 'r1.md') }])
      expect(rows(db, "SELECT project_path FROM sessions WHERE id = 'chat1'")).toEqual([{ project_path: join(NEW, 'chat-cwd') }])
      expect(rows(db, `SELECT project_path FROM sessions WHERE id = '${SESSION}'`)).toEqual([{ project_path: '/work/proj' }])
      expect(rows(db, 'SELECT path FROM projects ORDER BY path').map((r) => r['path'])).toEqual([join(NEW, 'chat-cwd'), '/work/proj'].sort())
      const manifest = JSON.parse(readFileSync(join(NEW, 'archive', 'manifest.json'), 'utf8')) as { files: Record<string, { archivePath: string }[]>; createdAt: string }
      expect(Object.keys(manifest.files)).toEqual([source])
      expect(manifest.files[source]?.[0]?.archivePath).toBe(join(NEW, 'archive', 'a1', `${SESSION}.jsonl`))
      expect(manifest.createdAt).toBe('2026-01-01T00:00:00.000Z')
      expect(readFileSync(join(NEW, 'profiles.json'), 'utf8')).toBe(profilesBefore)
    })

    it('a sibling folder that only starts with the old name is not rewritten', () => {
      makeOld()
      const db = new Database(join(OLD, 'claunes.db'))
      db.prepare("INSERT INTO retros (id, profile_id, note_path, created_at) VALUES ('r2', 'p1', ?, 'c')").run(`${OLD}-other${sep}n.md`)
      db.close()
      moveDataFolder(deps())
      expect(rows(join(NEW, 'dozer.db'), "SELECT note_path FROM retros WHERE id = 'r2'")).toEqual([{ note_path: `${OLD}-other${sep}n.md` }])
    })

    it('when projects already has the new chat path, the old row goes', () => {
      makeOld()
      const db = new Database(join(OLD, 'claunes.db'))
      db.prepare("INSERT INTO projects (path, last_used_at) VALUES (?, 'z')").run(join(NEW, 'chat-cwd'))
      db.close()
      expect(moveDataFolder(deps())).toEqual({ kind: 'moved' })
      const paths = rows(join(NEW, 'dozer.db'), 'SELECT path FROM projects ORDER BY path').map((r) => r['path'])
      expect(paths).toEqual([join(NEW, 'chat-cwd'), '/work/proj'].sort())
    })

    it('P21: schedules.project_path of a chat follows, space_remote_folders.space_path follows by prefix, others stay', () => {
      makeOld()
      const db = new Database(join(OLD, 'claunes.db'))
      db.prepare("INSERT INTO space_remote_folders (space_path, host_id, remote_path, updated_at) VALUES (?, 'h1', '/srv/y', 'c')").run(join(OLD, 'spaces', 'sub'))
      db.prepare("INSERT INTO space_remote_folders (space_path, host_id, remote_path, updated_at) VALUES (?, 'h1', '/srv/z', 'c')").run(`${OLD}-other${sep}q`)
      db.close()
      moveDataFolder(deps())
      const file = join(NEW, 'dozer.db')
      expect(rows(file, 'SELECT id, project_path FROM schedules ORDER BY id')).toEqual([
        { id: 's-chat', project_path: join(NEW, 'chat-cwd') },
        { id: 's-proj', project_path: '/work/proj' }
      ])
      expect(rows(file, 'SELECT space_path FROM space_remote_folders ORDER BY space_path').map((r) => r['space_path'])).toEqual(
        [join(NEW, 'chat-cwd'), join(NEW, 'spaces', 'sub'), `${OLD}-other${sep}q`, '/work/proj'].sort()
      )
    })

    it('P21: run twice, step 6 changes nothing the second time', () => {
      makeOld()
      moveDataFolder(deps())
      const file = join(NEW, 'dozer.db')
      const q = "SELECT project_path AS v FROM schedules UNION ALL SELECT space_path FROM space_remote_folders UNION ALL SELECT project_path FROM sessions ORDER BY 1"
      const first = rows(file, q)
      rmSync(join(NEW, 'moved.json'))
      expect(moveDataFolder(deps())).toEqual({ kind: 'moved' })
      expect(rows(file, q)).toEqual(first)
    })

    it('an unreadable manifest is left alone', () => {
      makeOld()
      writeFileSync(join(OLD, 'archive', 'manifest.json'), '{not json')
      expect(moveDataFolder(deps())).toEqual({ kind: 'moved' })
      expect(readFileSync(join(NEW, 'archive', 'manifest.json'), 'utf8')).toBe('{not json')
    })
  })

  describe('interrupted and run again', () => {
    const snapshot = (): { files: string[]; db: unknown; manifest: string; link: string | null; marker: unknown } => ({
      files: listing(NEW).filter((f) => !f.endsWith('-wal') && !f.endsWith('-shm') && !f.endsWith('-journal')),
      db: rows(join(NEW, 'dozer.db'), 'SELECT archive_path FROM archive_files UNION ALL SELECT note_path FROM retros UNION ALL SELECT project_path FROM sessions UNION ALL SELECT path FROM projects ORDER BY 1'),
      manifest: readFileSync(join(NEW, 'archive', 'manifest.json'), 'utf8'),
      link: isLink(OLD) ? readlinkSync(OLD) : null,
      marker: JSON.parse(readFileSync(join(NEW, 'moved.json'), 'utf8'))
    })

    let reference: ReturnType<typeof snapshot>
    beforeEach(() => {
      // An uninterrupted run in a sibling world gives the reference; the paths are the same, so it is run first and then cleared.
      makeOld()
      moveDataFolder(deps())
      reference = snapshot()
      rmSync(OLD, { force: true })
      rmSync(NEW, { recursive: true, force: true })
    })

    it.each([3, 4, 5, 6, 7])('stopped after step %i, then run again: the end state equals an uninterrupted run', (step) => {
      makeOld()
      const inject: MoveInject = {
        afterStep: (n) => {
          if (n === step) throw new Error(`stop after ${n}`)
        }
      }
      expect(() => moveDataFolder(deps({ inject }))).toThrow(`stop after ${step}`)
      const again = moveDataFolder(deps())
      expect(again.kind).toBe('moved')
      expect(snapshot()).toEqual(reference)
      // and a third run changes nothing
      expect(moveDataFolder(deps())).toEqual({ kind: 'done' })
      expect(snapshot()).toEqual(reference)
    })

    it('stopped after step 3 in a folder whose profiles.json has no accounts: still finished (claunes.db is the sign)', () => {
      makeOld()
      writeFileSync(join(OLD, 'profiles.json'), JSON.stringify({ version: 2, accounts: [], profiles: [] }))
      expect(() => moveDataFolder(deps({ inject: { afterStep: (n) => { if (n === 3) throw new Error('stop') } } }))).toThrow('stop')
      expect(moveDataFolder(deps())).toEqual({ kind: 'moved' })
      expect(isLink(OLD)).toBe(true)
      expect(existsSync(join(NEW, 'dozer.db'))).toBe(true)
      expect(existsSync(join(NEW, 'moved.json'))).toBe(true)
    })
  })

  describe('refusals', () => {
    const RUNNING = 'Claunes Agents is still running. Quit it, then open Dozer again.'

    it('SingletonLock names a live pid: refused, nothing changed', () => {
      makeOld()
      symlinkSync('some-host-4242', join(oldAppData, 'SingletonLock'))
      const before = listing(OLD)
      const asked: number[] = []
      const result = moveDataFolder(deps({ isAlive: (pid) => (asked.push(pid), true) }))
      expect(result).toEqual({ kind: 'refused', text: RUNNING })
      expect(asked).toEqual([4242])
      expect(listing(OLD)).toEqual(before)
      expect(existsSync(NEW)).toBe(false)
      expect(isLink(OLD)).toBe(false)
    })

    it('SingletonLock names a dead pid, or there is none: the move goes on', () => {
      makeOld()
      symlinkSync('some-host-4242', join(oldAppData, 'SingletonLock'))
      expect(moveDataFolder(deps({ isAlive: () => false }))).toEqual({ kind: 'moved' })
    })

    it('a SingletonLock that is not a pid is ignored', () => {
      makeOld()
      symlinkSync('garbage', join(oldAppData, 'SingletonLock'))
      expect(moveDataFolder(deps({ isAlive: () => true }))).toEqual({ kind: 'moved' })
    })

    it('the link cannot be made: the folder is back at OLD, with the reason', () => {
      makeOld()
      const before = listing(OLD)
      const inject: MoveInject = {
        symlink: () => {
          throw new Error('EPERM: nope')
        }
      }
      const result = moveDataFolder(deps({ inject }))
      expect(result).toEqual({ kind: 'refused', text: 'The data folder could not be moved: EPERM: nope. Nothing was changed.' })
      expect(lstatSync(OLD).isDirectory()).toBe(true)
      expect(isLink(OLD)).toBe(false)
      expect(existsSync(NEW)).toBe(false)
      expect(listing(OLD)).toEqual(before)
    })

    it('P20: a failed link in the recovery row renames nothing back and says the data is safe', () => {
      makeOld()
      expect(() => moveDataFolder(deps({ inject: { afterStep: (n) => { if (n === 3) throw new Error('stop') } } }))).toThrow('stop')
      const before = listing(NEW)
      const inject: MoveInject = {
        symlink: () => {
          throw new Error('EPERM: nope')
        }
      }
      expect(moveDataFolder(deps({ inject }))).toEqual({
        kind: 'refused',
        text: 'The data folder could not be linked: your data is in ~/.dozer, but ~/.claunes could not be made to point to it. Nothing was lost; Dozer tries again at the next start.'
      })
      expect(listing(NEW)).toEqual(before)
      expect(existsSync(OLD)).toBe(false)
      // the next start finishes the job
      expect(moveDataFolder(deps())).toEqual({ kind: 'moved' })
      expect(isLink(OLD)).toBe(true)
    })

    it('the rename fails with EXDEV: refused, nothing changed', () => {
      makeOld()
      const inject: MoveInject = {
        rename: () => {
          throw Object.assign(new Error('cross-device'), { code: 'EXDEV' })
        }
      }
      expect(moveDataFolder(deps({ inject }))).toEqual({ kind: 'refused', text: '~/.claunes is on another disk. Nothing was changed.' })
      expect(lstatSync(OLD).isDirectory()).toBe(true)
    })

    it.each(['EBUSY', 'EPERM', 'EACCES'])('on Windows a rename that fails with %s says the old app is running', (code) => {
      makeOld()
      const inject: MoveInject = {
        rename: () => {
          throw Object.assign(new Error(code), { code })
        }
      }
      expect(moveDataFolder(deps({ platform: 'win32', inject }))).toEqual({ kind: 'refused', text: RUNNING })
    })

    it('on a Mac another rename error is the general text', () => {
      makeOld()
      const inject: MoveInject = {
        rename: () => {
          throw Object.assign(new Error('EACCES: denied'), { code: 'EACCES' })
        }
      }
      expect(moveDataFolder(deps({ inject }))).toEqual({ kind: 'refused', text: 'The data folder could not be moved: EACCES: denied. Nothing was changed.' })
    })
  })

  describe('copyLayout', () => {
    let a: string
    let b: string
    beforeEach(() => {
      a = join(root, 'appdata', 'waldo-claunes-agents')
      b = join(root, 'appdata', 'Dozer')
    })

    it('copies Local Storage only, never Partitions, Cookies or anything else', () => {
      mkdirSync(join(a, 'Local Storage', 'leveldb'), { recursive: true })
      writeFileSync(join(a, 'Local Storage', 'leveldb', '000003.log'), 'claunes.panel')
      mkdirSync(join(a, 'Partitions', 'claunes-browser-x'), { recursive: true })
      writeFileSync(join(a, 'Partitions', 'claunes-browser-x', 'Cookies'), 'secret')
      writeFileSync(join(a, 'Cookies'), 'secret')
      writeFileSync(join(a, 'Preferences'), '{}')
      expect(copyLayout(a, b)).toBe('copied')
      expect(listing(b)).toEqual([join('Local Storage', 'leveldb', '000003.log')])
      expect(readFileSync(join(b, 'Local Storage', 'leveldb', '000003.log'), 'utf8')).toBe('claunes.panel')
      // the old folder is left as it is
      expect(listing(a)).toContain(join('Local Storage', 'leveldb', '000003.log'))
      expect(readFileSync(join(a, 'Cookies'), 'utf8')).toBe('secret')
    })

    it('skips when the target already has a Local Storage', () => {
      mkdirSync(join(a, 'Local Storage'), { recursive: true })
      writeFileSync(join(a, 'Local Storage', 'f'), 'old')
      mkdirSync(join(b, 'Local Storage'), { recursive: true })
      writeFileSync(join(b, 'Local Storage', 'g'), 'new')
      expect(copyLayout(a, b)).toBe('skipped')
      expect(listing(b)).toEqual([join('Local Storage', 'g')])
    })

    it('a failing copy leaves its .copying folder in place (no delete), no Local Storage, and the next try finishes', () => {
      mkdirSync(join(a, 'Local Storage'), { recursive: true })
      writeFileSync(join(a, 'Local Storage', 'f'), 'old')
      const cp = (_from: string, to: string): void => {
        mkdirSync(to, { recursive: true })
        writeFileSync(join(to, 'half'), 'x')
        throw new Error('disk full')
      }
      expect(copyLayout(a, b, { cp })).toBe('skipped')
      const left = readdirSync(b)
      expect(left).toEqual([`Local Storage.copying-${process.pid}`])
      expect(existsSync(join(b, 'Local Storage'))).toBe(false)
      expect(readFileSync(join(b, left[0]!, 'half'), 'utf8')).toBe('x')
      // the next start tries again
      expect(copyLayout(a, b)).toBe('copied')
      expect(readFileSync(join(b, 'Local Storage', 'f'), 'utf8')).toBe('old')
    })

    it('skips when the old app data has no Local Storage, and creates nothing', () => {
      mkdirSync(a, { recursive: true })
      expect(copyLayout(a, b)).toBe('skipped')
      expect(existsSync(b)).toBe(false)
    })

    it('skips when the old app data folder does not exist', () => {
      expect(copyLayout(join(root, 'nope'), b)).toBe('skipped')
    })
  })
})

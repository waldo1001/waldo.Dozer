import { mkdtempSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import { migrate, type Migration } from '../src/main/db/migrate'
import { ALL_MIGRATIONS } from '../src/main/db/migrations'
import { makeArchiveFilesRepo, makeProjectsRepo, makeSessionsRepo } from '../src/main/db/repositories'
import { closeDb, getDb } from '../src/main/db'
import type { SessionSummary } from '../src/shared/contracts'

let dir: string
let cdb: DozerDb
let sessionsRepo: ReturnType<typeof makeSessionsRepo>
let projectsRepo: ReturnType<typeof makeProjectsRepo>
let archiveFilesRepo: ReturnType<typeof makeArchiveFilesRepo>

function bind(): void {
  sessionsRepo = makeSessionsRepo(cdb)
  projectsRepo = makeProjectsRepo(cdb)
  archiveFilesRepo = makeArchiveFilesRepo(cdb)
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'dozer-db-'))
})
afterEach(() => {
  cdb?.close()
  rmSync(dir, { recursive: true, force: true })
})

function summary(over: Partial<SessionSummary> = {}): SessionSummary {
  return {
    id: 's1',
    profileId: 'p1',
    projectPath: '/work/a',
    title: 'Hello',
    titleSource: 'first_message',
    origin: 'dozer',
    status: 'idle',
    waitingKind: null,
    unread: false,
    needsMeSince: null,
    model: 'opus',
    permissionMode: 'default',
    startedAt: '2026-11-05T10:00:00.000Z',
    endedAt: null,
    turns: 0,
    ...over
  }
}

describe('openDatabase', () => {
  it('creates the file, applies migrations once, and a second open is a no-op', () => {
    const file = join(dir, 'dozer.db')
    cdb = openDatabase(file)
    expect(existsSync(file)).toBe(true)
    cdb.close()
    cdb = openDatabase(file)
    const rows = cdb.db.prepare('SELECT version, name FROM schema_migrations').all()
    expect(rows).toHaveLength(ALL_MIGRATIONS.length)
  })

  it('sets WAL, foreign keys and busy timeout', () => {
    cdb = openDatabase(join(dir, 'dozer.db'))
    expect(cdb.db.pragma('journal_mode', { simple: true })).toBe('wal')
    expect(cdb.db.pragma('foreign_keys', { simple: true })).toBe(1)
    expect(cdb.db.pragma('busy_timeout', { simple: true })).toBe(5000)
  })

  it('creates the tables of migration 001', () => {
    cdb = openDatabase(join(dir, 'dozer.db'))
    const names = (cdb.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(
      (r) => r.name
    )
    for (const t of ['projects', 'sessions', 'session_tools', 'session_files', 'archive_files', 'retros', 'retro_sessions']) {
      expect(names).toContain(t)
    }
  })

  it('transaction() commits on success and rolls back on throw', () => {
    cdb = openDatabase(join(dir, 'dozer.db'))
    bind()
    cdb.transaction(() => projectsRepo.touch('/ok'))
    expect(() =>
      cdb.transaction(() => {
        projectsRepo.touch('/rolled-back')
        throw new Error('boom')
      })
    ).toThrow('boom')
    expect(projectsRepo.recent(10).map((p) => p.path)).toEqual(['/ok'])
  })
})

describe('migrate', () => {
  const m = (version: number, name: string, sql: string): Migration => ({
    version,
    name,
    up: (db) => {
      db.exec(sql)
    }
  })

  it('applies only versions above the current, in order, and records names', () => {
    cdb = openDatabase(join(dir, 'dozer.db'), [])
    migrate(cdb.db, [m(1, 'one', 'CREATE TABLE a (x)'), m(2, 'two', 'CREATE TABLE b (x)')])
    migrate(cdb.db, [m(1, 'one', 'CREATE TABLE a (x)'), m(2, 'two', 'CREATE TABLE b (x)'), m(3, 'three', 'CREATE TABLE c (x)')])
    const rows = cdb.db.prepare('SELECT version, name, applied_at FROM schema_migrations ORDER BY version').all() as {
      version: number
      name: string
      applied_at: string
    }[]
    expect(rows.map((r) => [r.version, r.name])).toEqual([
      [1, 'one'],
      [2, 'two'],
      [3, 'three']
    ])
    expect(rows[0]!.applied_at).toMatch(/^\d{4}-\d\d-\d\dT/)
  })

  it('rolls back a failing migration and leaves schema_migrations unchanged', () => {
    cdb = openDatabase(join(dir, 'dozer.db'), [])
    migrate(cdb.db, [m(1, 'one', 'CREATE TABLE a (x)')])
    const bad: Migration = {
      version: 2,
      name: 'bad',
      up: (db) => {
        db.exec('CREATE TABLE half (x)')
        throw new Error('migration failed')
      }
    }
    expect(() => migrate(cdb.db, [m(1, 'one', 'CREATE TABLE a (x)'), bad])).toThrow('migration failed')
    expect(cdb.db.prepare('SELECT version FROM schema_migrations').all()).toEqual([{ version: 1 }])
    expect(cdb.db.prepare("SELECT name FROM sqlite_master WHERE name = 'half'").all()).toEqual([])
  })

  it('rejects a non-increasing version list before applying anything', () => {
    cdb = openDatabase(join(dir, 'dozer.db'), [])
    expect(() => migrate(cdb.db, [m(2, 'two', 'CREATE TABLE b (x)'), m(1, 'one', 'CREATE TABLE a (x)')])).toThrow(
      /strictly increasing/
    )
    expect(() => migrate(cdb.db, [m(1, 'one', 'CREATE TABLE a (x)'), m(1, 'dup', 'CREATE TABLE b (x)')])).toThrow(
      /strictly increasing/
    )
    expect(cdb.db.prepare("SELECT name FROM sqlite_master WHERE name IN ('a','b')").all()).toEqual([])
  })
})

describe('sessionsRepo', () => {
  beforeEach(() => {
    cdb = openDatabase(join(dir, 'dozer.db'))
    bind()
  })

  it('round-trips a SessionSummary through upsert and get', () => {
    const s = summary({
      status: 'waiting',
      waitingKind: 'question',
      unread: true,
      needsMeSince: '2026-11-05T10:05:00.000Z',
      endedAt: '2026-11-05T11:00:00.000Z',
      turns: 3,
      titleSource: 'generated',
      permissionMode: 'plan'
    })
    sessionsRepo.upsert(s)
    expect(sessionsRepo.get('s1')).toEqual(s)
    expect(sessionsRepo.get('nope')).toBeUndefined()
  })

  it('stores the account id (slice 14a) and leaves it out of the summary when unknown', () => {
    const base = { id: 's9', profileId: 'p1', projectPath: '/x', title: 't', titleSource: 'first_message' as const, origin: 'dozer' as const, status: 'idle' as const, waitingKind: null, unread: false, needsMeSince: null, model: null, permissionMode: 'default' as const, startedAt: '2026-11-05T10:00:00.000Z', endedAt: null, turns: 0 }
    sessionsRepo.upsert({ ...base, accountId: 'acc-1' })
    expect(sessionsRepo.get('s9')?.accountId).toBe('acc-1')
    sessionsRepo.upsert({ ...base, id: 's10' })
    expect(sessionsRepo.get('s10')).not.toHaveProperty('accountId')
  })

  it('upsert on the same id updates instead of duplicating', () => {
    sessionsRepo.upsert(summary())
    sessionsRepo.upsert(summary({ turns: 2, title: 'New' }))
    expect(sessionsRepo.list({})).toHaveLength(1)
    expect(sessionsRepo.get('s1')).toMatchObject({ turns: 2, title: 'New' })
  })

  it('stores an unknown account (decision 30) as NULL and reads it back as an empty profile id', () => {
    sessionsRepo.upsert(summary({ id: 'imp', profileId: '', origin: 'import' }))
    const raw = cdb.db.prepare('SELECT profile_id FROM sessions WHERE id = ?').get('imp') as { profile_id: string | null }
    expect(raw.profile_id).toBeNull()
    expect(sessionsRepo.get('imp')?.profileId).toBe('')
  })

  it('list filters by status and profile', () => {
    sessionsRepo.upsert(summary({ id: 'a', status: 'waiting', waitingKind: 'permission' }))
    sessionsRepo.upsert(summary({ id: 'b', status: 'idle' }))
    sessionsRepo.upsert(summary({ id: 'c', status: 'waiting', waitingKind: 'question', profileId: 'p2' }))
    expect(sessionsRepo.list({ status: 'waiting' }).map((s) => s.id).sort()).toEqual(['a', 'c'])
    expect(sessionsRepo.list({ profileId: 'p1' }).map((s) => s.id).sort()).toEqual(['a', 'b'])
    expect(sessionsRepo.list({ profileId: 'p1', status: 'waiting' }).map((s) => s.id)).toEqual(['a'])
    expect(sessionsRepo.list({})).toHaveLength(3)
  })

  it('setStatus updates status, waiting kind and needs-me time', () => {
    sessionsRepo.upsert(summary())
    sessionsRepo.setStatus('s1', 'waiting', 'permission', '2026-11-05T12:00:00.000Z')
    expect(sessionsRepo.get('s1')).toMatchObject({
      status: 'waiting',
      waitingKind: 'permission',
      needsMeSince: '2026-11-05T12:00:00.000Z'
    })
  })

  it('setTitle stores title and source', () => {
    sessionsRepo.upsert(summary())
    sessionsRepo.setTitle('s1', 'Renamed', 'manual')
    expect(sessionsRepo.get('s1')).toMatchObject({ title: 'Renamed', titleSource: 'manual' })
  })

  it('markRead clears unread and needs_me_since and stamps last_read_at', () => {
    sessionsRepo.upsert(summary({ status: 'idle', unread: true, needsMeSince: '2026-11-05T10:05:00.000Z' }))
    sessionsRepo.markRead('s1')
    expect(sessionsRepo.get('s1')).toMatchObject({ unread: false, needsMeSince: null })
    const raw = cdb.db.prepare('SELECT last_read_at FROM sessions WHERE id = ?').get('s1') as { last_read_at: string | null }
    expect(raw.last_read_at).toMatch(/^\d{4}-\d\d-\d\dT/)
  })
})

describe('projectsRepo', () => {
  beforeEach(() => {
    cdb = openDatabase(join(dir, 'dozer.db'))
    bind()
  })

  it('touch twice keeps one row and bumps last_used_at', () => {
    projectsRepo.touch('/p', '2026-11-05T10:00:00.000Z')
    projectsRepo.touch('/p', '2026-11-05T11:00:00.000Z')
    const rows = projectsRepo.recent(10)
    expect(rows).toEqual([{ path: '/p', lastUsedAt: '2026-11-05T11:00:00.000Z' }])
  })

  it('recent(2) orders newest first and limits', () => {
    projectsRepo.touch('/old', '2026-11-05T09:00:00.000Z')
    projectsRepo.touch('/new', '2026-11-05T12:00:00.000Z')
    projectsRepo.touch('/mid', '2026-11-05T10:00:00.000Z')
    expect(projectsRepo.recent(2).map((p) => p.path)).toEqual(['/new', '/mid'])
  })
})

describe('archiveFilesRepo', () => {
  beforeEach(() => {
    cdb = openDatabase(join(dir, 'dozer.db'))
    bind()
  })
  const row = (over = {}) => ({
    sessionId: 's1',
    profileId: 'p1' as string | null,
    sourcePath: '/cfg/projects/x/s1.jsonl',
    archivePath: '/arch/p1/s1.jsonl',
    version: 1,
    bytesCopied: 100,
    sourceSize: 100,
    sourceMtime: '2026-11-05T10:00:00.000Z',
    compressed: false,
    copiedAt: '2026-11-05T10:00:01.000Z',
    ...over
  })

  it('the same source_path with a new version keeps both rows', () => {
    archiveFilesRepo.upsert(row())
    archiveFilesRepo.upsert(row({ version: 2, bytesCopied: 150, sourceSize: 150 }))
    const rows = archiveFilesRepo.bySource('/cfg/projects/x/s1.jsonl')
    expect(rows.map((r) => r.version)).toEqual([1, 2])
    expect(rows[1]).toMatchObject({ bytesCopied: 150, compressed: false })
  })

  it('upsert of the same source_path and version replaces the row', () => {
    archiveFilesRepo.upsert(row())
    archiveFilesRepo.upsert(row({ bytesCopied: 120, compressed: true }))
    const rows = archiveFilesRepo.bySource('/cfg/projects/x/s1.jsonl')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ bytesCopied: 120, compressed: true })
  })

  it('allows a null profile for imported transcripts', () => {
    archiveFilesRepo.upsert(row({ profileId: null }))
    expect(archiveFilesRepo.bySource('/cfg/projects/x/s1.jsonl')[0]!.profileId).toBeNull()
  })

  it('bySource returns nothing for an unknown path', () => {
    expect(archiveFilesRepo.bySource('/nope')).toEqual([])
  })
})

describe('getDb', () => {
  const saved = process.env['DOZER_HOME']
  afterEach(() => {
    closeDb()
    if (saved === undefined) delete process.env['DOZER_HOME']
    else process.env['DOZER_HOME'] = saved
  })

  it('is a lazy singleton at paths.database() under DOZER_HOME', () => {
    process.env['DOZER_HOME'] = dir
    expect(existsSync(join(dir, 'dozer.db'))).toBe(false)
    const first = getDb()
    expect(existsSync(join(dir, 'dozer.db'))).toBe(true)
    expect(getDb()).toBe(first)
  })

  it('opens a new database after closeDb()', () => {
    process.env['DOZER_HOME'] = dir
    const first = getDb()
    closeDb()
    expect(getDb()).not.toBe(first)
  })
})

// Slice 190e (rule 3): sessions.origin held the literal of the old name; migration 021 sets it to the new one. Lines that name the old value end in `// old name`.
describe('migration 021 (slice 190e)', () => {
  const insert = (db: DozerDb['db'], id: string, origin: string, status = 'working'): void => {
    db.prepare('INSERT INTO sessions (id, profile_id, project_path, origin, status, started_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, 'p1', '/work/a', origin, status, '2026-11-05T10:00:00.000Z')
  }

  it('is the 21st migration and is named dozer', () => {
    expect(ALL_MIGRATIONS[20]).toMatchObject({ version: 21, name: 'dozer' })
  })

  it('a database at migration 020 with origin dozer opens with dozer, and the session is in the open list', () => {
    const file = join(dir, 'm021.db')
    const old = openDatabase(file, ALL_MIGRATIONS.slice(0, 20))
    insert(old.db, 'c1', 'claunes') // old name
    insert(old.db, 'c2', 'claunes', 'done') // old name
    insert(old.db, 'e1', 'external')
    insert(old.db, 'i1', 'import')
    old.close()
    cdb = openDatabase(file)
    const origins = Object.fromEntries((cdb.db.prepare('SELECT id, origin FROM sessions').all() as { id: string; origin: string }[]).map((r) => [r.id, r.origin]))
    expect(origins).toEqual({ c1: 'dozer', c2: 'dozer', e1: 'external', i1: 'import' })
    const open = makeSessionsRepo(cdb).list().filter((s) => s.origin === 'dozer' && s.status !== 'done')
    expect(open.map((s) => s.id)).toEqual(['c1'])
  })

  it('a second open changes nothing', () => {
    const file = join(dir, 'm021b.db')
    cdb = openDatabase(file)
    insert(cdb.db, 'd1', 'dozer')
    cdb.close()
    cdb = openDatabase(file)
    expect(cdb.db.prepare('SELECT origin FROM sessions WHERE id = ?').get('d1')).toEqual({ origin: 'dozer' })
  })
})

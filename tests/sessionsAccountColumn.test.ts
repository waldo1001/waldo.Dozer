import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type ClaunesDb } from '../src/main/db/database'
import { migrate } from '../src/main/db/migrate'
import { ALL_MIGRATIONS } from '../src/main/db/migrations'
import { makeSessionsRepo } from '../src/main/db/repositories'
import { migration001 } from '../src/main/db/migrations/001_initial'
import { migration002 } from '../src/main/db/migrations/002_archive_fts'
import { migration003 } from '../src/main/db/migrations/003_session_account'
import { SqliteSessionRepository } from '../src/main/sessions/sqliteRepository'
import { summary } from './overviewHelpers'

let dir: string
let cdb: ClaunesDb
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'claunes-acct-'))
})
afterEach(() => {
  cdb?.close()
  rmSync(dir, { recursive: true, force: true })
})

describe('sessions.account_id (slice 14b, decision 62)', () => {
  it('stores the account of a session and reads it back; updates change it', () => {
    cdb = openDatabase(join(dir, 'c.db'))
    const repo = new SqliteSessionRepository(makeSessionsRepo(cdb))
    repo.upsert(summary({ id: 's1', accountId: 'acc-1' }))
    expect(repo.get('s1')?.accountId).toBe('acc-1')
    repo.upsert(summary({ id: 's1', accountId: 'acc-2' }))
    expect(repo.get('s1')?.accountId).toBe('acc-2')
    expect(repo.list().map((s) => s.accountId)).toEqual(['acc-2'])
  })

  it('a session without an account reads back without accountId', () => {
    cdb = openDatabase(join(dir, 'c.db'))
    const repo = new SqliteSessionRepository(makeSessionsRepo(cdb))
    repo.upsert(summary({ id: 's2' }))
    expect(repo.get('s2')).not.toHaveProperty('accountId')
  })

  it('migrates a database of the previous version in place and keeps its rows (14a backfills account_id from profile_id: a migrated profile and its account share an id)', () => {
    cdb = openDatabase(join(dir, 'c.db'), [migration001, migration002])
    cdb.db.prepare("INSERT INTO sessions (id, profile_id, project_path, origin, status, started_at) VALUES ('old', 'p1', '/w', 'claunes', 'idle', '2026-11-05T10:00:00.000Z')").run()
    migrate(cdb.db, ALL_MIGRATIONS)
    const row = cdb.db.prepare("SELECT id, profile_id, account_id FROM sessions WHERE id = 'old'").get()
    expect(row).toEqual({ id: 'old', profile_id: 'p1', account_id: 'p1' })
  })

  it('is safe when another slice already added the column', () => {
    cdb = openDatabase(join(dir, 'c.db'), [migration001, migration002])
    cdb.db.exec('ALTER TABLE sessions ADD COLUMN account_id TEXT')
    expect(() => migrate(cdb.db, [migration001, migration002, migration003])).not.toThrow()
  })
})

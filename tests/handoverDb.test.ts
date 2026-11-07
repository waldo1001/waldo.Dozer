import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type ClaunesDb } from '../src/main/db/database'
import { ALL_MIGRATIONS } from '../src/main/db/migrations'
import { migration008 } from '../src/main/db/migrations/008_session_handover'
import { makeSessionsRepo } from '../src/main/db/repositories'
import { summary } from './overviewHelpers'

let dir: string
let cdb: ClaunesDb
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'claunes-handover-db-'))
})
afterEach(() => {
  cdb?.close()
  rmSync(dir, { recursive: true, force: true })
})
const columns = (): string[] => (cdb.db.prepare('PRAGMA table_info(sessions)').all() as { name: string }[]).map((c) => c.name)

describe('migration 8 (B13)', () => {
  it('is registered as version 8, adds both columns, keeps rows and is idempotent', () => {
    expect(ALL_MIGRATIONS.find((m) => m.version === 8)).toMatchObject({ version: 8, name: 'session_handover' })
    const file = join(dir, 'claunes.db')
    cdb = openDatabase(file, ALL_MIGRATIONS.filter((m) => m.version < 8))
    expect(columns()).not.toContain('usage_limit')
    cdb.db
      .prepare("INSERT INTO sessions (id, project_path, title, title_source, origin, status, permission_mode, started_at) VALUES ('old', '/work/a', 't', 'first_message', 'claunes', 'idle', 'default', '2026-11-05T10:00:00.000Z')")
      .run()
    cdb.close()
    cdb = openDatabase(file)
    expect(columns()).toEqual(expect.arrayContaining(['continued_from_id', 'usage_limit']))
    expect(makeSessionsRepo(cdb).get('old')).toMatchObject({ id: 'old' })
    expect(makeSessionsRepo(cdb).get('old')?.usageLimit).toBeUndefined()
    migration008.up(cdb.db) // running it again must not throw
    expect(columns().filter((c) => c === 'usage_limit')).toHaveLength(1)
  })
})

describe('the sessions repository (B13)', () => {
  it('round-trips continuedFromId and usageLimit', () => {
    cdb = openDatabase(join(dir, 'claunes.db'))
    const repo = makeSessionsRepo(cdb)
    const usageLimit = { at: '2026-11-05T10:00:00.000Z', resetsAt: '2026-11-05T15:00:00.000Z', rateLimitType: 'five_hour', overageDisabledReason: null }
    repo.upsert(summary({ id: 'a', continuedFromId: 'src', usageLimit }))
    expect(repo.get('a')).toMatchObject({ continuedFromId: 'src', usageLimit })
    expect(repo.list().find((s) => s.id === 'a')).toMatchObject({ continuedFromId: 'src', usageLimit })
    repo.upsert(summary({ id: 'a', continuedFromId: 'src', usageLimit: null }))
    expect(repo.get('a')?.usageLimit).toBeUndefined()
    expect(repo.get('a')?.continuedFromId).toBe('src')
    repo.upsert(summary({ id: 'b' }))
    expect(repo.get('b')).not.toHaveProperty('continuedFromId')
    expect(repo.get('b')).not.toHaveProperty('usageLimit')
  })

  it('reads a damaged usage_limit as no limit', () => {
    cdb = openDatabase(join(dir, 'claunes.db'))
    const repo = makeSessionsRepo(cdb)
    for (const [id, junk] of [['g1', 'garbage'], ['g2', '5'], ['g3', '{"resetsAt":null}'], ['g4', '{"at":7}'], ['g5', 'null']] as const) {
      repo.upsert(summary({ id }))
      cdb.db.prepare('UPDATE sessions SET usage_limit = ? WHERE id = ?').run(junk, id)
      expect(repo.get(id)).toMatchObject({ id })
      expect(repo.get(id)).not.toHaveProperty('usageLimit')
    }
  })
})

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type ClaunesDb } from '../src/main/db/database'
import { migrate } from '../src/main/db/migrate'
import { ALL_MIGRATIONS } from '../src/main/db/migrations'
import { makeSessionsRepo } from '../src/main/db/repositories'
import type { SessionSummary } from '../src/shared/contracts'

// Slice 152c (C1): migration 018 adds sessions.assistant and sessions.started_by_assistant_id.
let dir: string
let cdb: ClaunesDb | undefined
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'claunes-assistant-db-'))
})
afterEach(() => {
  cdb?.close()
  cdb = undefined
  rmSync(dir, { recursive: true, force: true })
})

const columns = (db: Database.Database): string[] => (db.prepare('PRAGMA table_info(sessions)').all() as { name: string }[]).map((c) => c.name)

const base: SessionSummary = {
  id: 's1',
  profileId: 'p1',
  projectPath: '/work/a',
  title: 'Hello',
  titleSource: 'first_message',
  origin: 'claunes',
  status: 'idle',
  waitingKind: null,
  unread: false,
  needsMeSince: null,
  model: null,
  permissionMode: 'default',
  startedAt: '2026-12-04T10:00:00.000Z',
  endedAt: null,
  turns: 0
}

describe('migration 018 (C1)', () => {
  it('a database migrated to 17 has neither column; 18 adds both', () => {
    const raw = new Database(join(dir, 'old.db'))
    migrate(raw, ALL_MIGRATIONS.filter((m) => m.version <= 17))
    expect(columns(raw)).not.toContain('assistant')
    expect(columns(raw)).not.toContain('started_by_assistant_id')
    migrate(raw, ALL_MIGRATIONS)
    expect(columns(raw)).toContain('assistant')
    expect(columns(raw)).toContain('started_by_assistant_id')
    raw.close()
  })

  it('is named session_assistant and runs twice without throwing', () => {
    cdb = openDatabase(join(dir, 'claunes.db'))
    const m = ALL_MIGRATIONS.find((x) => x.version === 18)!
    expect(m.name).toBe('session_assistant')
    expect(() => m.up(cdb!.db)).not.toThrow()
    expect(() => m.up(cdb!.db)).not.toThrow()
  })
})

describe('the sessions repository (C1)', () => {
  it('round-trips assistant and startedByAssistantId', () => {
    cdb = openDatabase(join(dir, 'claunes.db'))
    const repo = makeSessionsRepo(cdb)
    repo.upsert({ ...base, assistant: true })
    repo.upsert({ ...base, id: 's2', startedByAssistantId: 'a-1' })
    expect(repo.get('s1')?.assistant).toBe(true)
    expect(repo.get('s1')).not.toHaveProperty('startedByAssistantId')
    expect(repo.get('s2')?.startedByAssistantId).toBe('a-1')
    expect(repo.get('s2')).not.toHaveProperty('assistant')
  })

  it('a session without them reads back without the keys, and an update can clear them', () => {
    cdb = openDatabase(join(dir, 'claunes.db'))
    const repo = makeSessionsRepo(cdb)
    repo.upsert(base)
    expect(repo.get('s1')).not.toHaveProperty('assistant')
    expect(repo.get('s1')).not.toHaveProperty('startedByAssistantId')
    repo.upsert({ ...base, assistant: true })
    repo.upsert(base)
    expect(repo.get('s1')).not.toHaveProperty('assistant')
  })

  it('a row with assistant = 0 or NULL reads as absent', () => {
    cdb = openDatabase(join(dir, 'claunes.db'))
    cdb.db.exec(`INSERT INTO sessions (id, profile_id, project_path, origin, status, started_at, assistant) VALUES ('z', NULL, '/x', 'claunes', 'idle', '2026-12-04T10:00:00.000Z', 0)`)
    expect(makeSessionsRepo(cdb).get('z')).not.toHaveProperty('assistant')
  })
})

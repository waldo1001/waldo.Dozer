import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type ClaunesDb } from '../src/main/db/database'
import { migrate } from '../src/main/db/migrate'
import { ALL_MIGRATIONS } from '../src/main/db/migrations'
import { makeSessionsRepo } from '../src/main/db/repositories'
import type { SessionSummary } from '../src/shared/contracts'
import Database from 'better-sqlite3'

// Slice 97a, B1.4: migration 015 adds sessions.tokens.
let dir: string
let cdb: ClaunesDb | undefined
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'claunes-tokens-'))
})
afterEach(() => {
  cdb?.close()
  cdb = undefined
  rmSync(dir, { recursive: true, force: true })
})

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
  model: 'opus',
  permissionMode: 'default',
  startedAt: '2026-11-05T10:00:00.000Z',
  endedAt: null,
  turns: 0
}

describe('sessions.tokens', () => {
  it('is stored and read back', () => {
    cdb = openDatabase(join(dir, 'claunes.db'))
    const repo = makeSessionsRepo(cdb)
    repo.upsert({ ...base, tokens: 1234 })
    expect(repo.list().find((s) => s.id === 's1')?.tokens).toBe(1234)
    repo.upsert({ ...base, tokens: 2000 })
    expect(repo.get('s1')?.tokens).toBe(2000)
  })

  it('a row from before migration 015 reads tokens as null (absent)', () => {
    const file = join(dir, 'old.db')
    const raw = new Database(file)
    migrate(raw, ALL_MIGRATIONS.filter((m) => m.version <= 14))
    raw.exec(`INSERT INTO sessions (id, profile_id, project_path, origin, status, started_at) VALUES ('old', NULL, '/x', 'claunes', 'idle', '2026-11-05T10:00:00.000Z')`)
    raw.close()
    cdb = openDatabase(file)
    const row = makeSessionsRepo(cdb).get('old')
    expect(row).toBeDefined()
    expect(row?.tokens ?? null).toBeNull()
    expect((cdb.db.prepare('PRAGMA table_info(sessions)').all() as { name: string }[]).some((c) => c.name === 'tokens')).toBe(true)
  })

  it('migration 015 is idempotent', () => {
    cdb = openDatabase(join(dir, 'claunes.db'))
    const m = ALL_MIGRATIONS.find((x) => x.version === 15)!
    expect(m.name).toBe('session_tokens')
    expect(() => m.up(cdb!.db)).not.toThrow()
  })
})

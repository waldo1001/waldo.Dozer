import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type ClaunesDb } from '../src/main/db/database'
import { ALL_MIGRATIONS } from '../src/main/db/migrations'

// Slice 169a (A1.5): migration 019 creates session_states (session id, state, time; nothing else, P19).
let dir: string
let cdb: ClaunesDb | undefined
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'claunes-states-db-'))
})
afterEach(() => {
  cdb?.close()
  cdb = undefined
  rmSync(dir, { recursive: true, force: true })
})

describe('migration 019 (session_states)', () => {
  it('lists session_id, state and at, both indexes, and runs twice without throwing', () => {
    cdb = openDatabase(join(dir, 'claunes.db'))
    const db = cdb.db
    const m = ALL_MIGRATIONS.find((x) => x.version === 19)!
    expect(m.name).toBe('session_states')
    const columns = (db.prepare('PRAGMA table_info(session_states)').all() as { name: string }[]).map((c) => c.name)
    expect(columns).toEqual(['session_id', 'state', 'at'])
    const indexes = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'session_states'").all() as { name: string }[]).map((i) => i.name)
    expect(indexes).toContain('session_states_at')
    expect(indexes).toContain('session_states_session')
    expect(() => m.up(db)).not.toThrow()
    expect(() => m.up(db)).not.toThrow()
  })
})

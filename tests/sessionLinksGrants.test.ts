import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type ClaunesDb } from '../src/main/db/database'
import { ALL_MIGRATIONS } from '../src/main/db/migrations'
import { migration009 } from '../src/main/db/migrations/009_session_links'
import { makeLinkGrants } from '../src/main/sessionLinks/grants'

let dir: string
let cdb: ClaunesDb
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'claunes-links-grants-'))
  cdb = openDatabase(join(dir, 'claunes.db'))
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

const AT = '2026-11-07T10:00:00.000Z'

describe('migration 9 (B3)', () => {
  it('is registered as version 9 and can run twice', () => {
    expect(ALL_MIGRATIONS.find((m) => m.version === 9)).toMatchObject({ version: 9, name: 'session_links' }) // slice 62 added 10 after it
    migration009.up(cdb.db)
    migration009.up(cdb.db)
    const columns = (cdb.db.prepare('PRAGMA table_info(session_links)').all() as { name: string }[]).map((c) => c.name)
    expect(columns).toEqual(['reader_id', 'target_id', 'created_at'])
  })
})

describe('LinkGrants (B3, B13)', () => {
  it('add returns true for a new row and false for the same pair', () => {
    const grants = makeLinkGrants(cdb)
    expect(grants.add('b', 'a', AT)).toBe(true)
    expect(grants.add('b', 'a', AT)).toBe(false)
  })

  it('has is true only for that reader and that target', () => {
    const grants = makeLinkGrants(cdb)
    grants.add('b', 'a', AT)
    expect(grants.has('b', 'a')).toBe(true)
    expect(grants.has('a', 'b')).toBe(false)
    expect(grants.has('c', 'a')).toBe(false)
    expect(grants.has('b', 'c')).toBe(false)
  })

  it('copy gives the second reader the same targets and keeps the first', () => {
    const grants = makeLinkGrants(cdb)
    grants.add('b', 'a1', AT)
    grants.add('b', 'a2', AT)
    grants.add('other', 'a3', AT)
    grants.copy('b', 'b2', AT)
    expect(grants.has('b2', 'a1')).toBe(true)
    expect(grants.has('b2', 'a2')).toBe(true)
    expect(grants.has('b2', 'a3')).toBe(false)
    expect(grants.has('b', 'a1')).toBe(true)
    grants.copy('b', 'b2', AT) // twice is fine
    expect(grants.add('b2', 'a1', AT)).toBe(false)
  })
})

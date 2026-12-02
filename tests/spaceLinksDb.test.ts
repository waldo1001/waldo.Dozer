import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type ClaunesDb } from '../src/main/db/database'
import { migration017 } from '../src/main/db/migrations/017_space_remote_folder'
import { makeSpaceLinksRepo } from '../src/main/db/repositories'

/** Slice 135a (P4): the folder on another Mac remembered per local space and Mac. */
let dir: string
let cdb: ClaunesDb
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'claunes-spacelinks-'))
})
afterEach(() => {
  cdb?.close()
  rmSync(dir, { recursive: true, force: true })
})

describe('the space_remote_folders migration', () => {
  it('L1: creates the table, and migrating twice does not throw', () => {
    const file = join(dir, 'claunes.db')
    cdb = openDatabase(file)
    const tables = (cdb.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name)
    expect(tables).toContain('space_remote_folders')
    expect(() => migration017.up(cdb.db)).not.toThrow() // a second run of the migration itself
    cdb.close()
    expect(() => {
      cdb = openDatabase(file)
    }).not.toThrow()
  })
})

describe('spaceLinks repository', () => {
  it('L2: a second set for the same space and host replaces the first (one row)', () => {
    cdb = openDatabase(join(dir, 'claunes.db'))
    const repo = makeSpaceLinksRepo(cdb)
    repo.set('/l/x', 'h1', '/r/x', 't1')
    repo.set('/l/x', 'h1', '/r/y', 't2')
    expect(repo.list()).toEqual([{ spacePath: '/l/x', hostId: 'h1', remotePath: '/r/y', updatedAt: 't2' }])
  })

  it('L3: rows for two hosts of one space are both listed, ordered by host id', () => {
    cdb = openDatabase(join(dir, 'claunes.db'))
    const repo = makeSpaceLinksRepo(cdb)
    repo.set('/l/x', 'h2', '/r/two', 't2')
    repo.set('/l/x', 'h1', '/r/one', 't1')
    expect(repo.list().map((l) => [l.hostId, l.remotePath])).toEqual([
      ['h1', '/r/one'],
      ['h2', '/r/two']
    ])
  })
})

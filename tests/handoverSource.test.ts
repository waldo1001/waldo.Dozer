import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type ClaunesDb } from '../src/main/db/database'
import { makeArchiveFilesRepo } from '../src/main/db/repositories'
import { archiveFilesForSession, locateHandoverSource, type ArchiveFileForHandover } from '../src/main/handover/source'

const ID = '11111111-1111-4111-8111-111111111111'
const T1 = '2026-11-01T10:00:00.000Z'
const T2 = '2026-11-02T10:00:00.000Z'
let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'claunes-handover-source-'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

function put(path: string, content: string | Buffer): string {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, content)
  return path
}

describe('locateHandoverSource: the live account', () => {
  it('finds the transcript, the sub-agent and the tool-results files', async () => {
    const configDir = join(root, 'A', 'claude')
    const base = join(configDir, 'projects', '-tmp-p')
    put(join(base, `${ID}.jsonl`), 'main\n')
    put(join(base, ID, 'subagents', 'agent-1.jsonl'), 'sub-agent')
    put(join(base, ID, 'tool-results', 't1.txt'), 'tool result!')
    put(join(base, 'other.jsonl'), 'not ours')
    const source = await locateHandoverSource({ summary: { id: ID, projectPath: '/tmp/p' }, sourceAccount: { configDir }, sourceAccountId: 'A', archiveFiles: () => [] })
    expect(source?.kind).toBe('account')
    expect(source?.files.map((f) => f.relPath).sort()).toEqual([
      `projects/-tmp-p/${ID}.jsonl`,
      `projects/-tmp-p/${ID}/subagents/agent-1.jsonl`,
      `projects/-tmp-p/${ID}/tool-results/t1.txt`
    ])
    expect(source?.files.every((f) => !f.gz)).toBe(true)
    expect(source?.bytes).toBe('main\n'.length + 'sub-agent'.length + 'tool result!'.length)
    expect(source?.files.find((f) => f.relPath.endsWith('t1.txt'))?.from).toBe(join(base, ID, 'tool-results', 't1.txt'))
  })

  it('works without a sub-agent folder', async () => {
    const configDir = join(root, 'A', 'claude')
    put(join(configDir, 'projects', '-tmp-p', `${ID}.jsonl`), 'x')
    const source = await locateHandoverSource({ summary: { id: ID, projectPath: '/tmp/p' }, sourceAccount: { configDir }, sourceAccountId: 'A', archiveFiles: () => [] })
    expect(source?.files).toHaveLength(1)
  })
})

describe('locateHandoverSource: the archive', () => {
  const sourceRoot = '/Users/x/projects/accounts/A/claude' // a `projects` segment before the real one on purpose
  function archived(): ArchiveFileForHandover[] {
    const v1 = put(join(root, 'arch', 'main.jsonl'), 'old')
    const v2 = put(join(root, 'arch', 'main.v2.jsonl.gz'), gzipSync(Buffer.from('new and longer content')))
    const sub = put(join(root, 'arch', 'agent-1.jsonl'), 'sub')
    return [
      { sourcePath: `${sourceRoot}/projects/-tmp-p/${ID}.jsonl`, archivePath: v1, version: 1, compressed: false, copiedAt: T1 },
      { sourcePath: `${sourceRoot}/projects/-tmp-p/${ID}.jsonl`, archivePath: v2, version: 2, compressed: true, copiedAt: T2 },
      { sourcePath: `${sourceRoot}/projects/-tmp-p/${ID}/subagents/agent-1.jsonl`, archivePath: sub, version: 1, compressed: false, copiedAt: T1 }
    ]
  }

  it('is used when the live file is missing: highest version per file, relPath from source_path, gunzip flag from the row', async () => {
    const rows = archived()
    const source = await locateHandoverSource({ summary: { id: ID, projectPath: '/tmp/p' }, sourceAccount: { configDir: join(root, 'gone') }, sourceAccountId: 'A', archiveFiles: () => rows })
    expect(source?.kind).toBe('archive')
    const main = source?.files.find((f) => f.relPath === `projects/-tmp-p/${ID}.jsonl`)
    expect(main).toMatchObject({ from: rows[1]!.archivePath, gz: true })
    expect(source?.files.find((f) => f.relPath === `projects/-tmp-p/${ID}/subagents/agent-1.jsonl`)).toMatchObject({ gz: false })
    expect(source?.files).toHaveLength(2)
    expect(source?.bytes).toBe(main!.bytes + 3)
  })

  it('plans one file per target path even when a moved home gives two source paths: the newer copy wins, versions are not compared across source paths', async () => {
    const old = put(join(root, 'arch', 'old-main.jsonl'), 'older home, version 3')
    const moved = put(join(root, 'arch', 'moved-main.jsonl'), 'new home, version 1, newer content')
    const rows: ArchiveFileForHandover[] = [
      { sourcePath: `/old/home/accounts/A/claude/projects/-tmp-p/${ID}.jsonl`, archivePath: old, version: 3, compressed: false, copiedAt: T1 },
      { sourcePath: `/new/home/accounts/A/claude/projects/-tmp-p/${ID}.jsonl`, archivePath: moved, version: 1, compressed: false, copiedAt: T2 }
    ]
    const source = await locateHandoverSource({ summary: { id: ID, projectPath: '/tmp/p' }, sourceAccount: undefined, sourceAccountId: 'A', archiveFiles: () => rows })
    expect(source?.files).toHaveLength(1)
    expect(source?.files[0]).toMatchObject({ relPath: `projects/-tmp-p/${ID}.jsonl`, from: moved })
    expect(source?.bytes).toBe('new home, version 1, newer content'.length)
  })

  it('inside one source path the highest version wins, and the newest source path is chosen by copied_at, whatever the row order', async () => {
    const a1 = put(join(root, 'arch', 'a1.jsonl'), 'a-v1')
    const a2 = put(join(root, 'arch', 'a2.jsonl'), 'a-v2 (latest of the old home)')
    const b1 = put(join(root, 'arch', 'b1.jsonl'), 'b-v1')
    const b2 = put(join(root, 'arch', 'b2.jsonl'), 'b-v2 (latest of the new home)')
    const rows: ArchiveFileForHandover[] = [
      { sourcePath: `/new/projects/-tmp-p/${ID}.jsonl`, archivePath: b2, version: 2, compressed: false, copiedAt: '2026-11-04T10:00:00.000Z' },
      { sourcePath: `/old/projects/-tmp-p/${ID}.jsonl`, archivePath: a2, version: 3, compressed: false, copiedAt: '2026-11-02T10:00:00.000Z' },
      { sourcePath: `/new/projects/-tmp-p/${ID}.jsonl`, archivePath: b1, version: 1, compressed: false, copiedAt: '2026-11-03T10:00:00.000Z' },
      { sourcePath: `/old/projects/-tmp-p/${ID}.jsonl`, archivePath: a1, version: 1, compressed: false, copiedAt: '2026-11-01T10:00:00.000Z' }
    ]
    const source = await locateHandoverSource({ summary: { id: ID, projectPath: '/tmp/p' }, sourceAccount: undefined, sourceAccountId: 'A', archiveFiles: () => rows })
    expect(source?.files).toHaveLength(1)
    expect(source?.files[0]?.from).toBe(b2)
  })

  it('is used when the source account is deleted (no account at all)', async () => {
    const rows = archived()
    const source = await locateHandoverSource({ summary: { id: ID, projectPath: '/tmp/p' }, sourceAccount: undefined, sourceAccountId: 'A', archiveFiles: () => rows })
    expect(source?.kind).toBe('archive')
  })

  it('treats a .gz archive path as gzip even when the row says plain', async () => {
    const rows = archived().slice(1, 2).map((r) => ({ ...r, compressed: false }))
    const source = await locateHandoverSource({ summary: { id: ID, projectPath: '/tmp/p' }, sourceAccount: undefined, sourceAccountId: 'A', archiveFiles: () => rows })
    expect(source?.files[0]?.gz).toBe(true)
  })

  it('ignores a row whose source_path lacks the projects/<slug>/<id> shape, and gives nothing without a main row', async () => {
    const stray = put(join(root, 'arch', 'stray.jsonl'), 'x')
    const rows: ArchiveFileForHandover[] = [
      { sourcePath: `${sourceRoot}/elsewhere/-tmp-p/${ID}.jsonl`, archivePath: stray, version: 1, compressed: false, copiedAt: T1 },
      { sourcePath: `${sourceRoot}/projects/-tmp-p/other.jsonl`, archivePath: stray, version: 1, compressed: false, copiedAt: T1 },
      { sourcePath: `${sourceRoot}/projects/-tmp-p/${ID}/subagents/agent-1.jsonl`, archivePath: stray, version: 1, compressed: false, copiedAt: T1 }
    ]
    const source = await locateHandoverSource({ summary: { id: ID, projectPath: '/tmp/p' }, sourceAccount: undefined, sourceAccountId: 'A', archiveFiles: () => rows })
    expect(source).toBeUndefined()
  })

  it('gives nothing when there is neither a live file nor archive rows', async () => {
    expect(await locateHandoverSource({ summary: { id: ID, projectPath: '/tmp/p' }, sourceAccount: undefined, sourceAccountId: null, archiveFiles: () => [] })).toBeUndefined()
  })

  it('asks the archive for the session and the SOURCE account', async () => {
    const calls: unknown[][] = []
    await locateHandoverSource({ summary: { id: ID, projectPath: '/tmp/p' }, sourceAccount: undefined, sourceAccountId: 'A', archiveFiles: (...args) => (calls.push(args), []) })
    expect(calls).toEqual([[ID, 'A']])
  })
})

describe('archiveFilesForSession', () => {
  let cdb: ClaunesDb
  afterEach(() => cdb?.close())

  it('returns only rows of the given session AND account', () => {
    cdb = openDatabase(join(root, 'claunes.db'))
    const repo = makeArchiveFilesRepo(cdb)
    const row = (sessionId: string, accountId: string, sourcePath: string, version = 1) => ({
      sessionId, profileId: accountId, accountId, sourcePath, archivePath: `/arch/${sourcePath}.${version}`, version, bytesCopied: 1, sourceSize: 1, sourceMtime: '2026-11-05T10:00:00.000Z', compressed: false, copiedAt: '2026-11-05T10:00:00.000Z'
    })
    repo.upsert(row(ID, 'A', '/a/projects/s/x.jsonl'))
    repo.upsert(row(ID, 'A', '/a/projects/s/x.jsonl', 2))
    repo.upsert(row(ID, 'B', '/b/projects/s/x.jsonl'))
    repo.upsert(row('other', 'A', '/a/projects/s/y.jsonl'))
    const found = archiveFilesForSession(cdb, ID, 'A')
    expect(found.map((f) => [f.sourcePath, f.version]).sort()).toEqual([['/a/projects/s/x.jsonl', 1], ['/a/projects/s/x.jsonl', 2]])
    expect(found[0]).toMatchObject({ archivePath: expect.any(String), compressed: false, copiedAt: '2026-11-05T10:00:00.000Z' })
  })
})

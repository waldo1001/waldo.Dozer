import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type ClaunesDb } from '../src/main/db/database'
import { makeArchiveFilesRepo, makeProjectsRepo, makeSessionsRepo } from '../src/main/db/repositories'
import { createDeleteSpace, type DeleteSpaceDeps } from '../src/main/spaces/deleteSpace'
import { ALL_MIGRATIONS } from '../src/main/db/migrations'
import { trashFunction } from '../src/main/spaces/instance'
import { createSpacesService } from '../src/main/spaces/service'
import type { SessionSummary } from '../src/shared/contracts'
import { makeProfile } from './fakes/sessionsHarness'
import { summary } from './overviewHelpers'

let dir: string
let cdb: ClaunesDb
let archiveRoot: string
let stagingRoot: string
let moves: string[]
let stagingSnapshot: string[]
let failFor: (path: string) => string | null
let schedules: { projectPath: string; deletedAt: string | null }[]

const NOW = new Date(2026, 10, 20, 14, 5, 0) // local time: 2026-11-20 14:05
const NOW_ISO = NOW.toISOString()

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'claunes-delete-'))
  archiveRoot = join(dir, 'home', 'archive')
  stagingRoot = join(dir, 'home', 'trash-staging')
  mkdirSync(archiveRoot, { recursive: true })
  cdb = openDatabase(join(dir, 'claunes.db'))
  moves = []
  stagingSnapshot = []
  failFor = () => null
  schedules = []
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

/** Every file under `root`, relative, sorted. */
function tree(root: string, prefix = ''): string[] {
  const out: string[] = []
  for (const entry of readdirSync(join(root, prefix), { withFileTypes: true })) {
    const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`
    if (entry.isDirectory()) out.push(...tree(root, rel))
    else out.push(rel)
  }
  return out.sort()
}

function build(over: Partial<DeleteSpaceDeps> = {}) {
  const sessions = makeSessionsRepo(cdb)
  const projects = makeProjectsRepo(cdb)
  const spaces = createSpacesService({
    sessions,
    projects,
    profiles: () => [makeProfile()],
    classifyFolder: () => ({ kind: 'repo' })
  })
  const files = cdb.db.prepare('SELECT DISTINCT archive_path FROM archive_files WHERE session_id = ?')
  const del = createDeleteSpace({
    spaces,
    sessions,
    projects,
    schedules: () => schedules,
    archiveFilesOf: (id) => (files.all(id) as { archive_path: string }[]).map((r) => r.archive_path),
    transaction: (fn) => cdb.transaction(fn),
    archiveRoot,
    stagingRoot,
    refusal: () => null,
    moveToTrash: async (path) => {
      moves.push(path)
      if (path.startsWith(stagingRoot)) stagingSnapshot = tree(path)
      const failure = failFor(path)
      if (failure !== null) throw new Error(failure)
    },
    now: () => NOW,
    ...over
  })
  return { sessions, projects, spaces, del }
}

/** A folder with a project row, hidden. */
function hiddenSpace(name: string): string {
  const path = join(dir, 'work', name)
  mkdirSync(path, { recursive: true })
  const projects = makeProjectsRepo(cdb)
  projects.touch(path, '2026-11-10T10:00:00.000Z', 'p1')
  projects.setHidden(path, '2026-11-11T10:00:00.000Z')
  return path
}

function addSession(over: Partial<SessionSummary>): SessionSummary {
  const s = summary({ status: 'done', ...over })
  makeSessionsRepo(cdb).upsert(s)
  return s
}

function addArchive(sessionId: string, archivePath: string, content = 'line\n', version = 1): void {
  mkdirSync(join(archivePath, '..'), { recursive: true })
  writeFileSync(archivePath, content)
  makeArchiveFilesRepo(cdb).upsert({
    sessionId,
    profileId: 'p1',
    sourcePath: `/cfg/${sessionId}-${version}.jsonl`,
    archivePath,
    version,
    bytesCopied: content.length,
    sourceSize: content.length,
    sourceMtime: '2026-11-10T10:00:00.000Z',
    compressed: false,
    copiedAt: '2026-11-10T10:00:00.000Z'
  })
}

describe('projects.removedAt', () => {
  it('touch after setRemoved brings the space back: removedAt is null again', () => {
    const projects = makeProjectsRepo(cdb)
    projects.setRemoved('/w/a', '2026-11-11T10:00:00.000Z')
    expect(projects.list().find((r) => r.path === '/w/a')!.removedAt).toBe('2026-11-11T10:00:00.000Z')
    projects.touch('/w/a', '2026-11-12T10:00:00.000Z', 'p1')
    expect(projects.list().find((r) => r.path === '/w/a')!.removedAt).toBeNull()
  })

  it('setRemovedInside flags the folder and what lies inside it, not a sibling with the same prefix', () => {
    const projects = makeProjectsRepo(cdb)
    const [a, sub, other] = [join('/w', 'a'), join('/w', 'a', 'sub'), join('/w', 'a-other')] as [string, string, string] // native separators
    for (const p of [a, sub, other]) projects.touch(p, '2026-11-10T10:00:00.000Z')
    projects.setRemovedInside(a, '2026-11-11T10:00:00.000Z')
    const removed = Object.fromEntries(projects.list().map((r) => [r.path, r.removedAt]))
    expect(removed).toEqual({ [a]: '2026-11-11T10:00:00.000Z', [sub]: '2026-11-11T10:00:00.000Z', [other]: null })
  })
})

describe('remove', () => {
  it('rejects a visible space with: Hide the space first', async () => {
    const path = join(dir, 'work', 'Visible')
    mkdirSync(path, { recursive: true })
    makeProjectsRepo(cdb).touch(path, '2026-11-10T10:00:00.000Z')
    await expect(build().del.remove(path)).rejects.toThrow('Hide the space first')
  })

  it('rejects a hidden space with an open session: Mark its open sessions Done first', async () => {
    const path = hiddenSpace('Busy')
    addSession({ id: 'live', projectPath: path, status: 'idle' })
    await expect(build().del.remove(path)).rejects.toThrow('Mark its open sessions Done first')
    expect(makeProjectsRepo(cdb).list().find((r) => r.path === path)!.removedAt).toBeNull()
  })

  it('on a hidden idle space sets removedAt, keeps hidden_at, and never calls moveToTrash', async () => {
    const path = hiddenSpace('Idle')
    addSession({ id: 'done1', projectPath: path })
    const { del, spaces } = build()
    await del.remove(path)
    expect(moves).toEqual([])
    expect(existsSync(path)).toBe(true)
    const row = makeProjectsRepo(cdb).list().find((r) => r.path === path)!
    expect(row.removedAt).toBe(NOW_ISO)
    expect(row.hiddenAt).toBe('2026-11-11T10:00:00.000Z')
    expect(spaces.list().find((s) => s.path === path)).toBeUndefined()
    expect(makeSessionsRepo(cdb).get('done1')!.trashedAt).toBeUndefined()
  })
})

describe('trash', () => {
  it('moves the folder first, then the history as one staging folder; flags both sessions', async () => {
    const path = hiddenSpace('Spike')
    addSession({ id: 's1', projectPath: path })
    addSession({ id: 's2', projectPath: path })
    addArchive('s1', join(archiveRoot, 'p1', 'a', 's1.jsonl'), 'one\n')
    addArchive('s1', join(archiveRoot, 'p1', 'a', 's1.v2.jsonl'), 'two\n', 2)
    // the archive_files row names the plain file, only the .gz exists
    const gz = join(archiveRoot, 'p1', 'b', 's2.jsonl.gz')
    mkdirSync(join(gz, '..'), { recursive: true })
    writeFileSync(gz, 'gz')
    makeArchiveFilesRepo(cdb).upsert({ sessionId: 's2', profileId: 'p1', sourcePath: '/cfg/s2.jsonl', archivePath: join(archiveRoot, 'p1', 'b', 's2.jsonl'), version: 1, bytesCopied: 2, sourceSize: 2, sourceMtime: '2026-11-10T10:00:00.000Z', compressed: true, copiedAt: '2026-11-10T10:00:00.000Z' })

    const result = await build().del.trash(path)

    expect(result).toEqual({ failedHistoryFiles: 0 })
    expect(moves).toHaveLength(2)
    expect(moves[0]).toBe(path)
    expect(moves[1]).toBe(join(stagingRoot, 'Spike chat history 2026-11-20 1405'))
    expect(stagingSnapshot).toEqual(['p1/a/s1.jsonl', 'p1/a/s1.v2.jsonl', 'p1/b/s2.jsonl.gz'])
    expect(existsSync(join(archiveRoot, 'p1', 'a', 's1.jsonl'))).toBe(false)
    expect(makeSessionsRepo(cdb).get('s1')!.trashedAt).toBe(NOW_ISO)
    expect(makeSessionsRepo(cdb).get('s2')!.trashedAt).toBe(NOW_ISO)
    expect(makeProjectsRepo(cdb).list().find((r) => r.path === path)!.removedAt).toBe(NOW_ISO)
  })

  it('takes a session in <folder>/sub, and leaves a session in <folder>-other alone', async () => {
    const path = hiddenSpace('Spike')
    addSession({ id: 'inside', projectPath: join(path, 'sub') })
    addSession({ id: 'own', projectPath: path })
    addSession({ id: 'sibling', projectPath: `${path}-other` })
    await build().del.trash(path)
    const sessions = makeSessionsRepo(cdb)
    expect(sessions.get('inside')!.trashedAt).toBe(NOW_ISO)
    expect(sessions.get('own')!.trashedAt).toBe(NOW_ISO)
    expect(sessions.get('sibling')!.trashedAt).toBeUndefined()
  })

  it('a rejected folder move throws "Could not move <name> to the Trash" and changes nothing', async () => {
    const path = hiddenSpace('Spike')
    addSession({ id: 's1', projectPath: path })
    addArchive('s1', join(archiveRoot, 'p1', 's1.jsonl'))
    failFor = (p) => (p === path ? 'Operation not permitted' : null)
    await expect(build().del.trash(path)).rejects.toThrow('Could not move Spike to the Trash: Operation not permitted')
    expect(moves).toEqual([path])
    expect(makeSessionsRepo(cdb).get('s1')!.trashedAt).toBeUndefined()
    expect(existsSync(join(archiveRoot, 'p1', 's1.jsonl'))).toBe(true)
    expect(existsSync(stagingRoot) ? readdirSync(stagingRoot) : []).toEqual([])
    expect(makeProjectsRepo(cdb).list().find((r) => r.path === path)!.removedAt).toBeNull()
  })

  it('cuts the reason of a rejected folder move at 200 characters', async () => {
    const path = hiddenSpace('Spike')
    failFor = () => 'x'.repeat(500)
    const error = await build().del.trash(path).catch((e: Error) => e)
    expect((error as Error).message).toBe(`Could not move Spike to the Trash: ${'x'.repeat(200)}`)
  })

  it('a rejected staging move puts the files back, flags the sessions and counts every file as failed', async () => {
    const path = hiddenSpace('Spike')
    addSession({ id: 's1', projectPath: path })
    addSession({ id: 's2', projectPath: path })
    addArchive('s1', join(archiveRoot, 'p1', 'a', 's1.jsonl'), 'one\n')
    addArchive('s1', join(archiveRoot, 'p1', 'a', 's1.v2.jsonl'), 'two\n', 2)
    addArchive('s2', join(archiveRoot, 'p1', 'b', 's2.jsonl'), 'three\n')
    failFor = (p) => (p.startsWith(stagingRoot) ? 'Trash is full' : null)

    const result = await build().del.trash(path)

    expect(result).toEqual({ failedHistoryFiles: 3 })
    expect(readFileSync(join(archiveRoot, 'p1', 'a', 's1.jsonl'), 'utf8')).toBe('one\n')
    expect(readFileSync(join(archiveRoot, 'p1', 'a', 's1.v2.jsonl'), 'utf8')).toBe('two\n')
    expect(readFileSync(join(archiveRoot, 'p1', 'b', 's2.jsonl'), 'utf8')).toBe('three\n')
    expect(existsSync(join(stagingRoot, 'Spike chat history 2026-11-20 1405'))).toBe(false)
    expect(makeSessionsRepo(cdb).get('s1')!.trashedAt).toBe(NOW_ISO)
    expect(makeSessionsRepo(cdb).get('s2')!.trashedAt).toBe(NOW_ISO)
  })

  it('an archive_files row outside the archive root is left untouched and counted as failed', async () => {
    const path = hiddenSpace('Spike')
    addSession({ id: 's1', projectPath: path })
    addArchive('s1', join(archiveRoot, 'p1', 's1.jsonl'))
    const outside = join(dir, 'elsewhere', 'precious.jsonl')
    mkdirSync(join(outside, '..'), { recursive: true })
    writeFileSync(outside, 'keep me')
    makeArchiveFilesRepo(cdb).upsert({ sessionId: 's1', profileId: 'p1', sourcePath: '/cfg/x.jsonl', archivePath: outside, version: 1, bytesCopied: 1, sourceSize: 1, sourceMtime: '2026-11-10T10:00:00.000Z', compressed: false, copiedAt: '2026-11-10T10:00:00.000Z' })

    const result = await build().del.trash(path)

    expect(result).toEqual({ failedHistoryFiles: 1 })
    expect(readFileSync(outside, 'utf8')).toBe('keep me')
    expect(stagingSnapshot).toEqual(['p1/s1.jsonl'])
  })

  it('a symlink in the archive that leads outside is not followed or moved', async () => {
    const path = hiddenSpace('Spike')
    addSession({ id: 's1', projectPath: path })
    const outside = join(dir, 'elsewhere', 'precious.jsonl')
    mkdirSync(join(outside, '..'), { recursive: true })
    writeFileSync(outside, 'keep me')
    const link = join(archiveRoot, 'p1', 's1.jsonl')
    mkdirSync(join(link, '..'), { recursive: true })
    symlinkSync(outside, link)
    makeArchiveFilesRepo(cdb).upsert({ sessionId: 's1', profileId: 'p1', sourcePath: '/cfg/x.jsonl', archivePath: link, version: 1, bytesCopied: 1, sourceSize: 1, sourceMtime: '2026-11-10T10:00:00.000Z', compressed: false, copiedAt: '2026-11-10T10:00:00.000Z' })
    await build().del.trash(path)
    expect(readFileSync(outside, 'utf8')).toBe('keep me')
    expect(existsSync(stagingRoot) ? tree(stagingRoot) : []).toEqual([])
  })

  it('with the folder gone, moveToTrash runs once (the history) and the sessions are flagged', async () => {
    const path = hiddenSpace('Gone')
    addSession({ id: 's1', projectPath: path })
    addSession({ id: 's2', projectPath: path })
    addArchive('s1', join(archiveRoot, 'p1', 's1.jsonl'))
    rmSync(path, { recursive: true })
    const result = await build().del.trash(path)
    expect(result).toEqual({ failedHistoryFiles: 0 })
    expect(moves).toEqual([join(stagingRoot, 'Gone chat history 2026-11-20 1405')])
    expect(makeSessionsRepo(cdb).get('s2')!.trashedAt).toBe(NOW_ISO)
  })

  it('numbers a staging folder that already exists', async () => {
    const path = hiddenSpace('Spike')
    addSession({ id: 's1', projectPath: path })
    addArchive('s1', join(archiveRoot, 'p1', 's1.jsonl'))
    mkdirSync(join(stagingRoot, 'Spike chat history 2026-11-20 1405'), { recursive: true })
    await build().del.trash(path)
    expect(moves[1]).toBe(join(stagingRoot, 'Spike chat history 2026-11-20 1405 2'))
  })

  it('a schedule that is not deleted inside the folder blocks the Trash; a deleted one does not', async () => {
    const path = hiddenSpace('Spike')
    addSession({ id: 's1', projectPath: path })
    schedules = [{ projectPath: join(path, 'sub'), deletedAt: null }]
    await expect(build().del.trash(path)).rejects.toThrow('A schedule runs here: delete it first')
    expect(moves).toEqual([])
    schedules = [{ projectPath: path, deletedAt: '2026-11-12T10:00:00.000Z' }]
    await expect(build().del.trash(path)).resolves.toEqual({ failedHistoryFiles: 0 })
  })

  it('rejects a space that is not hidden, an open session, and a refused folder', async () => {
    const path = join(dir, 'work', 'Visible')
    mkdirSync(path, { recursive: true })
    makeProjectsRepo(cdb).touch(path, '2026-11-10T10:00:00.000Z')
    await expect(build().del.trash(path)).rejects.toThrow('Hide the space first')
    const busy = hiddenSpace('Busy')
    addSession({ id: 'live', projectPath: busy, status: 'working' })
    await expect(build().del.trash(busy)).rejects.toThrow('Mark its open sessions Done first')
    const refused = hiddenSpace('Refused')
    await expect(build({ refusal: () => 'This folder cannot be moved to the Trash.' }).del.trash(refused)).rejects.toThrow('This folder cannot be moved to the Trash.')
    expect(moves).toEqual([])
  })
})

describe('states', () => {
  it('returns the four fields for hidden spaces only', async () => {
    const hidden = hiddenSpace('Hidden')
    addSession({ id: 's1', projectPath: hidden })
    addSession({ id: 's2', projectPath: join(hidden, 'sub') })
    const visible = join(dir, 'work', 'Visible')
    mkdirSync(visible, { recursive: true })
    makeProjectsRepo(cdb).touch(visible, '2026-11-10T10:00:00.000Z')
    const states = await build().del.states()
    expect(Object.keys(states)).toEqual([hidden])
    expect(states[hidden]).toEqual({ sessions: 2, folderExists: true, removeBlock: null, trashBlock: null })
  })

  it('a gone folder without sessions is "Nothing to move to the Trash"', async () => {
    const path = hiddenSpace('Empty')
    rmSync(path, { recursive: true })
    const states = await build().del.states()
    expect(states[path]).toEqual({ sessions: 0, folderExists: false, removeBlock: null, trashBlock: 'Nothing to move to the Trash' })
  })

  it('an open session blocks both; a schedule and the guard block the Trash only', async () => {
    const busy = hiddenSpace('Busy')
    addSession({ id: 'live', projectPath: busy, status: 'idle' })
    const scheduled = hiddenSpace('Scheduled')
    schedules = [{ projectPath: scheduled, deletedAt: null }]
    const states = await build({ refusal: (p) => (p === scheduled ? null : null) }).del.states()
    expect(states[busy]).toMatchObject({ removeBlock: 'Mark its open sessions Done first', trashBlock: 'Mark its open sessions Done first' })
    expect(states[scheduled]).toMatchObject({ removeBlock: null, trashBlock: 'A schedule runs here: delete it first' })
    const refused = await build({ refusal: (p) => (basename(p) === 'Scheduled' ? 'This folder cannot be moved to the Trash.' : null) }).del.states()
    expect(refused[scheduled]!.trashBlock).toBe('This folder cannot be moved to the Trash.')
  })
})

describe('migration 14', () => {
  it('adds removed_at and trashed_at to a database from before, keeps rows, and runs once', () => {
    const file = join(dir, 'old.db')
    const before = openDatabase(file, ALL_MIGRATIONS.filter((m) => m.version < 14))
    before.db.prepare('INSERT INTO projects (path, last_used_at) VALUES (?, ?)').run('/w/old', '2026-11-01T10:00:00.000Z')
    before.close()
    const after = openDatabase(file)
    const columns = (table: string): string[] => (after.db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name)
    expect(columns('projects')).toContain('removed_at')
    expect(columns('sessions')).toContain('trashed_at')
    expect(makeProjectsRepo(after).list()).toMatchObject([{ path: '/w/old', removedAt: null }])
    after.close()
    const again = openDatabase(file)
    expect(again.db.prepare("SELECT version FROM schema_migrations WHERE name = 'space_removal'").all()).toHaveLength(1)
    again.close()
  })
})

describe('trashFunction (P17)', () => {
  it('renames into CLAUNES_TRASH_DIR in a test copy only', async () => {
    const trash = join(dir, 'trash')
    mkdirSync(trash)
    const folder = join(dir, 'work', 'Test-Spike')
    mkdirSync(folder, { recursive: true })
    const native: string[] = []
    await trashFunction({ CLAUNES_TEST_COPY: '1', CLAUNES_TRASH_DIR: trash }, async (p) => void native.push(p))(folder)
    expect(readdirSync(trash)).toEqual(['Test-Spike'])
    expect(native).toEqual([])
    // not a test copy, or a relative path: the variable is ignored
    const other = join(dir, 'work', 'Other')
    mkdirSync(other)
    await trashFunction({ CLAUNES_TRASH_DIR: trash }, async (p) => void native.push(p))(other)
    await trashFunction({ CLAUNES_TEST_COPY: '1', CLAUNES_TRASH_DIR: 'relative' }, async (p) => void native.push(p))(other)
    expect(native).toEqual([other, other])
    expect(existsSync(other)).toBe(true)
  })
})
